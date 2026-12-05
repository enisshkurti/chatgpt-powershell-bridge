# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | Yes |
| < 1.0 | No (unreleased prototype) |

## Reporting a vulnerability

Please **do not** open a public issue for a security problem.

Use GitHub's private vulnerability reporting on this repository (Security → Report a vulnerability). If that is unavailable, contact the maintainer through the GitHub profile linked on the repository. Include:

- affected version and browser,
- whether simulation mode was on,
- reproduction steps or a proof of concept,
- impact you believe it has.

You can expect an acknowledgement within a few days. Please allow time for a fix before public disclosure.

## Security model in one page

The bridge connects untrusted web content and untrusted model output to a local shell, so the design assumes the worst about everything except the user:

1. **Nothing is trusted.** Webpage content, assistant text, DOM events and terminal output are data. None of them can approve or start execution.
2. **The user is the only authority.** Approval happens in the extension popup, not in page UI, and is bound to the exact command, directory and runtime the user saw.
3. **Default deny.** Simulation mode is on; real execution needs two independent opt-ins; unknown protocol actions, origins and message shapes are rejected.
4. **Least privilege.** No elevation, no global execution-policy change, no background autonomous execution, no network listener.
5. **Bounded execution.** Every command has a timeout, can be cancelled, and is killed with its child tree.

## Guarantees

- A command cannot be executed without redeeming a fresh, single-use approval token matching its hash.
- Changing a command after preparation invalidates the approval (`APPROVAL_BINDING_MISMATCH`).
- Simulation mode never spawns a PowerShell process.
- The native host refuses origins other than the configured extension id.
- Malformed, oversized, replayed or unknown messages are rejected before touching the shell.
- Terminal output cannot trigger execution; it is only ever text.
- Emergency stop terminates running processes and clears pending approvals.

## Deliberate limitations

These are **not** bugs; they are documented residual risk:

- **The classifier is advisory.** PowerShell is Turing-complete. A command with no recognised risky pattern can still be destructive.
- **Redaction is best effort.** Unknown secret formats, encoded payloads and transformed values will not be detected.
- **Working-directory rules are not a sandbox.** A command can read or write anywhere the user can; approved directories only constrain the *starting* directory and prevent accidental scope creep.
- **No persistent session means no shared state.** That is a security trade-off (smaller blast radius), not a missing feature.
- **The extension has host permissions for `chatgpt.com`.** A compromised ChatGPT page can influence what commands are *proposed*, but cannot approve them.
- **The release binaries are unsigned.** Verify checksums and build from source if you need a stronger chain of trust.

## Threat model

Detailed assets, adversaries, controls and residual risk: [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## If you suspect exposure

1. Turn simulation mode back on (or uninstall the host).
2. Clear history in the popup.
3. Rotate any credential that may have appeared in captured output.
4. Review `%LOCALAPPDATA%\ChatGptPowerShellBridge\logs\host.log` and `history.jsonl`.
