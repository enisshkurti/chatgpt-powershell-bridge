"""Best-effort secret redaction for captured output and logs.

Automated redaction cannot find every possible secret. It reduces accidental
exposure of common credential shapes and flags output that should never be
submitted automatically.
"""

from __future__ import annotations

import re

_PATTERNS: list[tuple[str, re.Pattern[str], str]] = [
    (
        "private-key",
        re.compile(
            r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----",
            re.S,
        ),
        "[REDACTED PRIVATE KEY]",
    ),
    (
        "aws-access-key",
        re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
        "[REDACTED AWS KEY]",
    ),
    (
        "github-token",
        re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
        "[REDACTED TOKEN]",
    ),
    (
        "slack-token",
        re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}\b"),
        "[REDACTED TOKEN]",
    ),
    (
        "jwt",
        re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
        "[REDACTED JWT]",
    ),
    (
        "bearer",
        re.compile(r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/=-]{20,}"),
        r"\1[REDACTED]",
    ),
    (
        "connection-string",
        re.compile(
            r"(?i)\b(password|pwd)\s*=\s*(?!\[REDACTED)[^;\"'\s]{3,}",
        ),
        r"\1=[REDACTED]",
    ),
    (
        "assignment-secret",
        re.compile(
            r"(?i)\b(api[_-]?key|secret|token|client[_-]?secret|access[_-]?key)\b"
            r"(\s*[:=]\s*)([\"']?)([A-Za-z0-9_\-./+=]{12,})\3"
        ),
        r"\1\2\3[REDACTED]\3",
    ),
    (
        "powershell-credential",
        re.compile(
            r"(?i)(convertto-securestring\s+)([\"'])(.+?)\2",
        ),
        r"\1\2[REDACTED]\2",
    ),
]

_SENSITIVE_HINTS = re.compile(
    r"(?i)(password|passwd|secret|api[_-]?key|access[_-]?token|private key|"
    r"authorization:|set-cookie:|session[_-]?token)"
)

MAX_REDACT_CHARS = 2 * 1024 * 1024


def redact(text: str) -> tuple[str, dict[str, object]]:
    """Return ``(redacted_text, report)``."""
    if not isinstance(text, str):
        return "", {"count": 0, "categories": [], "sensitive": False}

    truncated = text[:MAX_REDACT_CHARS]
    report: dict[str, object] = {"count": 0, "categories": [], "sensitive": False}
    categories: list[str] = []
    total = 0

    for name, pattern, replacement in _PATTERNS:
        truncated, hits = pattern.subn(replacement, truncated)
        if hits:
            total += hits
            if name not in categories:
                categories.append(name)

    report["count"] = total
    report["categories"] = categories
    report["sensitive"] = bool(total) or bool(_SENSITIVE_HINTS.search(text))
    return truncated, report


def is_sensitive(text: str) -> bool:
    if not isinstance(text, str) or not text:
        return False
    _, report = redact(text)
    return bool(report["sensitive"])
