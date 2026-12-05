"""Origin and message policy for the native host.

Chrome launches a Native Messaging host with the calling extension origin as
``argv[1]``. The host accepts only ``chrome-extension://<id>/`` origins whose id
is in the configured allow-list, which keeps ordinary web pages (and other
extensions) from talking to the bridge even if they can start a process.
"""

from __future__ import annotations

import re

ORIGIN_RE = re.compile(r"^chrome-extension://([a-p]{32})/$")


class OriginError(Exception):
    pass


def parse_origin(origin: str) -> str:
    """Return the extension id for a Native Messaging origin argument."""
    if not isinstance(origin, str):
        raise OriginError("INVALID_ORIGIN")
    match = ORIGIN_RE.match(origin.strip())
    if not match:
        raise OriginError("INVALID_ORIGIN")
    return match.group(1)


def validate_origin(origin: str, allowed_ids: list[str]) -> str:
    extension_id = parse_origin(origin)
    if extension_id not in (allowed_ids or []):
        raise OriginError("ORIGIN_NOT_ALLOWED")
    return extension_id


def extension_id_from_origin(origin: str) -> str:
    try:
        return parse_origin(origin)
    except OriginError:
        return ""
