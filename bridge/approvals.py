"""Single-use approvals bound to an exact command, directory and runtime."""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
import uuid
from dataclasses import dataclass
from typing import Any

APPROVAL_TTL_SECONDS = 300


def binding_hash(command: str, cwd: str, runtime: str) -> str:
    payload = json.dumps(
        {"command": command, "cwd": cwd, "runtime": runtime},
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


@dataclass
class PreparedCommand:
    approval_id: str
    token: str
    command: str
    cwd: str
    runtime: str
    command_hash: str
    risk: dict[str, Any]
    created_at: float
    expires_at: float

    def public(self) -> dict[str, Any]:
        return {
            "approval_id": self.approval_id,
            "token": self.token,
            "command": self.command,
            "command_hash": self.command_hash,
            "cwd": self.cwd,
            "runtime": self.runtime,
            "risk": self.risk,
            "expires_at": self.expires_at,
        }


class ApprovalError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class ApprovalStore:
    def __init__(self, ttl: int = APPROVAL_TTL_SECONDS, clock=time.time) -> None:
        self._ttl = ttl
        self._clock = clock
        self._items: dict[str, PreparedCommand] = {}

    def _purge(self) -> None:
        now = self._clock()
        for approval_id in [key for key, item in self._items.items() if item.expires_at <= now]:
            self._items.pop(approval_id, None)

    def prepare(
        self, command: str, cwd: str, runtime: str, risk: dict[str, Any]
    ) -> PreparedCommand:
        self._purge()
        now = self._clock()
        item = PreparedCommand(
            approval_id=str(uuid.uuid4()),
            token=secrets.token_urlsafe(32),
            command=command,
            cwd=cwd,
            runtime=runtime,
            command_hash=binding_hash(command, cwd, runtime),
            risk=risk,
            created_at=now,
            expires_at=now + self._ttl,
        )
        self._items[item.approval_id] = item
        return item

    def redeem(self, approval_id: str, token: str, command_hash: str) -> PreparedCommand:
        """Consume an approval. Any mismatch invalidates it permanently."""
        self._purge()
        item = self._items.pop(approval_id, None)
        if item is None:
            raise ApprovalError("APPROVAL_NOT_FOUND")
        if not isinstance(token, str) or not hmac.compare_digest(item.token, token):
            raise ApprovalError("APPROVAL_TOKEN_INVALID")
        if not isinstance(command_hash, str) or not hmac.compare_digest(
            item.command_hash, command_hash
        ):
            raise ApprovalError("APPROVAL_BINDING_MISMATCH")
        if item.expires_at <= self._clock():
            raise ApprovalError("APPROVAL_EXPIRED")
        return item

    def clear(self) -> int:
        count = len(self._items)
        self._items.clear()
        return count

    def __len__(self) -> int:
        self._purge()
        return len(self._items)
