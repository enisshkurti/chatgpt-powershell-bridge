"""Isolated PowerShell process execution with timeout, cancel and capture."""

from __future__ import annotations

import base64
import os
import subprocess
import sys
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable

from security.jobobject import JobObject
from security.redact import redact

READ_CHUNK = 8192

_PREFIX = (
    "$ProgressPreference='SilentlyContinue';"
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;"
    "$OutputEncoding=[System.Text.Encoding]::UTF8;"
)


class ExecutionError(Exception):
    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(code + (f": {detail}" if detail else ""))
        self.code = code
        self.detail = detail


def build_command_line(runtime_path: str, command: str) -> list[str]:
    """Encode the script so quoting can never alter or inject shell syntax."""
    script = _PREFIX + command
    encoded = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    return [
        runtime_path,
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        encoded,
    ]


def _terminate(process: subprocess.Popen[bytes], job: JobObject | None = None) -> None:
    if process.poll() is not None:
        return
    if job is not None and job.active and job.terminate():
        return
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(process.pid)],
                capture_output=True,
                timeout=10,
                shell=False,
            )
        except (OSError, subprocess.SubprocessError):
            pass
    try:
        process.kill()
    except OSError:
        pass


def _pump(stream, limit: int, sink: list[bytes], state: dict[str, bool]) -> None:
    if stream is None:
        return
    try:
        while True:
            chunk = stream.read(READ_CHUNK)
            if not chunk:
                break
            current = sum(len(part) for part in sink)
            if current < limit:
                sink.append(chunk[: limit - current])
            else:
                state["truncated"] = True
            if current + len(chunk) > limit:
                state["truncated"] = True
    except (OSError, ValueError):
        pass
    finally:
        try:
            stream.close()
        except (OSError, ValueError):
            pass


def _now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + "Z"


@dataclass
class Execution:
    execution_id: str
    command: str
    cwd: str
    runtime: str
    runtime_key: str
    timeout_seconds: float
    process: subprocess.Popen[bytes] | None = None
    started_at: str = ""
    ended_at: str = ""
    started_monotonic: float = 0.0
    stdout: list[bytes] = field(default_factory=list)
    stderr: list[bytes] = field(default_factory=list)
    truncated: dict[str, bool] = field(default_factory=dict)
    cancel_requested: bool = False
    timed_out: bool = False
    finished: threading.Event = field(default_factory=threading.Event)
    result: dict[str, Any] | None = None
    job: JobObject | None = None
    lock: threading.Lock = field(default_factory=threading.Lock)

    def request_cancel(self) -> bool:
        if self.finished.is_set():
            return False
        self.cancel_requested = True
        if self.process is not None:
            _terminate(self.process, self.job)
        return True


