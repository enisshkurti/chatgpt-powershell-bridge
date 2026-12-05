"""Advisory command risk classification.

This is a heuristic. PowerShell is a general-purpose language and static
inspection cannot prove that a command is safe, which is why the classifier is
advisory only: the binding control is explicit, per-command user approval.
"""

from __future__ import annotations

import re

LEVELS = ("informational", "low", "moderate", "high", "critical")
_ORDER = {name: index for index, name in enumerate(LEVELS)}

# (level, category, explanation, pattern)
_RULES: list[tuple[str, str, str, re.Pattern[str]]] = [
    (
        "critical",
        "disk",
        "Formats or repartitions a disk",
        re.compile(r"\b(format-volume|clear-disk|initialize-disk|diskpart)\b", re.I),
    ),
    (
        "critical",
        "execution-policy",
        "Disables PowerShell security settings for the whole machine",
        re.compile(
            r"set-executionpolicy\s+.*\b(unrestricted|bypass)\b.*-(scope|force)",
            re.I | re.S,
        ),
    ),
    (
        "critical",
        "defense-evasion",
        "Deletes volume shadow copies or disables system recovery",
        re.compile(r"\b(vssadmin\s+delete\s+shadows|wbadmin\s+delete)\b", re.I),
    ),
    (
        "critical",
        "credentials",
        "Reads credential stores or secret material",
        re.compile(
            r"(mimikatz|sekurlsa|lsass|\\sam\b|dpapi::|vaultcmd|credentialmanager)",
            re.I,
        ),
    ),
    (
        "critical",
        "remote-code",
        "Downloads and runs remote code in memory",
        re.compile(
            r"(iex|invoke-expression)\s*[\(\s].*(downloadstring|invoke-webrequest|iwr|irm|net\.webclient)",
            re.I | re.S,
        ),
    ),
    (
        "critical",
        "destructive-delete",
        "Recursively deletes a broad path",
        re.compile(
            r"remove-item\b[^\n]*(?:-recurse|/s\b)[^\n]*"
            r"(?:-force|/q\b)[^\n]*(?:[A-Za-z]:\\?(?:\s|$|\"|')|system32|windows\\)",
            re.I,
        ),
    ),
    (
        "high",
        "deletion",
        "Deletes files or directories",
        re.compile(r"\b(remove-item|del|erase|rd|rmdir|rm)\b", re.I),
    ),
    (
        "high",
        "recursive",
        "Operates recursively on a directory tree",
        re.compile(r"(-recurse\b|/s\b|-force\b|/f\b)", re.I),
    ),
    (
        "high",
        "registry",
        "Modifies or removes registry keys",
        re.compile(
            r"\b(set-itemproperty|new-itemproperty|remove-itemproperty|reg\s+(add|delete)|"
            r"remove-item\b[^\n]*registry::)\b",
            re.I,
        ),
    ),
    (
        "high",
        "system-config",
        "Changes system configuration or services",
        re.compile(
            r"\b(set-service|new-service|sc\.exe\s+(config|delete|stop|start)|bcdedit|"
            r"netsh\s+(int|advfirewall)|set-netfirewallprofile)\b",
            re.I,
        ),
    ),
    (
        "high",
        "process",
        "Terminates processes",
        re.compile(r"\b(stop-process|taskkill|kill\s+-9)\b", re.I),
    ),
    (
        "high",
        "privilege",
        "Requests administrative privileges or changes the current user",
        re.compile(
            r"\b(start-process\b[^\n]*-verb\s+runas|net\s+localgroup\s+administrators|"
            r"runas\.exe|enablelua|whoami\s+/priv)\b",
            re.I,
        ),
    ),
    (
        "high",
        "remote-shell",
        "Starts a remote or hidden shell session",
        re.compile(
            r"\b(new-pssession|enter-pssession|invoke-command\b[^\n]*-computername|"
            r"winrs|ssh\s+\S+@)\b",
            re.I,
        ),
    ),
    (
        "moderate",
        "software",
        "Installs or uninstalls software",
        re.compile(
            r"\b(install-module|install-package|winget\s+(install|uninstall)|choco\s+install|"
            r"msiexec|setup\.exe)\b",
            re.I,
        ),
    ),
    (
        "moderate",
        "network",
        "Performs network requests or transfers",
        re.compile(
            r"\b(invoke-webrequest|invoke-restmethod|curl|wget|start-bitstransfer|"
            r"test-netconnection|net\s+use|ftp)\b",
            re.I,
        ),
    ),
    (
        "moderate",
        "filesystem-write",
        "Writes, moves or renames files",
        re.compile(
            r"\b(set-content|add-content|out-file|move-item|rename-item|copy-item|"
            r"new-item|mkdir|md\b)\b",
            re.I,
        ),
    ),
    (
        "moderate",
        "elevation-check",
        "Queries privileged system information",
        re.compile(r"\b(get-acl|takeown|icacls|net\s+share|get-wmiobject)\b", re.I),
    ),
    (
        "low",
        "read-only",
        "Reads information (read-only)",
        re.compile(
            r"\b(get-|test-path|select-|measure-|resolve-path|where-|measure-object)",
            re.I,
        ),
    ),
    (
        "low",
        "environment",
        "Reads environment or system information",
        re.compile(r"\$env:|[A-Za-z]:\\Windows\\System32", re.I),
    ),
]

_SENSITIVE_EXTRA = re.compile(
    r"(export-clixml|convertto-securestring|get-credential|set-mppreference)", re.I
)


def classify(command: str) -> dict[str, object]:
    """Return ``{level, categories, reasons, requires_confirmation}``."""
    text = command if isinstance(command, str) else ""
    categories: list[str] = []
    reasons: list[str] = []
    level = "informational"

    for rule_level, category, explanation, pattern in _RULES:
        if pattern.search(text):
            if category not in categories:
                categories.append(category)
            reasons.append(explanation)
            if _ORDER[rule_level] > _ORDER[level]:
                level = rule_level

    if _SENSITIVE_EXTRA.search(text):
        reasons.append("Touches credential or clipboard security settings")
        if _ORDER["high"] > _ORDER[level]:
            level = "high"
        if "credentials" not in categories:
            categories.append("credentials")

    if not categories and text.strip():
        level = "low"
        reasons.append("No recognised risky pattern; the command is still untrusted")

    return {
        "level": level,
        "categories": categories,
        "reasons": reasons[:6],
        "requires_confirmation": True,
        "advisory_only": True,
    }


def is_high_risk(classification: dict[str, object]) -> bool:
    level = classification.get("level", "informational")
    return isinstance(level, str) and _ORDER.get(level, 0) >= _ORDER["high"]
