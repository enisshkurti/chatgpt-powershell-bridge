"""PowerShell runtime discovery."""

from __future__ import annotations

import os
import shutil
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass(frozen=True)
class Runtime:
    key: str
    label: str
    path: str
    version: str

    def to_dict(self) -> dict[str, str]:
        return asdict(self)


def _candidates() -> list[tuple[str, str, Path]]:
    found: list[tuple[str, str, Path]] = []
    system_root = Path(os.environ.get("SystemRoot", r"C:\Windows"))

    windows_ps = system_root / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    if windows_ps.is_file():
        found.append(("windows-powershell", "Windows PowerShell 5.1", windows_ps))

    pwsh_candidates = [
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "PowerShell" / "7" / "pwsh.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WindowsApps" / "pwsh.exe",
    ]
    which = shutil.which("pwsh.exe") or shutil.which("pwsh")
    if which:
        pwsh_candidates.insert(0, Path(which))
    for candidate in pwsh_candidates:
        if candidate.is_file():
            found.append(("pwsh", "PowerShell 7+", candidate))
            break

    # Non-Windows hosts (test runners, CI) can still resolve a shell.
    if not found:
        for name in ("pwsh", "powershell"):
            which = shutil.which(name)
            if which:
                found.append(("windows-powershell", "PowerShell", Path(which)))
                break

    return found


def _query_version(path: Path) -> str:
    try:
        completed = subprocess.run(
            [
                str(path),
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "$PSVersionTable.PSVersion.ToString()",
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
            shell=False,
        )
        version = (completed.stdout or "").strip().splitlines()
        return version[-1].strip() if version else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def detect_runtimes() -> list[Runtime]:
    runtimes: list[Runtime] = []
    for key, label, path in _candidates():
        version = _query_version(path)
        if not version:
            continue
        runtimes.append(Runtime(key=key, label=f"{label} ({version})", path=str(path), version=version))
    return runtimes


def select_runtime(runtimes: list[Runtime], preference: str) -> Runtime | None:
    if not runtimes:
        return None
    if preference and preference != "auto":
        for runtime in runtimes:
            if runtime.key == preference:
                return runtime
    for runtime in runtimes:
        if runtime.key == "pwsh":
            return runtime
    return runtimes[0]
