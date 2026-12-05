"""Local execution history (JSONL) with redacted output."""

from __future__ import annotations

import json
import os
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

MAX_STORED_OUTPUT = 20000


class History:
    def __init__(self, path: Path, limit: int = 200) -> None:
        self._path = path
        self._limit = max(0, int(limit))
        self._lock = threading.Lock()

    @property
    def path(self) -> Path:
        return self._path

    def append(self, record: dict[str, Any]) -> None:
        if self._limit == 0:
            return
        entry = {
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "execution_id": record.get("execution_id"),
            "command": str(record.get("command", ""))[:4000],
            "cwd": record.get("cwd"),
            "runtime": record.get("runtime"),
            "status": record.get("status"),
            "exit_code": record.get("exit_code"),
            "duration_ms": record.get("duration_ms"),
            "risk_level": (record.get("risk") or {}).get("level"),
            "stdout": str(record.get("stdout", ""))[:MAX_STORED_OUTPUT],
            "stderr": str(record.get("stderr", ""))[:MAX_STORED_OUTPUT],
            "truncated": bool(record.get("truncated")),
            "redactions": (record.get("redaction") or {}).get("count", 0),
        }
        with self._lock:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            with self._path.open("a", encoding="utf-8", newline="\n") as handle:
                handle.write(json.dumps(entry, ensure_ascii=False) + "\n")
            self._compact()

    def _compact(self) -> None:
        try:
            lines = self._path.read_text(encoding="utf-8").splitlines()
        except OSError:
            return
        if len(lines) <= self._limit * 2:
            return
        keep = lines[-self._limit :]
        fd, tmp = tempfile.mkstemp(dir=str(self._path.parent), prefix=".history-", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
                handle.write("\n".join(keep) + "\n")
            os.replace(tmp, self._path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)

    def list(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            try:
                lines = self._path.read_text(encoding="utf-8").splitlines()
            except OSError:
                return []
        entries: list[dict[str, Any]] = []
        for line in lines[-max(0, limit) :]:
            try:
                value = json.loads(line)
            except ValueError:
                continue
            if isinstance(value, dict):
                entries.append(value)
        return entries

    def clear(self) -> None:
        with self._lock:
            try:
                self._path.unlink()
            except FileNotFoundError:
                pass
            except OSError:
                self._path.write_text("", encoding="utf-8")
