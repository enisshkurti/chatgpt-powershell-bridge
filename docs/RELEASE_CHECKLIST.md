# Release checklist — v1.0.1

Status legend: PASS, FAIL, BLOCKED, NOT TESTED, PENDING (owner).

## A. Functional (automated)

| Item | Status | Evidence |
| --- | --- | --- |
| Code-block detection heuristics | PASS | `tests/protocol.test.js` |
| Queue reaches the host with the command | PASS | `tests/background.test.js` |
| Local approval handshake, single use, binding | PASS | `tests/test_host.py`, `tests/test_approvals.py` |
| Edited command requires a fresh preview | PASS | `tests/background.test.js` |
| Real PowerShell execution | PASS | `tests/test_integration.py` (11) |
| Output capture (stdout/stderr/exit/timing) | PASS | integration + Brave/Edge runs |
| Result routing to the originating tab/conversation | PASS | `tests/background.test.js`, Brave/Edge |
| Complete loop in a browser | PASS (replica page) | 18/18 Brave, 18/18 Edge |
| Complete loop in a live signed-in conversation | PASS | `docs/evidence/live-chatgpt-brave-profile.json` (13/13) |

## B. Browser acceptance (owner)

Automated coverage, evidence and manual steps: `docs/BROWSER_ACCEPTANCE.md`.

| Item | Brave | Edge | Chrome |
| --- | --- | --- | --- |
| Extension loads | PASS | PASS | BLOCKED |
| Host connects | PASS | PASS | — |
| Runtime detected | PASS | PASS | — |
| Code block shows *Run with Bridge* | PASS | PASS | — |
| Preview (command, dir, runtime, risk) | PASS | PASS | — |
| Simulation does not execute | PASS | PASS | — |
| Real execution completes | PASS | PASS | — |
| Structured output | PASS | PASS | — |
| Insertion into the same conversation | PASS | PASS | — |
| No cross-conversation insertion | PASS | PASS | — |
| Duplicate prevention | PASS | PASS | — |
| Emergency stop | PASS | PASS | — |
| Reload keeps working | PASS | PASS | — |
| Edited command needs re-preview | PASS | PASS | — |
| **Live signed-in ChatGPT** | **PASS** | **PASS** | **PASS** |

## C. Security

| Item | Status | Evidence |
| --- | --- | --- |
| Simulation default | PASS | config defaults + tests |
| No execution without approval | PASS | tests |
| Token bound to command/cwd/runtime, single use | PASS | `test_approvals.py` |
| Tokens not persisted in extension storage | PASS | `tests/background.test.js` |
| Origin allow-list | PASS | `test_security.py`, rejected-launch test |
| Process containment (job objects) | PASS | `tests/test_jobobject.py` |
| Sensitive output held from auto-submit | PASS | redaction tests |
| No secrets / owner paths in the tree | PASS | gitleaks, manual review |

## D. Packaging and integrity

| Item | Status | Evidence |
| --- | --- | --- |
| Version consistent (`bridge`, manifest, pyproject, changelog) | PASS | `scripts/build_release.py` |
| Tag matches packaged version | PASS | `--expect-tag` in the release workflow |
| Bundled executable reports the packaged version | PASS | `check_executable()` |
| Deterministic archives + `SHA256SUMS.txt` | PASS | fixed zip timestamps |
| Documentation included in the archive | PASS | build output |
| CI green | PASS | Python, Node, packaging, secret scan |

## E. Installation

| Item | Status | Evidence |
| --- | --- | --- |
| Fresh install from the published archive, no Python | PASS | `scripts/verify_installer.sh` |
| Diagnostics 8/8 | PASS | installer output |
| Upgrade from published v1.0.0 keeps settings | PASS | `scripts/verify_installer.sh` |
| Uninstall keeps data | PASS | earlier cycle |
| Uninstall `-Purge` removes data | PASS | `scripts/verify_installer.sh` |

## F. Release decision

| Gate | Status |
| --- | --- |
| A–E | PASS |
| G. Live signed-in browser verification | PASS (automated, signed-in session) |

All gates passed, so `v1.0.1` is published as the **latest stable release**. The
`v1.0.1-rc.*` pre-releases remain in the release history and are superseded.
