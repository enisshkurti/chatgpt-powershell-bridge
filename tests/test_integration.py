"""End-to-end tests that spawn the real native host process and PowerShell.

These exercise the production framing code, the real approval handshake and a
real child process. They are skipped when no PowerShell runtime is present.
"""

from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import time
from pathlib import Path

import pytest

from bridge import config as config_module
from bridge.protocol import MAX_INBOUND_BYTES
from bridge.runtimes import detect_runtimes

ROOT = Path(__file__).resolve().parents[1]
EXT_ID = "diijmkpljheligcamccifepinpejmngb"
ORIGIN = f"chrome-extension://{EXT_ID}/"

RUNTIMES = detect_runtimes() if os.name == "nt" else []
pytestmark = pytest.mark.skipif(not RUNTIMES, reason="PowerShell runtime not available")


class NativeProcess:
    def __init__(self, data_dir: Path, settings: dict | None = None):
        data_dir.mkdir(parents=True, exist_ok=True)
        cfg = config_module.load_config()
        cfg.update(settings or {})
        cfg["history_limit"] = 20
        (data_dir / "config.json").write_text(json.dumps(cfg), encoding="utf-8")
        env = dict(os.environ)
        env["CPB_DATA_DIR"] = str(data_dir)
        env["PYTHONPATH"] = str(ROOT)
        self.proc = subprocess.Popen(
            [sys.executable, "-u", str(ROOT / "bridge" / "native_host.py"), ORIGIN],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=env,
            cwd=str(ROOT),
        )
        self.counter = 0

    def request_id(self) -> str:
        self.counter += 1
        return f"e2e-request-{self.counter:04d}"

    def send(self, action: str, payload: dict | None = None, request_id: str | None = None):
        rid = request_id or self.request_id()
        message = {
            "protocol": "CPB/1.0",
            "action": action,
            "request_id": rid,
            "payload": payload or {},
        }
        data = json.dumps(message).encode()
        self.proc.stdin.write(struct.pack("<I", len(data)) + data)
        self.proc.stdin.flush()
        return rid, self.recv()

    def call(self, action: str, payload: dict | None = None, request_id: str | None = None):
        return self.send(action, payload, request_id)[1]

    def recv(self, timeout: float = 30.0) -> dict:
        header = self._read_exact(4, timeout)
        (length,) = struct.unpack("<I", header)
        assert 0 < length <= MAX_INBOUND_BYTES
        return json.loads(self._read_exact(length, timeout).decode("utf-8"))

    def _read_exact(self, size: int, timeout: float) -> bytes:
        deadline = time.monotonic() + timeout
        chunks = bytearray()
        while len(chunks) < size:
            if time.monotonic() > deadline:
                raise TimeoutError("native host did not answer")
            chunk = self.proc.stdout.read(size - len(chunks))
            if not chunk:
                stderr = self.proc.stderr.read().decode("utf-8", "replace")
                raise RuntimeError(f"native host closed the stream: {stderr}")
            chunks.extend(chunk)
        return bytes(chunks)

    def next_event(self, name: str, timeout: float = 45.0) -> dict:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            message = self.recv(timeout=max(1.0, deadline - time.monotonic()))
            if message.get("type") == "event" and message.get("event") == name:
                return message["payload"]
        raise TimeoutError(f"event {name} not received")

    def close(self):
        try:
            self.proc.stdin.close()
        except (OSError, ValueError):
            pass
        try:
            self.proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait(timeout=5)
        for stream in (self.proc.stdout, self.proc.stderr):
            try:
                stream.close()
            except (OSError, ValueError):
                pass


@pytest.fixture
def native(tmp_path):
    process = NativeProcess(
        tmp_path / "data",
        {"simulation_mode": False, "allow_real_execution": True, "timeout_seconds": 30},
    )
    yield process
    process.close()


def execute(process: NativeProcess, command: str, cwd: str | None = None, timeout: int = 30):
    process.call("HELLO", {"client_version": "pytest"})
    response = process.call(
        "PREPARE",
        {"command": command, "cwd": cwd or str(ROOT), "runtime": RUNTIMES[0].key},
    )
    assert response["ok"] is True, response
    prepared = response["payload"]["prepared"]
    started = process.call(
        "EXECUTE",
        {
            "confirm": True,
            "approval_id": prepared["approval_id"],
            "token": prepared["token"],
            "command_hash": prepared["command_hash"],
        },
    )
    assert started["ok"] is True, started
    return started["payload"], process.next_event("EXEC_FINISHED")["execution"]


