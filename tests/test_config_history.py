import json

import pytest

from bridge import config as config_module
from bridge.history import History


def test_defaults_are_safe():
    cfg = config_module.load_config()
    assert cfg["simulation_mode"] is True
    assert cfg["allow_real_execution"] is False
    assert cfg["auto_insert_results"] is False
    assert cfg["auto_submit_results"] is False


def test_invalid_values_are_ignored():
    path = config_module.config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(
            {
                "simulation_mode": "yes",
                "timeout_seconds": 99999,
                "max_timeout_seconds": 600,
                "default_runtime": "powershell-9",
                "allowed_extension_ids": ["not-an-id"],
            }
        ),
        encoding="utf-8",
    )
    cfg = config_module.load_config()
    assert cfg["simulation_mode"] is True
    assert cfg["timeout_seconds"] == 600
    assert cfg["default_runtime"] == "auto"
    assert cfg["allowed_extension_ids"]


def test_corrupt_config_falls_back():
    path = config_module.config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("{{{", encoding="utf-8")
    assert config_module.load_config()["simulation_mode"] is True


def test_roundtrip_and_unknown_setting():
    cfg = config_module.load_config()
    updated = config_module.update_config(cfg, {"simulation_mode": False})
    assert updated["simulation_mode"] is False
    assert config_module.load_config()["simulation_mode"] is False
    with pytest.raises(ValueError):
        config_module.update_config(cfg, {"arbitrary": 1})


def test_install_marker_sets_data_dir(tmp_path, monkeypatch):
    monkeypatch.delenv("CPB_DATA_DIR", raising=False)
    app = tmp_path / "app"
    app.mkdir()
    (app / "cpb-data-dir.txt").write_text(str(tmp_path / "custom"), encoding="utf-8")
    monkeypatch.setattr(config_module, "_package_root", lambda: app)
    assert config_module.data_dir() == tmp_path / "custom"


def test_environment_overrides_marker(tmp_path, monkeypatch):
    app = tmp_path / "app"
    app.mkdir()
    (app / "cpb-data-dir.txt").write_text(str(tmp_path / "ignored"), encoding="utf-8")
    monkeypatch.setattr(config_module, "_package_root", lambda: app)
    monkeypatch.setenv("CPB_DATA_DIR", str(tmp_path / "env"))
    assert config_module.data_dir() == tmp_path / "env"


def test_public_config_exposes_only_extension_fields():
    cfg = config_module.load_config()
    cfg["user_approved_directories"] = [r"C:\work\project"]
    public = config_module.public_config(cfg)
    assert "allowed_extension_ids" not in public
    assert "log_level" not in public
    assert public["approved_directory_count"] == 1
    assert public["approved_directories"] == [r"C:\work\project"]


def test_history_roundtrip(tmp_path):
    history = History(tmp_path / "history.jsonl", limit=5)
    history.append(
        {
            "execution_id": "e1",
            "command": "Get-Date",
            "status": "COMPLETED",
            "exit_code": 0,
            "stdout": "ok",
        }
    )
    entries = history.list()
    assert entries[0]["command"] == "Get-Date"
    assert entries[0]["status"] == "COMPLETED"


def test_history_compaction(tmp_path):
    history = History(tmp_path / "history.jsonl", limit=3)
    for index in range(20):
        history.append({"execution_id": str(index), "command": "Get-Date"})
    lines = (tmp_path / "history.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) <= 6
    assert history.list()[-1]["execution_id"] == "19"


def test_history_clear(tmp_path):
    history = History(tmp_path / "history.jsonl", limit=3)
    history.append({"execution_id": "e", "command": "x"})
    history.clear()
    assert history.list() == []


def test_history_disabled(tmp_path):
    history = History(tmp_path / "history.jsonl", limit=0)
    history.append({"execution_id": "e", "command": "x"})
    assert not (tmp_path / "history.jsonl").exists()
