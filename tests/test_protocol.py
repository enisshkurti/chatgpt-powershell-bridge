import io
import json
import struct

import pytest

from bridge import protocol


def frame(payload, length=None):
    data = json.dumps(payload).encode()
    return struct.pack("<I", len(data) if length is None else length) + data


def test_roundtrip():
    stream = io.BytesIO()
    protocol.write_message(stream, {"a": 1, "b": "héllo"})
    stream.seek(0)
    assert protocol.read_message(stream) == {"a": 1, "b": "héllo"}


def test_partial_reads():
    class SlowStream(io.BytesIO):
        def read(self, size=-1):
            return super().read(min(size, 2) if size and size > 2 else size)

    data = frame({"protocol": "CPB/1.0"})
    stream = SlowStream(data)
    assert protocol.read_message(stream)["protocol"] == "CPB/1.0"


def test_invalid_length():
    with pytest.raises(protocol.ProtocolError) as exc:
        protocol.read_message(io.BytesIO(struct.pack("<I", 0)))
    assert exc.value.code == "INVALID_LENGTH"


def test_too_large_declared_length():
    stream = io.BytesIO(struct.pack("<I", protocol.MAX_INBOUND_BYTES + 1))
    with pytest.raises(protocol.ProtocolError):
        protocol.read_message(stream)


def test_invalid_json():
    raw = b'{not json'
    stream = io.BytesIO(struct.pack("<I", len(raw)) + raw)
    with pytest.raises(protocol.ProtocolError) as exc:
        protocol.read_message(stream)
    assert exc.value.code == "INVALID_JSON"


def test_eof():
    with pytest.raises(EOFError):
        protocol.read_message(io.BytesIO(b""))


def envelope(**overrides):
    message = {
        "protocol": "CPB/1.0",
        "action": "PING",
        "request_id": "request-1234",
        "payload": {},
    }
    message.update(overrides)
    return message


def test_valid_envelope():
    action, request_id, payload = protocol.validate_envelope(envelope())
    assert (action, request_id, payload) == ("PING", "request-1234", {})


@pytest.mark.parametrize(
    "message,code",
    [
        (envelope(protocol="CPB/2.0"), "INVALID_PROTOCOL"),
        (envelope(action="RUN_ANYTHING"), "UNKNOWN_ACTION"),
        (envelope(request_id="short"), "INVALID_REQUEST_ID"),
        (envelope(request_id="bad id with spaces"), "INVALID_REQUEST_ID"),
        (envelope(payload=[]), "INVALID_PAYLOAD"),
        ({**envelope(), "extra": 1}, "UNEXPECTED_FIELDS"),
        ("string", "INVALID_MESSAGE"),
    ],
)
def test_invalid_envelopes(message, code):
    with pytest.raises(protocol.ProtocolError) as exc:
        protocol.validate_envelope(message)
    assert exc.value.code == code


def test_outbound_size_guard():
    with pytest.raises(protocol.ProtocolError):
        protocol.encode_message({"blob": "x" * (protocol.MAX_OUTBOUND_BYTES + 10)})
