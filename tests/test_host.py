import copy
import io

from bridge import config as config_module
from bridge import protocol
from bridge.host import Host
from tests.conftest import FAKE_RUNTIME, ORIGIN, StubExecutor


def make_host(cfg, executor=None):
    out = io.BytesIO()
    host = Host(
        ORIGIN,
        out,
        cfg=cfg,
        runtimes=[FAKE_RUNTIME],
        clock=lambda: 1000.0,
        executor=executor,
    )
    host.out = out
    return host


def send(host, action, payload=None, request_id=None):
    return host.handle(
        {
            "protocol": "CPB/1.0",
            "action": action,
            "request_id": request_id or f"req-{action.lower()}-0001",
            "payload": payload or {},
        }
    )


def test_rejects_unknown_origin():
    cfg = copy.deepcopy(config_module.DEFAULTS)
    host = Host(f"chrome-extension://{'b' * 32}/", io.BytesIO(), cfg=cfg, runtimes=[])
    response = send(host, "PING")
    assert response["ok"] is False
    assert response["error"]["code"] == "ORIGIN_NOT_ALLOWED"


def test_handshake_required():
    host = make_host(copy.deepcopy(config_module.DEFAULTS))
    response = send(host, "PREPARE", {"command": "Get-Date"})
    assert response["ok"] is False
    assert response["error"]["code"] == "SESSION_NOT_ESTABLISHED"


def test_hello_reports_state(rpc):
    response = rpc("HELLO", {"client_version": "1.0.0"})
    assert response["ok"] is True
    payload = response["payload"]
    assert payload["execution_mode"] == "simulation"
    assert payload["capabilities"]
    assert payload["runtimes"][0]["key"] == "windows-powershell"


def test_prepare_binds_directory_and_risk(rpc, tmp_path):
    rpc("HELLO", {})
    response = rpc("PREPARE", {"command": "Remove-Item x -Recurse", "cwd": str(tmp_path)})
    prepared = response["payload"]["prepared"]
    assert prepared["cwd"] == str(tmp_path.resolve())
    assert prepared["risk"]["level"] == "high"
    assert len(prepared["command_hash"]) == 64


def test_prepare_rejects_missing_directory(rpc, tmp_path):
    rpc("HELLO", {})
    response = rpc("PREPARE", {"command": "Get-Date", "cwd": str(tmp_path / "missing")})
    assert response["error"]["code"] == "DIRECTORY_NOT_FOUND"


def test_prepare_rejects_empty_command(rpc):
    rpc("HELLO", {})
    response = rpc("PREPARE", {"command": "   "})
    assert response["error"]["code"] == "COMMAND_REQUIRED"


def test_simulation_never_spawns_process():
    cfg = copy.deepcopy(config_module.DEFAULTS)
    stub = StubExecutor()
    host = make_host(cfg, executor=stub)
    send(host, "HELLO", {})
    prepared = send(host, "PREPARE", {"command": "Get-Date"})["payload"]["prepared"]
    response = send(
        host,
        "EXECUTE",
        {
            "confirm": True,
            "approval_id": prepared["approval_id"],
            "token": prepared["token"],
            "command_hash": prepared["command_hash"],
        },
    )
    assert response["ok"] is True
    assert response["payload"]["execution"]["status"] == "SIMULATED"
    assert response["payload"]["execution"]["executed"] is False
    assert stub.started == []


def test_execution_requires_confirmation():
    cfg = copy.deepcopy(config_module.DEFAULTS)
    stub = StubExecutor()
    host = make_host(cfg, executor=stub)
    send(host, "HELLO", {})
    prepared = send(host, "PREPARE", {"command": "Get-Date"})["payload"]["prepared"]
    response = send(
        host,
        "EXECUTE",
        {
            "approval_id": prepared["approval_id"],
            "token": prepared["token"],
            "command_hash": prepared["command_hash"],
        },
    )
    assert response["error"]["code"] == "CONFIRMATION_REQUIRED"
    assert stub.started == []


def test_tampered_command_never_executes():
    cfg = copy.deepcopy(config_module.DEFAULTS)
    cfg["simulation_mode"] = False
    cfg["allow_real_execution"] = True
    stub = StubExecutor()
    host = make_host(cfg, executor=stub)
    send(host, "HELLO", {})
    prepared = send(host, "PREPARE", {"command": "Get-Date"})["payload"]["prepared"]
    response = send(
        host,
        "EXECUTE",
        {
            "confirm": True,
            "approval_id": prepared["approval_id"],
            "token": prepared["token"],
            "command_hash": "0" * 64,
        },
    )
    assert response["error"]["code"] == "APPROVAL_BINDING_MISMATCH"
    assert stub.started == []


def test_replayed_execute_runs_once():
    cfg = copy.deepcopy(config_module.DEFAULTS)
    cfg["simulation_mode"] = False
    cfg["allow_real_execution"] = True
    stub = StubExecutor()
    host = make_host(cfg, executor=stub)
    send(host, "HELLO", {})
    prepared = send(host, "PREPARE", {"command": "Get-Date"})["payload"]["prepared"]
    payload = {
        "confirm": True,
        "approval_id": prepared["approval_id"],
        "token": prepared["token"],
        "command_hash": prepared["command_hash"],
    }
    first = send(host, "EXECUTE", payload, request_id="replay-request-1")
    second = send(host, "EXECUTE", payload, request_id="replay-request-1")
    assert first["payload"]["execution_id"] == second["payload"]["execution_id"]
    assert len(stub.started) == 1


def test_emergency_stop_clears_approvals(rpc):
    rpc("HELLO", {})
    rpc("PREPARE", {"command": "Get-Date"})
    response = rpc("STOP_ALL")
    assert response["ok"] is True
    assert response["payload"]["approvals_cleared"] == 1
    assert rpc("GET_STATE")["payload"]["pending_approvals"] == 0


def test_settings_update_and_validation(rpc):
    rpc("HELLO", {})
    assert rpc("SET_CONFIG", {"settings": {"bogus": 1}, "confirm": True})["ok"] is False
    assert rpc("SET_CONFIG", {"settings": {"simulation_mode": False}})["ok"] is False
    response = rpc("SET_CONFIG", {"settings": {"simulation_mode": False}, "confirm": True})
    assert response["ok"] is True
    assert config_module.load_config()["simulation_mode"] is False
    assert rpc("GET_STATE")["payload"]["execution_mode"] == "locked"


def test_clear_history_requires_confirmation(rpc):
    rpc("HELLO", {})
    assert rpc("CLEAR_HISTORY")["error"]["code"] == "CONFIRMATION_REQUIRED"
    assert rpc("CLEAR_HISTORY", {"confirm": True})["ok"] is True


def test_oversized_result_is_fitted(tmp_path):
    host = make_host(copy.deepcopy(config_module.DEFAULTS))
    host.send(
        protocol.ok("big-response-1", stdout="x" * (protocol.MAX_OUTBOUND_BYTES + 1000))
    )
    host.out.seek(0)
    message = protocol.read_message(host.out)
    assert message["payload"]["truncated"] is True
    assert len(message["payload"]["stdout"]) < protocol.MAX_OUTBOUND_BYTES
