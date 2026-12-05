# Release checklist — v1.0.0

Status legend: PASS, FAIL, BLOCKED, NOT TESTED, MANUAL VERIFICATION REQUIRED.

## A. Functional (automated)

| Item | Status | Evidence |
| --- | --- | --- |
| Code-block detection heuristics | PASS | `tests/protocol.test.js` (8 tests) |
| Command normalisation and preview data | PASS | prepare tests |
| Local approval handshake | PASS | host + integration tests |
| Real PowerShell execution | PASS | 11 integration tests |
| Output capture (stdout/stderr/exit/timing) | PASS | integration tests |
| Result return to extension | PASS | `EXEC_FINISHED` event tests |
| Result insertion into ChatGPT | NOT TESTED | requires live browser |
| Complete loop in a browser | MANUAL VERIFICATION REQUIRED | section B |

## B. Browser acceptance (manual, per browser)

For Chrome, Edge and Brave:

- [ ] Load unpacked extension; status shows Connected.
- [ ] PowerShell runtime detected.
- [ ] Code block shows *Run with Bridge*.
- [ ] Queue appears in the popup with risk level.
- [ ] Simulated run reports "Simulated (not executed)".
- [ ] Enable real execution; `Get-Date` returns real output.
- [ ] Insert places the result in the same conversation.
- [ ] A second conversation does not receive the first result.
- [ ] Emergency stop cancels a running `Start-Sleep`.
- [ ] Reloading the page preserves no stale approval.

Status: **MANUAL VERIFICATION REQUIRED** (none of the three was automated in this release).

## C. Security

| Item | Status | Evidence |
| --- | --- | --- |
| Simulation default | PASS | config defaults + tests |
| No execution without approval | PASS | tests |
| Approval invalidated by edits | PASS | tests |
| Origin validation | PASS | tests + process exit test |
| Replay protection | PASS | tests |
| Timeout and cancellation | PASS | integration tests |
| Sensitive output not auto-submitted | PASS | redaction + popup guard |
| Emergency stop | PASS (host) / MANUAL (UI) | tests |
| Known vulnerabilities in dependencies | PASS | no runtime dependencies |
| Limitations documented | PASS | SECURITY.md, THREAT_MODEL.md |

## D. Installation

| Item | Status |
| --- | --- |
| Clean install | PASS |
| Diagnostics 8/8 | PASS |
| Repair | PASS |
| Uninstall | PASS |
| Reinstall | PASS |
| Python launcher path | PASS |
| Standalone exe path | PASS |
| Windows 10 | NOT TESTED |

## E. Open source

| Item | Status |
| --- | --- |
| MIT license | PASS |
| Third-party licensing reviewed | PASS (stdlib + dev tools only) |
| README and docs complete | PASS |
| Contribution guidelines | PASS |
| No proprietary material | PASS |

## F. Publication safety

| Item | Status |
| --- | --- |
| Secret scan of tracked files | PASS |
| Git history reviewed | PASS (new repository, no prior history) |
| No private paths or owner-specific identifiers | PASS |
| Repository owner verified | PASS |
| Release artifacts inspected | PASS |

## G. Release

| Item | Status |
| --- | --- |
| Version consistency | PASS |
| Archives + SHA-256 built | PASS |
| CI configured | PASS |
| CI executed on GitHub | PASS (Python, Node, secret scan, packaging all green on `main`) |
| Release notes | PASS |
| Release decision documented | PASS |

**Decision:** stable v1.0.0 published with the browser matrix explicitly documented as manual verification required, because no automated browser run was possible. This is disclosed in README, COMPATIBILITY and TEST_REPORT rather than presented as tested.
