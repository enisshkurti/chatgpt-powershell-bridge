"""Working-directory validation.

The bridge never claims filesystem isolation. This module only guarantees that
the directory the user saw in the approval prompt is the directory the process
actually starts in, that it exists, and — when the user has configured approved
roots — that it resolves inside one of them.
"""

from __future__ import annotations

import os
from pathlib import Path


class PathError(Exception):
    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(code + (f": {detail}" if detail else ""))
        self.code = code
        self.detail = detail


def _is_within(candidate: Path, root: Path) -> bool:
    try:
        candidate.relative_to(root)
        return True
    except ValueError:
        return False


def resolve_directory(
    requested: str | None,
    approved_roots: list[str] | None = None,
    *,
    home: str | None = None,
) -> str:
    """Return the canonical absolute directory for a request.

    Resolution follows symlinks and junctions so that the approved path cannot
    be used to re-target a different directory after approval.
    """
    approved_roots = approved_roots or []

    if requested is None or (isinstance(requested, str) and not requested.strip()):
        candidate = Path(home or os.path.expanduser("~"))
    elif not isinstance(requested, str):
        raise PathError("INVALID_DIRECTORY")
    else:
        raw = requested.strip().strip('"')
        if "\x00" in raw or "\n" in raw or "\r" in raw:
            raise PathError("INVALID_DIRECTORY")
        try:
            candidate = Path(raw).expanduser()
        except (OSError, ValueError) as exc:
            raise PathError("INVALID_DIRECTORY", str(exc)) from exc

    try:
        candidate = candidate.absolute()
    except OSError as exc:
        raise PathError("INVALID_DIRECTORY", str(exc)) from exc

    if not candidate.exists():
        raise PathError("DIRECTORY_NOT_FOUND", str(candidate))
    if not candidate.is_dir():
        raise PathError("NOT_A_DIRECTORY", str(candidate))

    try:
        resolved = candidate.resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise PathError("DIRECTORY_UNRESOLVABLE", str(exc)) from exc

    if approved_roots:
        roots: list[Path] = []
        for entry in approved_roots:
            try:
                roots.append(Path(entry).expanduser().resolve(strict=True))
            except (OSError, RuntimeError):
                continue
        if not roots:
            raise PathError("APPROVED_ROOTS_UNAVAILABLE")
        if not any(_is_within(resolved, root) for root in roots):
            raise PathError("DIRECTORY_NOT_APPROVED", str(resolved))

    return str(resolved)
