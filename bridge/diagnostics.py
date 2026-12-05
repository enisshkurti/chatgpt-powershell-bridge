"""Standalone diagnostic tool: ``python -m bridge.diagnostics``.

Checks the installation end to end without executing user commands. Exit code
0 means every required check passed. ``--json`` prints machine-readable output.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

if __package__ in (None, ""):  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from bridge import __version__, protocol
from bridge import config as config_module
from bridge.approvals import binding_hash
from bridge.executor import runtime_smoke_test
from bridge.host import Host
from bridge.runtimes import detect_runtimes
from security.policy import ORIGIN_RE

HOST_NAME = "com.chatgpt.powershell_bridge"
BROWSER_REGISTRY = {
    "Chrome": r"Software\Google\Chrome\NativeMessagingHosts",
    "Edge": r"Software\Microsoft\Edge\NativeMessagingHosts",
    "Brave": r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts",
}
EXTENSION_FILES = ("manifest.json", "background.js", "content.js", "ui/popup.html")


def _result(name: str, status: str, detail: str = "") -> dict[str, str]:
    return {"check": name, "status": status, "detail": detail}


def check_environment() -> dict[str, str]:
    version = ".".join(str(part) for part in sys.version_info[:3])
    return _result("python", "PASS", f"Python {version}")


def check_config() -> dict[str, str]:
    cfg = config_module.load_config()
    path = config_module.config_path()
    try:
        config_module.save_config(cfg)
    except OSError as exc:
        return _result("config", "FAIL", f"cannot write {path}: {exc}")
    mode = "simulation" if cfg["simulation_mode"] else (
        "real execution enabled" if cfg["allow_real_execution"] else "locked"
    )
    return _result("config", "PASS", f"{path} ({mode})")


def check_runtimes() -> tuple[dict[str, str], list]:
    runtimes = detect_runtimes()
    if not runtimes:
        return _result("powershell", "FAIL", "no PowerShell runtime found"), []
    labels = ", ".join(f"{runtime.label}" for runtime in runtimes)
    return _result("powershell", "PASS", labels), runtimes


def check_execution(runtimes: list) -> dict[str, str]:
    if not runtimes:
        return _result("execution", "SKIP", "no runtime")
    ok, output = runtime_smoke_test(runtimes[0].path)
    if ok:
        return _result("execution", "PASS", "harmless command completed")
    return _result("execution", "FAIL", output[:200])


def _native_manifest_paths() -> dict[str, str | None]:
    if os.name != "nt":
        return {name: None for name in BROWSER_REGISTRY}
    import winreg

    found: dict[str, str | None] = {}
    for browser, key_path in BROWSER_REGISTRY.items():
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, f"{key_path}\\{HOST_NAME}") as key:
                value, _ = winreg.QueryValueEx(key, None)
                found[browser] = value
        except OSError:
            found[browser] = None
    return found


def check_registration() -> dict[str, str]:
    paths = _native_manifest_paths()
    if os.name != "nt":
        return _result("native-messaging", "SKIP", "not running on Windows")
    registered = {name: value for name, value in paths.items() if value}
    if not registered:
        return _result("native-messaging", "FAIL", "host is not registered for any browser")
    problems = []
    for browser, value in registered.items():
        manifest = Path(value)
        if not manifest.is_file():
            problems.append(f"{browser}: manifest missing")
            continue
        try:
            data = json.loads(manifest.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            problems.append(f"{browser}: manifest unreadable")
            continue
        if not Path(data.get("path", "")).is_file():
            problems.append(f"{browser}: launcher missing")
        if not data.get("allowed_origins"):
            problems.append(f"{browser}: no allowed origins")
    if problems:
        return _result("native-messaging", "FAIL", "; ".join(problems))
    return _result("native-messaging", "PASS", ", ".join(sorted(registered)))


def _find_extension_dir(repo_root: Path) -> Path | None:
    candidates = (
        repo_root / "extension",
        config_module.data_dir() / "app" / "extension",
        config_module.data_dir() / "extension",
    )
    for candidate in candidates:
        if candidate.is_dir():
            return candidate
    return None


def check_extension(repo_root: Path, cfg: dict[str, Any]) -> dict[str, str]:
    extension_dir = _find_extension_dir(repo_root)
    if extension_dir is None:
        return _result("extension", "SKIP", "extension folder not found (packaged build)")
    missing = [name for name in EXTENSION_FILES if not (extension_dir / name).is_file()]
    if missing:
        return _result("extension", "FAIL", "missing: " + ", ".join(missing))
    try:
        manifest = json.loads((extension_dir / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return _result("extension", "FAIL", str(exc))
    if manifest.get("manifest_version") != 3:
        return _result("extension", "FAIL", "not a Manifest V3 extension")
    if not manifest.get("key"):
        return _result("extension", "FAIL", "extension key missing (unstable id)")
    return _result("extension", "PASS", f"version {manifest.get('version')}")


def check_protocol(cfg: dict[str, Any]) -> dict[str, str]:
    try:
        origin = f"chrome-extension://{cfg['allowed_extension_ids'][0]}/"
    except (KeyError, IndexError):
        return _result("protocol", "FAIL", "no allowed extension id configured")
    if not ORIGIN_RE.match(origin):
        return _result("protocol", "FAIL", "invalid extension id")
    import io

    host = Host(origin, io.BytesIO(), cfg=cfg, runtimes=[], clock=lambda: 0.0)
    response = host.handle(
        {
            "protocol": protocol.PROTOCOL,
            "action": "PING",
            "request_id": "diagnostic-01",
            "payload": {},
        }
    )
    if response.get("ok"):
        return _result("protocol", "PASS", f"host {__version__}")
    return _result("protocol", "FAIL", json.dumps(response.get("error", {})))


def check_binding() -> dict[str, str]:
    first = binding_hash("Get-Date", r"C:\Temp", "windows-powershell")
    second = binding_hash("Get-Date ", r"C:\Temp", "windows-powershell")
    if first == second:
        return _result("approval-binding", "FAIL", "hash does not bind the command text")
    return _result("approval-binding", "PASS", "hash binds command, cwd and runtime")


def run_checks(repo_root: Path) -> list[dict[str, str]]:
    cfg = config_module.load_config()
    runtime_result, runtimes = check_runtimes()
    return [
        check_environment(),
        check_config(),
        runtime_result,
        check_execution(runtimes),
        check_registration(),
        check_extension(repo_root, cfg),
        check_protocol(cfg),
        check_binding(),
    ]


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    repo_root = Path(__file__).resolve().parent.parent
    results = run_checks(repo_root)
    failed = [item for item in results if item["status"] == "FAIL"]

    if "--json" in argv:
        print(json.dumps({"version": __version__, "results": results}, indent=2))
    else:
        print(f"ChatGPT PowerShell Bridge diagnostics (host {__version__})")
        for item in results:
            line = f"[{item['status']}] {item['check']}"
            if item["detail"]:
                line += f" - {item['detail']}"
            print(line)
        print()
        print("All required checks passed." if not failed else f"{len(failed)} check(s) failed.")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
