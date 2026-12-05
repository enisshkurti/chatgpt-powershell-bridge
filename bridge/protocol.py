"""Native Messaging framing and protocol envelope validation.

Chrome speaks a simple framing: a 4-byte little-endian length followed by that
many bytes of UTF-8 JSON. Everything the host writes to stdout must be one of
those frames; diagnostics go to stderr or the log file, never stdout.
"""

from __future__ import annotations

import json
import re
import struct
from typing import Any, BinaryIO

PROTOCOL = "CPB/1.0"
MAX_INBOUND_BYTES = 4 * 1024 * 1024
# Chrome rejects messages larger than 1 MB when they arrive at the extension.
MAX_OUTBOUND_BYTES = 900 * 1024

REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

ACTIONS = frozenset(
    {
        "PING",
        "HELLO",
        "GET_STATE",
        "PREPARE",
        "EXECUTE",
        "CANCEL",
        "STOP_ALL",
        "CLEAR_HISTORY",
        "SET_CONFIG",
    }
)


class ProtocolError(Exception):
    """A message that must be rejected without touching the shell."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(code + (f": {detail}" if detail else ""))
        self.code = code
        self.detail = detail


def read_exact(stream: BinaryIO, size: int) -> bytes:
    chunks = bytearray()
    while len(chunks) < size:
        chunk = stream.read(size - len(chunks))
        if not chunk:
            raise EOFError("stream closed")
        chunks.extend(chunk)
    return bytes(chunks)


def read_message(stream: BinaryIO) -> dict[str, Any]:
    header = read_exact(stream, 4)
    (length,) = struct.unpack("<I", header)
    if length < 2 or length > MAX_INBOUND_BYTES:
        raise ProtocolError("INVALID_LENGTH", str(length))
    raw = read_exact(stream, length)
    try:
        message = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise ProtocolError("INVALID_JSON", str(exc)) from exc
    if not isinstance(message, dict):
        raise ProtocolError("INVALID_MESSAGE")
    return message


def encode_message(message: dict[str, Any]) -> bytes:
    data = json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(data) > MAX_OUTBOUND_BYTES:
        raise ProtocolError("OUTBOUND_TOO_LARGE")
    return struct.pack("<I", len(data)) + data


def write_message(stream: BinaryIO, message: dict[str, Any]) -> None:
    stream.write(encode_message(message))
    stream.flush()


def validate_envelope(message: Any) -> tuple[str, str, dict[str, Any]]:
    """Return ``(action, request_id, payload)`` or raise ProtocolError."""
    if not isinstance(message, dict):
        raise ProtocolError("INVALID_MESSAGE")
    if message.get("protocol") != PROTOCOL:
        raise ProtocolError("INVALID_PROTOCOL")

    extra = set(message) - {"protocol", "action", "request_id", "payload"}
    if extra:
        raise ProtocolError("UNEXPECTED_FIELDS")

    action = message.get("action")
    if not isinstance(action, str) or action not in ACTIONS:
        raise ProtocolError("UNKNOWN_ACTION")

    request_id = message.get("request_id")
    if not isinstance(request_id, str) or not REQUEST_ID_RE.match(request_id):
        raise ProtocolError("INVALID_REQUEST_ID")

    payload = message.get("payload", {})
    if not isinstance(payload, dict):
        raise ProtocolError("INVALID_PAYLOAD")

    return action, request_id, payload


def ok(request_id: str, **payload: Any) -> dict[str, Any]:
    return {
        "protocol": PROTOCOL,
        "type": "response",
        "request_id": request_id,
        "ok": True,
        "payload": payload,
    }


def error(request_id: str, code: str, detail: str = "") -> dict[str, Any]:
    body: dict[str, Any] = {"code": code}
    if detail:
        body["detail"] = detail[:300]
    return {
        "protocol": PROTOCOL,
        "type": "response",
        "request_id": request_id,
        "ok": False,
        "error": body,
    }


def event(name: str, request_id: str, **payload: Any) -> dict[str, Any]:
    return {
        "protocol": PROTOCOL,
        "type": "event",
        "event": name,
        "request_id": request_id,
        "payload": payload,
    }
