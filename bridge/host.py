"""ChatGPT PowerShell Bridge native host.

The host is deliberately small: it validates a message, consults policy, and
only executes a command after a single-use approval that is cryptographically
bound to the exact command, directory and runtime the user was shown.
"""

from __future__ import annotations

import os
import threading
import time
import uuid
from pathlib import Path
from typing import Any, BinaryIO

from bridge import __version__, protocol
from bridge import config as config_module
from bridge.approvals import ApprovalError, ApprovalStore
from bridge.executor import ExecutionError, Executor
from bridge.history import History
from bridge.protocol import ProtocolError
from bridge.runtimes import Runtime, detect_runtimes, select_runtime
from security.paths import PathError, resolve_directory
from security.policy import OriginError, validate_origin
from security.risk import classify

PROTOCOL = protocol.PROTOCOL
CAPABILITIES = [
    "execute",
    "cancel",
    "history",
    "risk-classification",
    "redaction",
    "simulation",
    "timeout",
    "runtime-selection",
    "config",
]
MAX_COMMAND_CHARS = 100_000
DEDUPE_LIMIT = 500


class Host:
    def __init__(
        self,
        origin: str,
        out: BinaryIO,
        *,
        cfg: dict[str, Any] | None = None,
        logger: Any = None,
        clock=time.time,
        executor: Executor | None = None,
        history: History | None = None,
        runtimes: list[Runtime] | None = None,
    ) -> None:
        self._cfg = cfg if cfg is not None else config_module.load_config()
        self._allowed_ids = list(self._cfg.get("allowed_extension_ids") or [])
        try:
            self.extension_id = validate_origin(origin, self._allowed_ids)
        except OriginError:
            self.extension_id = ""

        data_dir = config_module.data_dir()
        self._out = out
        self._write_lock = threading.Lock()
        self._log = logger
        self._clock = clock
        self._approvals = ApprovalStore(clock=clock)
        self._executor = executor or Executor(self._cfg["max_output_bytes"])
        self._history = history or History(
            data_dir / "history.jsonl", int(self._cfg["history_limit"])
        )
        self._runtimes = runtimes if runtimes is not None else []
        self._session_id = str(uuid.uuid4())
        self._hello_done = False
        self._seen: dict[str, tuple[float, dict[str, Any]]] = {}

    # ------------------------------------------------------------------ io
    def send(self, message: dict[str, Any]) -> None:
        payload = self._fit(message)
        with self._write_lock:
            protocol.write_message(self._out, payload)

    def _fit(self, message: dict[str, Any]) -> dict[str, Any]:
        """Keep frames under Chrome's 1 MB limit without losing the result."""
        for _ in range(4):
            try:
                protocol.encode_message(message)
                return message
            except protocol.ProtocolError:
                payload = message.get("payload")
                if not isinstance(payload, dict):
                    break
                if isinstance(payload.get("stdout"), str) and len(payload["stdout"]) > 2000:
                    payload["stdout"] = payload["stdout"][:2000] + "\n[output truncated by host]"
                    payload["truncated"] = True
                    continue
                if isinstance(payload.get("stderr"), str) and len(payload["stderr"]) > 2000:
                    payload["stderr"] = payload["stderr"][:2000] + "\n[output truncated by host]"
                    payload["truncated"] = True
                    continue
                history = payload.get("history")
                if isinstance(history, list) and len(history) > 5:
                    payload["history"] = history[-5:]
                    continue
                break
        return protocol.error(
            str(message.get("request_id", "unknown")), "RESPONSE_TOO_LARGE"
        )

    def _emit(self, message: dict[str, Any]) -> None:
        try:
            self.send(message)
        except (BrokenPipeError, OSError):
            pass
        except Exception:  # pragma: no cover - never let an event kill the host
            pass

    # -------------------------------------------------------------- helpers
    def _refresh_runtimes(self) -> None:
        self._runtimes = detect_runtimes()

    def _runtime_list(self) -> list[dict[str, str]]:
        return [runtime.to_dict() for runtime in self._runtimes]

    def _state(self) -> dict[str, Any]:
        active = []
        for execution_id in self._executor.active_ids:
            active.append({"execution_id": execution_id})
        return {
            "session_id": self._session_id,
            "config": config_module.public_config(self._cfg),
            "runtimes": self._runtime_list(),
            "pending_approvals": len(self._approvals),
            "active_executions": active,
            "execution_mode": self._execution_mode(),
        }

    def _execution_mode(self) -> str:
        if self._cfg["simulation_mode"]:
            return "simulation"
        if self._cfg["allow_real_execution"]:
            return "real"
        return "locked"

    def _dedupe_hit(self, request_id: str) -> dict[str, Any] | None:
        entry = self._seen.get(request_id)
        if entry is None:
            return None
        timestamp, response = entry
        if self._clock() - timestamp > 600:
            self._seen.pop(request_id, None)
            return None
        return response

    def _remember(self, request_id: str, response: dict[str, Any]) -> None:
        if len(self._seen) >= DEDUPE_LIMIT:
            oldest = sorted(self._seen.items(), key=lambda item: item[1][0])[: DEDUPE_LIMIT // 5]
            for key, _ in oldest:
                self._seen.pop(key, None)
        self._seen[request_id] = (self._clock(), response)

    # ------------------------------------------------------------ dispatch
    def handle(self, message: Any, origin_ok: bool | None = None) -> dict[str, Any]:
        request_id = "unknown-request"
        if isinstance(message, dict) and isinstance(message.get("request_id"), str):
            request_id = message["request_id"][:64]

        if not self.extension_id:
            return protocol.error(request_id, "ORIGIN_NOT_ALLOWED")

        try:
            action, request_id, payload = protocol.validate_envelope(message)
        except protocol.ProtocolError as exc:
            return protocol.error(request_id, exc.code)

        handler = {
            "PING": self._handle_ping,
            "HELLO": self._handle_hello,
            "GET_STATE": self._handle_state,
            "PREPARE": self._handle_prepare,
            "EXECUTE": self._handle_execute,
            "CANCEL": self._handle_cancel,
            "STOP_ALL": self._handle_stop_all,
            "CLEAR_HISTORY": self._handle_clear_history,
            "SET_CONFIG": self._handle_set_config,
        }[action]

        if action not in ("PING", "HELLO") and not self._hello_done:
            return protocol.error(request_id, "SESSION_NOT_ESTABLISHED")

        cached = self._dedupe_hit(request_id)
        if cached is not None:
            return cached

        try:
            response = handler(request_id, payload)
        except ProtocolError as exc:
            return protocol.error(request_id, exc.code, exc.detail)
        except ApprovalError as exc:
            return protocol.error(request_id, exc.code)
        except PathError as exc:
            return protocol.error(request_id, exc.code, exc.detail)
        except ExecutionError as exc:
            return protocol.error(request_id, exc.code, exc.detail)
        except ValueError:
            return protocol.error(request_id, "INVALID_REQUEST")
        except Exception as exc:  # pragma: no cover - defensive
            if self._log:
                self._log.exception("request failed")
            return protocol.error(request_id, "INTERNAL_ERROR", str(exc))

        if response.get("ok") and action in (
            "PREPARE",
            "EXECUTE",
            "SET_CONFIG",
            "STOP_ALL",
            "CLEAR_HISTORY",
        ):
            self._remember(request_id, response)
        return response

    # ------------------------------------------------------------- handlers
    def _handle_ping(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        return protocol.ok(
            request_id,
            host_version=__version__,
            protocol=PROTOCOL,
            session_id=self._session_id,
            extension_id=self.extension_id,
        )

    def _handle_hello(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        client_version = payload.get("client_version", "unknown")
        if not isinstance(client_version, str) or len(client_version) > 40:
            client_version = "unknown"
        refresh = payload.get("refresh_runtimes") is True
        if refresh or not self._runtimes:
            self._refresh_runtimes()
        self._hello_done = True
        if self._log:
            self._log.info("hello from %s client %s", self.extension_id, client_version)
        return protocol.ok(
            request_id,
            host_version=__version__,
            protocol=PROTOCOL,
            extension_id=self.extension_id,
            capabilities=CAPABILITIES,
            client_version=client_version,
            **self._state(),
        )

    def _handle_state(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        return protocol.ok(request_id, history=self._history.list(20), **self._state())

    def _handle_prepare(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        command = payload.get("command")
        if not isinstance(command, str) or not command.strip():
            raise protocol.ProtocolError("COMMAND_REQUIRED")
        if len(command) > MAX_COMMAND_CHARS:
            raise protocol.ProtocolError("COMMAND_TOO_LARGE")

        requested_cwd = payload.get("cwd")
        if requested_cwd is not None and not isinstance(requested_cwd, str):
            raise protocol.ProtocolError("INVALID_DIRECTORY")

        cwd = resolve_directory(
            requested_cwd,
            self._cfg["user_approved_directories"],
            home=os.path.expanduser("~"),
        )

        preference = payload.get("runtime")
        if preference is not None and not isinstance(preference, str):
            raise protocol.ProtocolError("INVALID_RUNTIME")
        preference = preference or self._cfg["default_runtime"]

        if not self._runtimes:
            self._refresh_runtimes()
        runtime = select_runtime(self._runtimes, preference)
        if runtime is None:
            raise protocol.ProtocolError("NO_RUNTIME_AVAILABLE")

        risk = classify(command)
        prepared = self._approvals.prepare(command, cwd, runtime.key, risk)

        return protocol.ok(
            request_id,
            prepared=prepared.public(),
            runtime_label=runtime.label,
            execution_mode=self._execution_mode(),
            requires_approval=True,
        )

    def _handle_execute(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        if payload.get("confirm") is not True:
            raise protocol.ProtocolError("CONFIRMATION_REQUIRED")

        approval_id = payload.get("approval_id")
        token = payload.get("token")
        command_hash = payload.get("command_hash")
        for value, code in (
            (approval_id, "INVALID_APPROVAL"),
            (token, "INVALID_APPROVAL"),
            (command_hash, "INVALID_APPROVAL"),
        ):
            if not isinstance(value, str) or not value:
                raise protocol.ProtocolError(code)

        prepared = self._approvals.redeem(approval_id, token, command_hash)

        if not self._runtimes:
            self._refresh_runtimes()
        runtime = select_runtime(self._runtimes, prepared.runtime)
        if runtime is None:
            raise protocol.ProtocolError("NO_RUNTIME_AVAILABLE")

        mode = self._execution_mode()
        if mode != "real":
            result = self._simulated_result(prepared, runtime)
            self._record(result, prepared.risk, simulated=True)
            return protocol.ok(
                request_id,
                execution=result,
                execution_mode=mode,
                note="Simulation mode: the command was not executed.",
            )

        timeout = min(
            float(self._cfg["timeout_seconds"]),
            float(self._cfg["max_timeout_seconds"]),
        )
        execution = self._executor.start(
            command=prepared.command,
            cwd=prepared.cwd,
            runtime_path=runtime.path,
            runtime_key=runtime.key,
            timeout_seconds=timeout,
            on_finish=lambda result: self._on_finished(request_id, result, prepared.risk),
        )
        if self._log:
            self._log.info(
                "execution %s started (%s)", execution.execution_id, prepared.risk.get("level")
            )
        return protocol.ok(
            request_id,
            execution_id=execution.execution_id,
            status="STARTED",
            execution_mode=mode,
            can_cancel=True,
        )

    def _handle_cancel(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        execution_id = payload.get("execution_id")
        if not isinstance(execution_id, str):
            raise protocol.ProtocolError("INVALID_EXECUTION_ID")
        cancelled = self._executor.cancel(execution_id)
        return protocol.ok(request_id, cancelled=cancelled, execution_id=execution_id)

    def _handle_stop_all(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        stopped = self._executor.stop_all()
        cleared = self._approvals.clear()
        if self._log:
            self._log.warning("emergency stop: %d stopped, %d approvals cleared", stopped, cleared)
        return protocol.ok(request_id, stopped=stopped, approvals_cleared=cleared)

    def _handle_clear_history(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        if payload.get("confirm") is not True:
            raise protocol.ProtocolError("CONFIRMATION_REQUIRED")
        self._history.clear()
        return protocol.ok(request_id, cleared=True)

    def _handle_set_config(self, request_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        if payload.get("confirm") is not True:
            raise protocol.ProtocolError("CONFIRMATION_REQUIRED")
        settings = payload.get("settings")
        if not isinstance(settings, dict):
            raise protocol.ProtocolError("INVALID_SETTINGS")
        try:
            self._cfg = config_module.update_config(self._cfg, settings)
        except ValueError as exc:
            return protocol.error(request_id, str(exc))
        if "max_output_bytes" in settings:
            self._executor = Executor(self._cfg["max_output_bytes"])
        if self._log:
            self._log.info("settings updated: %s", sorted(settings))
        return protocol.ok(
            request_id,
            config=config_module.public_config(self._cfg),
            execution_mode=self._execution_mode(),
        )

    # --------------------------------------------------------------- output
    def _simulated_result(self, prepared, runtime: Runtime) -> dict[str, Any]:
        now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        return {
            "execution_id": str(uuid.uuid4()),
            "command": prepared.command,
            "cwd": prepared.cwd,
            "runtime": runtime.path,
            "runtime_key": runtime.key,
            "status": "SIMULATED",
            "exit_code": None,
            "stdout": "",
            "stderr": "",
            "started_at": now,
            "ended_at": now,
            "duration_ms": 0,
            "timeout_seconds": self._cfg["timeout_seconds"],
            "truncated": False,
            "redaction": {"count": 0, "categories": [], "sensitive": False},
            "executed": False,
            "simulation": True,
        }

    def _record(self, result: dict[str, Any], risk: dict[str, Any], simulated: bool) -> None:
        try:
            self._history.append({**result, "risk": risk, "simulated": simulated})
        except OSError:
            if self._log:
                self._log.warning("history write failed")

    def _on_finished(
        self, request_id: str, result: dict[str, Any], risk: dict[str, Any]
    ) -> None:
        result = dict(result)
        result["risk"] = risk
        sensitive = bool(result.get("redaction", {}).get("sensitive"))
        result["sensitive"] = sensitive
        self._record(result, risk, simulated=False)
        if self._log:
            self._log.info(
                "execution %s finished %s exit=%s",
                result.get("execution_id"),
                result.get("status"),
                result.get("exit_code"),
            )
        self._emit(protocol.event("EXEC_FINISHED", request_id, execution=result))

    # ---------------------------------------------------------------- loop
    def run(self, stream: BinaryIO) -> None:
        try:
            while True:
                try:
                    message = protocol.read_message(stream)
                except EOFError:
                    break
                except protocol.ProtocolError as exc:
                    self._emit(protocol.error("invalid-message", exc.code))
                    break
                response = self.handle(message, origin_ok=True)
                try:
                    self.send(response)
                except (BrokenPipeError, OSError):
                    break
        finally:
            self.shutdown()

    def shutdown(self) -> None:
        self._executor.stop_all()
        self._approvals.clear()
        if self._log:
            self._log.info("host shutdown")


def default_history_path() -> Path:
    return config_module.data_dir() / "history.jsonl"


__all__ = ["Host", "CAPABILITIES", "default_history_path"]
