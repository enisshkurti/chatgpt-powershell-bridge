"""Configuration handling.

The configuration lives outside the source tree so that upgrades never need to
overwrite user settings:

    %LOCALAPPDATA%\\ChatGptPowerShellBridge\\config.json

Set ``CPB_DATA_DIR`` to relocate it (used by tests and portable installs).
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any

APP_NAME = "ChatGptPowerShellBridge"
CONFIG_FILENAME = "config.json"
SCHEMA_VERSION = "1.0"

DEFAULTS: dict[str, Any] = {
    "schema_version": SCHEMA_VERSION,
    # Security defaults: nothing executes until the user opts in.
    "simulation_mode": True,
    "allow_real_execution": False,
    # Automation is off by default and is a separate decision from execution.
    "auto_insert_results": False,
    "auto_submit_results": False,
    # Empty list means "the chosen directory must exist"; approvals still bind
    # to the exact directory shown to the user.
    "user_approved_directories": [],
    "timeout_seconds": 120,
    "max_timeout_seconds": 600,
    "max_output_bytes": 262144,
    "default_runtime": "auto",
    "history_limit": 200,
    "log_level": "info",
    "allowed_extension_ids": ["diijmkpljheligcamccifepinpejmngb"],
}

_INT_FIELDS = {
    "timeout_seconds": (1, 600),
    "max_timeout_seconds": (1, 3600),
    "max_output_bytes": (1024, 4 * 1024 * 1024),
    "history_limit": (0, 1000),
}
_BOOL_FIELDS = (
    "simulation_mode",
    "allow_real_execution",
    "auto_insert_results",
    "auto_submit_results",
)


def _package_root() -> Path:
    """Directory that holds the bridge package (or the frozen executable)."""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def data_dir() -> Path:
    override = os.environ.get("CPB_DATA_DIR")
    if override:
        return Path(override).expanduser()

    # The installer records the chosen root so a custom -InstallDir keeps its
    # configuration, logs and history next to the program.
    try:
        marker = _package_root() / "cpb-data-dir.txt"
        if marker.is_file():
            recorded = marker.read_text(encoding="utf-8").strip()
            if recorded:
                return Path(recorded)
    except OSError:
        pass

    base = os.environ.get("LOCALAPPDATA")
    if base:
        return Path(base) / APP_NAME
    return Path.home() / f".{APP_NAME.lower()}"


def config_path() -> Path:
    return data_dir() / CONFIG_FILENAME


def _normalize_paths(values: Any) -> list[str]:
    if not isinstance(values, list):
        return []
    cleaned: list[str] = []
    for value in values:
        if not isinstance(value, str) or not value.strip():
            continue
        cleaned.append(str(Path(value).expanduser().absolute()))
    return cleaned


def _coerce(raw: dict[str, Any]) -> dict[str, Any]:
    cfg = json.loads(json.dumps(DEFAULTS))  # deep copy

    for key in _BOOL_FIELDS:
        value = raw.get(key)
        if isinstance(value, bool):
            cfg[key] = value

    for key, (low, high) in _INT_FIELDS.items():
        value = raw.get(key)
        if isinstance(value, bool) or not isinstance(value, int):
            continue
        cfg[key] = max(low, min(high, value))

    runtime = raw.get("default_runtime")
    if isinstance(runtime, str) and runtime in {"auto", "windows-powershell", "pwsh"}:
        cfg["default_runtime"] = runtime

    level = raw.get("log_level")
    if isinstance(level, str) and level in {"debug", "info", "warning", "error"}:
        cfg["log_level"] = level

    cfg["user_approved_directories"] = _normalize_paths(
        raw.get("user_approved_directories")
    )

    ids = raw.get("allowed_extension_ids")
    if isinstance(ids, list):
        valid = [
            item
            for item in ids
            if isinstance(item, str) and len(item) == 32 and item.isalpha()
        ]
        if valid:
            cfg["allowed_extension_ids"] = valid

    cfg["timeout_seconds"] = min(cfg["timeout_seconds"], cfg["max_timeout_seconds"])
    return cfg


def load_config() -> dict[str, Any]:
    path = config_path()
    try:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return json.loads(json.dumps(DEFAULTS))
    if not isinstance(raw, dict):
        return json.loads(json.dumps(DEFAULTS))
    return _coerce(raw)


def save_config(cfg: dict[str, Any]) -> None:
    path = config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(_coerce(cfg), indent=2, sort_keys=True) + "\n"
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".config-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(payload)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def public_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Fields the extension is allowed to see (never file paths of the host)."""
    return {
        "simulation_mode": cfg["simulation_mode"],
        "allow_real_execution": cfg["allow_real_execution"],
        "auto_insert_results": cfg["auto_insert_results"],
        "auto_submit_results": cfg["auto_submit_results"],
        "timeout_seconds": cfg["timeout_seconds"],
        "max_timeout_seconds": cfg["max_timeout_seconds"],
        "max_output_bytes": cfg["max_output_bytes"],
        "default_runtime": cfg["default_runtime"],
        "approved_directories": list(cfg["user_approved_directories"]),
        "approved_directory_count": len(cfg["user_approved_directories"]),
    }


SETTABLE_FIELDS = (
    "simulation_mode",
    "allow_real_execution",
    "auto_insert_results",
    "auto_submit_results",
    "timeout_seconds",
    "max_output_bytes",
    "default_runtime",
    "user_approved_directories",
)


def update_config(cfg: dict[str, Any], changes: dict[str, Any]) -> dict[str, Any]:
    """Apply a user-initiated settings change and persist it."""
    if not isinstance(changes, dict):
        raise ValueError("INVALID_SETTINGS")
    unknown = set(changes) - set(SETTABLE_FIELDS)
    if unknown:
        raise ValueError("UNKNOWN_SETTING")
    merged = dict(cfg)
    merged.update(changes)
    updated = _coerce(merged)
    save_config(updated)
    return updated


def reset_data_dir(path: Path | None = None) -> None:
    """Test helper: remove a data directory."""
    target = path or data_dir()
    if target.exists():
        shutil.rmtree(target)