class Executor:
    def __init__(self, max_output_bytes: int = 262144) -> None:
        self._max_output = max(1024, int(max_output_bytes))
        self._lock = threading.Lock()
        self._active: dict[str, Execution] = {}

    @property
    def active_ids(self) -> list[str]:
        with self._lock:
            return list(self._active)

    def start(
        self,
        command: str,
        cwd: str,
        runtime_path: str,
        runtime_key: str,
        timeout_seconds: float,
        on_finish: Callable[[dict[str, Any]], None] | None = None,
        execution_id: str | None = None,
    ) -> Execution:
        execution = Execution(
            execution_id=execution_id or str(uuid.uuid4()),
            command=command,
            cwd=cwd,
            runtime=runtime_path,
            runtime_key=runtime_key,
            timeout_seconds=max(1.0, float(timeout_seconds)),
        )
        execution.truncated = {"stdout": False, "stderr": False}
        execution.started_at = _now_iso()
        execution.started_monotonic = time.monotonic()

        creationflags = 0
        startupinfo = None
        if os.name == "nt":
            creationflags = 0x08000000  # CREATE_NO_WINDOW
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW

        try:
            execution.process = subprocess.Popen(
                build_command_line(runtime_path, command),
                cwd=cwd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                shell=False,
                creationflags=creationflags,
                startupinfo=startupinfo,
            )
        except (OSError, ValueError) as exc:
            raise ExecutionError("RUNTIME_START_FAILED", str(exc)) from exc

        with self._lock:
            self._active[execution.execution_id] = execution

        # Contain the process tree before the script has a chance to spawn
        # children. If the job cannot be created (unusual Windows setups,
        # non-Windows), execution still proceeds and cancellation falls back
        # to taskkill /T.
        job = JobObject()
        if job.active and execution.process is not None:
            if job.assign(execution.process.pid):
                execution.job = job
            else:
                job.close()
        else:
            job.close()

        thread = threading.Thread(
            target=self._run,
            args=(execution, on_finish),
            name=f"CPB-Exec-{execution.execution_id[:8]}",
            daemon=True,
        )
        thread.start()
        return execution

    def _run(
        self, execution: Execution, on_finish: Callable[[dict[str, Any]], None] | None
    ) -> None:
        process = execution.process
        assert process is not None

        out_reader = threading.Thread(
            target=_pump,
            args=(process.stdout, self._max_output, execution.stdout, execution.truncated),
            daemon=True,
        )
        err_reader = threading.Thread(
            target=_pump,
            args=(process.stderr, self._max_output, execution.stderr, execution.truncated),
            daemon=True,
        )
        out_reader.start()
        err_reader.start()

        status = "COMPLETED"
        try:
            exit_code = process.wait(timeout=execution.timeout_seconds)
        except subprocess.TimeoutExpired:
            execution.timed_out = True
            status = "TIMEOUT"
            _terminate(process, execution.job)
            try:
                exit_code = process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                exit_code = -1
            if execution.cancel_requested:
                status = "CANCELLED"
        except OSError:
            exit_code = -1
            status = "ERROR"

        if execution.cancel_requested and status not in ("TIMEOUT",):
            status = "CANCELLED"
        elif exit_code not in (0, None) and status == "COMPLETED":
            status = "FAILED"

        out_reader.join(timeout=10)
        err_reader.join(timeout=10)

        # Closing the job kills anything the command left behind and releases
        # the kernel handle.
        if execution.job is not None:
            execution.job.close()

        stdout_raw = b"".join(execution.stdout).decode("utf-8", errors="replace")
        stderr_raw = b"".join(execution.stderr).decode("utf-8", errors="replace")
        stdout, out_report = redact(stdout_raw)
        stderr, err_report = redact(stderr_raw)

        ended = time.monotonic()
        execution.ended_at = _now_iso()
        duration_ms = int((ended - execution.started_monotonic) * 1000)

        result = {
            "execution_id": execution.execution_id,
            "command": execution.command,
            "cwd": execution.cwd,
            "runtime": execution.runtime,
            "runtime_key": execution.runtime_key,
            "status": status,
            "exit_code": exit_code,
            "stdout": stdout,
            "stderr": stderr,
            "started_at": execution.started_at,
            "ended_at": execution.ended_at,
            "duration_ms": duration_ms,
            "timeout_seconds": execution.timeout_seconds,
            "truncated": bool(
                execution.truncated.get("stdout") or execution.truncated.get("stderr")
            ),
            "redaction": {
                "count": int(out_report["count"]) + int(err_report["count"]),
                "categories": sorted(
                    set(out_report["categories"]) | set(err_report["categories"])  # type: ignore[arg-type]
                ),
                "sensitive": bool(out_report["sensitive"]) or bool(err_report["sensitive"]),
            },
            "executed": True,
        }

        execution.result = result
        with self._lock:
            self._active.pop(execution.execution_id, None)
        execution.finished.set()

        if on_finish is not None:
            try:
                on_finish(result)
            except Exception:  # pragma: no cover - callback must never crash the host
                pass

    def wait(self, execution: Execution, timeout: float | None = None) -> dict[str, Any] | None:
        if execution.finished.wait(timeout):
            return execution.result
        return None

    def cancel(self, execution_id: str) -> bool:
        with self._lock:
            execution = self._active.get(execution_id)
        if execution is None:
            return False
        return execution.request_cancel()

    def stop_all(self) -> int:
        with self._lock:
            executions = list(self._active.values())
        count = 0
        for execution in executions:
            if execution.request_cancel():
                count += 1
        return count


def runtime_smoke_test(runtime_path: str) -> tuple[bool, str]:
    """Run a harmless command through the exact production code path."""
    try:
        completed = subprocess.run(
            build_command_line(runtime_path, "Write-Output 'CPB_OK'"),
            capture_output=True,
            timeout=30,
            shell=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return False, str(exc)
    output = completed.stdout.decode("utf-8", errors="replace").strip()
    return (completed.returncode == 0 and output.endswith("CPB_OK"), output or "no output")


if __name__ == "__main__":  # pragma: no cover - manual smoke test
    path = sys.argv[1] if len(sys.argv) > 1 else "powershell.exe"
    print(runtime_smoke_test(path))
