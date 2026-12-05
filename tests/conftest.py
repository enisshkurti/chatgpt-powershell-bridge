from __future__ import annotations

import copy
import io
import sys
import uuid
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from bridge import config as config_module  # noqa: E402
from bridge.host import Host  # noqa: E402
from bridge.runtimes import Runtime  # noqa: E402

EXT_ID = "diijmkpljheligcamccifepinpejmngb"
ORIGIN = f"chrome-extension://{EXT_ID}/"

FAKE_RUNTIME = Runtime(
    key="windows-powershell",
    label="Windows PowerShell 5.1 (test)",
    path=r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",
    version="5.1",
)


@pytest.fixture(autouse=True)
def isolated_data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("CPB_DATA_DIR", str(tmp_path / "data"))
    yield


@pytest.fixture
def cfg():
    return copy.deepcopy(config_module.DEFAULTS)


@pytest.fixture
def host(tmp_path):
    out = io.BytesIO()
    instance = Host(
        ORIGIN,
        out,
        cfg=copy.deepcopy(config_module.DEFAULTS),
        runtimes=[FAKE_RUNTIME],
        clock=lambda: 1000.0,
    )
    instance.out = out
    return instance


@pytest.fixture
def rpc(host):
    def call(action, payload=None, request_id=None):
        return host.handle(
            {
                "protocol": "CPB/1.0",
                "action": action,
                "request_id": request_id or f"req-{uuid.uuid4()}",
                "payload": payload or {},
            }
        )

    return call


class StubExecutor:
    def __init__(self):
        self.started = []
        self.active_ids = []

    def start(self, **kwargs):
        self.started.append(kwargs)
        execution_id = f"exec-{len(self.started)}"

        class _Handle:
            pass

        handle = _Handle()
        handle.execution_id = execution_id
        return handle

    def cancel(self, execution_id):
        return False

    def stop_all(self):
        return 0


@pytest.fixture
def stub_executor():
    return StubExecutor()


@pytest.fixture
def prepared(rpc):
    rpc("HELLO", {"client_version": "test"})
    response = rpc("PREPARE", {"command": "Get-Date", "cwd": str(Path.cwd())})
    assert response["ok"] is True
    return response["payload"]["prepared"]
