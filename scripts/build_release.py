"""Build the release archives and SHA-256 checksums.

Usage:
    python scripts/build_release.py [--skip-checks]

Creates, in dist/:
    CHATGPT-POWERSHELL-BRIDGE-v<version>-windows-x64.zip
    CHATGPT-POWERSHELL-BRIDGE-extension-v<version>.zip
    CHATGPT-POWERSHELL-BRIDGE-native-host-v<version>.zip
    SHA256SUMS.txt

If dist/CPB-NativeHost.exe exists (built with PyInstaller), it is bundled so
users do not need Python.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
FIXED_TIME = (2026, 1, 1, 0, 0, 0)

EXCLUDE_DIRS = {
    "__pycache__",
    ".venv",
    "legacy",
    ".git",
    ".buildtmp",
    "dist",
    "node_modules",
    "logs",
}
EXCLUDE_SUFFIXES = {".pyc", ".bak", ".sqlite3", ".log"}


def version() -> str:
    text = (ROOT / "bridge" / "__init__.py").read_text(encoding="utf-8")
    match = re.search(r'__version__\s*=\s*"([^"]+)"', text)
    if not match:
        raise SystemExit("Could not read __version__ from bridge/__init__.py")
    return match.group(1)


def check_tag(expected: str, tag: str) -> None:
    """Refuse to build an archive whose version does not match the release tag."""
    cleaned = tag.strip()
    if cleaned.startswith("v"):
        cleaned = cleaned[1:]
    if cleaned == expected:
        return
    # Pre-release tags such as v1.0.1-rc.1 still describe version 1.0.1.
    if cleaned.startswith(expected + "-"):
        return
    raise SystemExit(f"tag {tag!r} does not match version {expected!r}")


def check_executable(expected: str) -> None:
    """The bundled host must report the version being packaged."""
    exe = DIST / "CPB-NativeHost.exe"
    if not exe.exists():
        return
    import subprocess

    try:
        completed = subprocess.run(
            [str(exe), "--version"], capture_output=True, text=True, timeout=60, shell=False
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise SystemExit(f"could not run the standalone host: {exc}") from exc
    reported = (completed.stdout or "").strip()
    if reported != expected:
        raise SystemExit(
            f"standalone host reports {reported!r}, expected {expected!r}; rebuild it first"
        )


def check_versions(expected: str) -> None:
    manifest = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))
    if manifest.get("version") != expected:
        raise SystemExit(
            f"extension/manifest.json version {manifest.get('version')} != {expected}"
        )
    pyproject = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    match = re.search(r'^version\s*=\s*"([^"]+)"', pyproject, re.M)
    if not match or match.group(1) != expected:
        raise SystemExit("pyproject.toml version does not match")
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    if f"## [{expected}]" not in changelog:
        raise SystemExit(f"CHANGELOG.md has no section for {expected}")


def collect(paths: list[Path], base: Path) -> list[tuple[Path, str]]:
    entries: list[tuple[Path, str]] = []
    for path in paths:
        if path.is_file():
            entries.append((path, path.relative_to(base).as_posix()))
            continue
        for item in sorted(path.rglob("*")):
            if not item.is_file():
                continue
            if any(part in EXCLUDE_DIRS for part in item.relative_to(base).parts):
                continue
            if item.suffix in EXCLUDE_SUFFIXES:
                continue
            if item.name.endswith(".pyc") or item.name == ".DS_Store":
                continue
            entries.append((item, item.relative_to(base).as_posix()))
    return entries


TEXT_SUFFIXES = {
    ".py",
    ".js",
    ".cjs",
    ".mjs",
    ".css",
    ".html",
    ".md",
    ".json",
    ".ps1",
    ".sh",
    ".toml",
    ".txt",
    ".yml",
    ".yaml",
    ".svg",
    ".gitignore",
    ".gitattributes",
}


def normalize(data: bytes, suffix: str) -> bytes:
    """Store text with LF endings so the archive does not depend on the
    checkout's line-ending settings (a Windows clone with autocrlf would
    otherwise produce a different zip for the same commit)."""
    if suffix in TEXT_SUFFIXES or suffix == "":
        return data.replace(b"\r\n", b"\n")
    return data


def write_zip(target: Path, entries: list[tuple[Path, str]], prefix: str = "") -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for source, relative in sorted(entries, key=lambda item: item[1]):
            info = zipfile.ZipInfo(prefix + relative, date_time=FIXED_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, normalize(source.read_bytes(), source.suffix.lower()))
    print(f"  {target.relative_to(ROOT)} ({target.stat().st_size:,} bytes)")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build(skip_checks: bool = False, expect_tag: str | None = None) -> None:
    current = version()
    if not skip_checks:
        check_versions(current)
        check_executable(current)
    if expect_tag:
        check_tag(current, expect_tag)

    DIST.mkdir(exist_ok=True)
    exe = DIST / "CPB-NativeHost.exe"
    print(f"Building release {current}")

    source_paths = [
        ROOT / "bridge",
        ROOT / "security",
        ROOT / "extension",
        ROOT / "install",
        ROOT / "scripts",
        ROOT / "tests",
        ROOT / "docs",
        ROOT / "pyproject.toml",
        ROOT / "README.md",
        ROOT / "LICENSE",
        ROOT / "CHANGELOG.md",
        ROOT / "RELEASE_NOTES.md",
        ROOT / "PROJECT_STATUS.md",
        ROOT / "ROADMAP.md",
        ROOT / "SECURITY.md",
        ROOT / "PRIVACY.md",
        ROOT / "CONTRIBUTING.md",
        ROOT / "CODE_OF_CONDUCT.md",
    ]
    entries = collect([path for path in source_paths if path.exists()], ROOT)
    for required in ("README.md", "LICENSE", "CHANGELOG.md"):
        if not any(relative == required for _, relative in entries):
            raise SystemExit(f"{required} is missing; release would be incomplete")

    staging = ROOT / ".buildtmp" / "release"
    if staging.exists():
        import shutil

        shutil.rmtree(staging)
    staging.mkdir(parents=True)

    standalone: list[tuple[Path, str]] = []
    if exe.exists():
        print("  including standalone host executable")
        standalone = [(exe, "native-host/CPB-NativeHost.exe")]

    main_zip = DIST / f"CHATGPT-POWERSHELL-BRIDGE-v{current}-windows-x64.zip"
    write_zip(main_zip, entries + standalone, prefix="CHATGPT-POWERSHELL-BRIDGE/")

    extension_entries = collect([ROOT / "extension"], ROOT / "extension")
    extension_zip = DIST / f"CHATGPT-POWERSHELL-BRIDGE-extension-v{current}.zip"
    write_zip(extension_zip, extension_entries)

    host_entries = collect([ROOT / "bridge", ROOT / "security"], ROOT)
    host_zip = DIST / f"CHATGPT-POWERSHELL-BRIDGE-native-host-v{current}.zip"
    write_zip(
        host_zip,
        host_entries + [(exe, "CPB-NativeHost.exe")] if exe.exists() else host_entries,
    )

    artifacts = [main_zip, extension_zip, host_zip]
    lines = [f"{sha256(path)}  {path.name}" for path in artifacts]
    checksums = DIST / "SHA256SUMS.txt"
    checksums.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(f"  {checksums.relative_to(ROOT)}")
    print("Done.")


if __name__ == "__main__":
    arguments = sys.argv[1:]
    tag_value = os.environ.get("CPB_RELEASE_TAG")
    if "--expect-tag" in arguments:
        index = arguments.index("--expect-tag")
        tag_value = arguments[index + 1] if index + 1 < len(arguments) else ""
    build(skip_checks="--skip-checks" in arguments, expect_tag=tag_value or None)