def test_real_execution_roundtrip(native):
    started, result = execute(native, "Write-Output 'Bridge test successful'")
    assert started["execution_mode"] == "real"
    assert result["status"] == "COMPLETED"
    assert result["exit_code"] == 0
    assert "Bridge test successful" in result["stdout"]
    assert result["duration_ms"] >= 0
    assert result["cwd"].endswith(str(ROOT.name))


def test_utf8_and_unicode(native):
    _, result = execute(native, "Write-Output 'héllo ☃ 日本語'")
    assert "héllo ☃ 日本語" in result["stdout"]


def test_controlled_error(native):
    _, result = execute(native, "Write-Error 'boom'; exit 3")
    assert result["status"] == "FAILED"
    assert result["exit_code"] == 3
    assert "boom" in result["stderr"]


def test_multiline_script(native):
    script = "$a = 2\n$b = 40\nWrite-Output ($a + $b)"
    _, result = execute(native, script)
    assert result["stdout"].strip().endswith("42")


def test_timeout(tmp_path):
    process = NativeProcess(
        tmp_path / "data",
        {
            "simulation_mode": False,
            "allow_real_execution": True,
            "timeout_seconds": 1,
            "max_timeout_seconds": 600,
        },
    )
    try:
        _, result = execute(process, "Start-Sleep -Seconds 20", timeout=1)
        assert result["status"] == "TIMEOUT"
    finally:
        process.close()


def test_cancel(native):
    native.call("HELLO", {})
    prepared = native.call(
        "PREPARE", {"command": "Start-Sleep -Seconds 30", "cwd": str(ROOT)}
    )["payload"]["prepared"]
    started = native.call(
        "EXECUTE",
        {
            "confirm": True,
            "approval_id": prepared["approval_id"],
            "token": prepared["token"],
            "command_hash": prepared["command_hash"],
        },
    )["payload"]
    cancel = native.call("CANCEL", {"execution_id": started["execution_id"]})
    assert cancel["payload"]["cancelled"] is True
    result = native.next_event("EXEC_FINISHED")["execution"]
    assert result["status"] == "CANCELLED"


def test_no_execution_without_approval(native):
    native.call("HELLO", {})
    response = native.call(
        "EXECUTE",
        {
            "confirm": True,
            "approval_id": "00000000-0000-0000-0000-000000000000",
            "token": "x" * 20,
            "command_hash": "0" * 64,
        },
    )
    assert response["ok"] is False
    assert response["error"]["code"] == "APPROVAL_NOT_FOUND"


def test_duplicate_execute_request_is_idempotent(native):
    native.call("HELLO", {})
    prepared = native.call(
        "PREPARE", {"command": "Write-Output 'once'", "cwd": str(ROOT)}
    )["payload"]["prepared"]
    payload = {
        "confirm": True,
        "approval_id": prepared["approval_id"],
        "token": prepared["token"],
        "command_hash": prepared["command_hash"],
    }
    first = native.call("EXECUTE", payload, request_id="dup-request-001")
    second = native.call("EXECUTE", payload, request_id="dup-request-001")
    assert first["payload"]["execution_id"] == second["payload"]["execution_id"]
    result = native.next_event("EXEC_FINISHED")["execution"]
    assert result["stdout"].count("once") == 1


def test_simulation_mode_never_executes(tmp_path):
    process = NativeProcess(
        tmp_path / "data",
        {"simulation_mode": True, "allow_real_execution": False},
    )
    try:
        process.call("HELLO", {})
        prepared = process.call(
            "PREPARE", {"command": "Write-Output 'should not run'", "cwd": str(ROOT)}
        )["payload"]["prepared"]
        response = process.call(
            "EXECUTE",
            {
                "confirm": True,
                "approval_id": prepared["approval_id"],
                "token": prepared["token"],
                "command_hash": prepared["command_hash"],
            },
        )
        execution = response["payload"]["execution"]
        assert execution["status"] == "SIMULATED"
        assert execution["executed"] is False
        assert execution["stdout"] == ""
    finally:
        process.close()


def test_history_persisted(native, tmp_path):
    execute(native, "Write-Output 'history-entry'")
    state = native.call("GET_STATE")
    entries = state["payload"]["history"]
    assert any("history-entry" in entry.get("stdout", "") for entry in entries)


def test_rejected_origin_cannot_start(tmp_path):
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True)
    env = dict(os.environ)
    env["CPB_DATA_DIR"] = str(data_dir)
    env["PYTHONPATH"] = str(ROOT)
    completed = subprocess.run(
        [
            sys.executable,
            str(ROOT / "bridge" / "native_host.py"),
            f"chrome-extension://{'z' * 32}/",
        ],
        input=b"",
        capture_output=True,
        env=env,
        timeout=30,
    )
    assert completed.returncode == 2
    assert completed.stdout == b""
