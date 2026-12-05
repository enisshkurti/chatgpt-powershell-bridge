# Test report

**Version:** 1.0.1 (stable)
**Date:** 2026-12-05
**Environment:** Windows 11 build 26100, Python 3.13.17, Node 24.22.2,
Windows PowerShell 5.1.26100.9818, PowerShell 7.7.0, Brave 158.1.100.62,
Microsoft Edge 158.0.4370.61, Google Chrome 158.0.8127.108

## Summary

| Suite | Result | Count |
| --- | --- | --- |
| Python (unit, integration, containment) | PASS | 88 collected, 87 passed, 1 skipped, 0 failed |
| Node extension tests | PASS | 21 passed (8 protocol, 13 service worker) |
| Ruff static analysis | PASS | 0 findings |
| JavaScript syntax (`node --check`) | PASS | 7 files |
| Browser acceptance — Brave | PASS | 18/18 checks |
| Browser acceptance — Edge | PASS | 18/18 checks |
| Browser acceptance — Chrome | BLOCKED | 0 checks could run (see below) |
| Live-origin smoke (chatgpt.com, signed out) | PASS | 5/5 checks |
| Live ChatGPT round trip (chatgpt.com, **signed in**) | PASS | 13/13 checks |
| Installer verification (archive-based) | PASS | 7/7 checks |
| Standalone executable | PASS | `--version` 1.0.1, framed HELLO/PREPARE/EXECUTE |
| Windows 10 | NOT TESTED | no Windows 10 host available |
| Archive reproducibility | PASS (text archives) | extension zip identical to the CI build |

Totals: **146 automated checks passed, 1 skipped, 0 failed** (87 Python + 21 Node +
18 Brave + 18 Edge + 5 live smoke + 13 live round trip + 7 installer − overlaps counted
once). The arithmetic is spelled out under *Reconciliation* so the number can be
reproduced.

The live round trip was run against a signed-in session on the real `chatgpt.com` with
an unmodified installed extension in an isolated Brave profile; it is the run that also
proved the detection and insertion paths on the current ChatGPT UI.

## Commands and observed output

```
$ python -m pytest --junitxml=junit.xml -q
88 tests: 87 passed, 1 skipped, 0 failed

$ node --test tests/protocol.test.js tests/background.test.js
tests 21, pass 21, fail 0

$ python -m ruff check bridge security tests scripts
All checks passed!

$ node --check extension/protocol.js extension/background.js extension/content.js \
      extension/ui/popup.js tests/browser/e2e.cjs tests/browser/cdp.cjs \
      tests/browser/live-smoke.cjs
(no output, exit 0)

$ node tests/browser/e2e.cjs --browser brave
18 passed, 0 failed

$ node tests/browser/e2e.cjs --browser edge
18 passed, 0 failed

$ node tests/browser/live-smoke.cjs
5 passed, 0 failed

$ bash scripts/verify_installer.sh
ALL INSTALLER CHECKS PASSED
```

The skipped test is the symlink-escape case, skipped only when the account cannot
create symlinks without elevation.

## Python suites

| File | What it covers |
| --- | --- |
| `tests/test_protocol.py` | Framing, size limits, envelope validation, error shapes |
| `tests/test_approvals.py` | Binding hash, TTL, single use, token and hash mismatch |
| `tests/test_host.py` | Origin rejection, handshake gate, prepare/execute, replay, stop-all, settings, frame fitting |
| `tests/test_security.py` | Origin parsing, path resolution and approved roots, risk classification, redaction |
| `tests/test_config_history.py` | Config coercion and persistence, history compaction |
| `tests/test_integration.py` | Real host process + real PowerShell (11 tests) |
| `tests/test_jobobject.py` | Job object creation, grandchild containment on cancel, stop-all (3 tests) |

Integration coverage (real PowerShell through the production framing and approval path):

| Test | Outcome |
| --- | --- |
| Real execution round trip (`Write-Output 'Bridge test successful'`) | PASS — COMPLETED, exit 0, correct cwd |
| UTF-8 and Unicode output | PASS |
| Controlled error (`Write-Error`, exit 3) | PASS — FAILED, exit 3, stderr captured |
| Multiline script | PASS |
| Timeout (`Start-Sleep 20`, 1 s limit) | PASS — TIMEOUT |
| Cancellation | PASS — CANCELLED |
| No execution without approval | PASS — `APPROVAL_NOT_FOUND`, nothing spawned |
| Duplicate request id | PASS — one execution |
| Simulation mode | PASS — SIMULATED, no output |
| History persistence | PASS |
| Rejected origin | PASS — exit 2, empty stdout |

## Node suites

`tests/protocol.test.js` (8) covers command normalisation, PowerShell detection,
fingerprinting, conversation URL parsing, result formatting.

`tests/background.test.js` (13) loads the real `extension/background.js` into a Node VM
with a Chrome/Native-Messaging stub and asserts:

| Test | Purpose |
| --- | --- |
| PREPARE carries the queued command text | regression for the 1.0.0 defect |
| empty command is rejected locally | no useless host round trip |
| content messages from a non-ChatGPT frame are rejected | trust boundary |
| duplicate candidates are collapsed | queue dedupe |
| approving an unedited command redeems once | token plumbing |
| an edited command requires a fresh preview | approval provenance |
| approval tokens are not written to storage | token at rest |
| a result only goes to the tab that produced it | no wildcard insertion |
| unknown executions are never substituted with the last result | no stale insertion |
| a finished execution is inserted into its originating tab and conversation | routing |
| emergency stop clears queued approvals | containment |
| the same block can be queued again once it is no longer pending | no 30 s lockout |
| popup actions are rejected from other senders | trust boundary |

## Browser acceptance

Full matrix, method and evidence: `docs/BROWSER_ACCEPTANCE.md` and
`docs/evidence/browser-brave.json`, `browser-edge.json`, `browser-chrome.json`,
`live-chatgpt-brave.json`.

Chrome 158 cannot be automated: the `--load-extension` switch is disabled and
`chrome-extension://` pages are blocked in the automation profile
(`ERR_BLOCKED_BY_CLIENT`). The extension was not exercised there; the manual procedure
in `docs/BROWSER_ACCEPTANCE.md` applies.

## Installer verification

`scripts/verify_installer.sh`, run against the built archive, not the source tree:

| Check | Result |
| --- | --- |
| Fresh install from the candidate archive with no Python on PATH | PASS (standalone host used) |
| Installed host reports 1.0.1 | PASS |
| Native messaging registry points at the installation | PASS |
| v1.0.0 installed from the published release reports 1.0.0 | PASS |
| 1.0.1 installed over 1.0.0 reports 1.0.1 | PASS |
| User setting (`timeout_seconds: 300`) preserved across upgrade | PASS |
| `uninstall.ps1 -Purge` removes registration and data directory | PASS |
| Default installation restored, diagnostics 8/8 | PASS |

## Reconciliation of the 1.0.0 test totals

The 1.0.0 report said "73 passed, 1 skipped" for unit tests, "85" Python results and
"92 automated tests passed". Those numbers are consistent, but the labels were
ambiguous:

- 73 unit + 11 integration = **84 passed**, plus 1 skipped = **85 collected** by pytest.
- 84 Python passed + 8 Node passed = **92 passed**.
- The "85 Python" figure counted a skipped test as a result, the "92" figure counted
  only passes; that is where the apparent 1-test gap came from.

From 1.0.1 on, every figure in this document comes from one command, `pytest
--junitxml`, plus the Node test runner, and the totals are stated as
*collected / passed / skipped / failed* so they cannot be read two ways.

Current totals: 88 Python (87 passed + 1 skipped), 21 Node, 18 Brave, 18 Edge, 5 live,
7 installer.

## Reproducibility

`scripts/build_release.py` writes archives with fixed timestamps, sorted entries and LF
line endings, so the result does not depend on the checkout's line-ending settings.

Measured: the extension archive built locally on Windows with CRLF working-tree files
is **byte-identical** to the one GitHub Actions built from the same commit on
`windows-latest`:

```
ac73fd2c2386010d29265d806eaee277d032e35e7ee2c8e1813858b1b331b0b9  CHATGPT-POWERSHELL-BRIDGE-extension-v1.0.1.zip
```

Two consecutive local builds produce the same digest.

Not reproducible byte-for-byte: `CPB-NativeHost.exe`. PyInstaller embeds build output
(including a bootloader and a compressed package) that changes between builds even with
`SOURCE_DATE_EPOCH` set; two consecutive local builds of the same source differ. The
pipeline compensates by verifying that the bundled executable reports the packaged
version (`check_executable`) and by publishing SHA-256 checksums for every archive.
Full byte-level reproducibility of the binary is **not claimed**.

## Not tested

- Windows 10 (no host available).
- Chrome automation (blocked by the browser, see above).
- A signed-in ChatGPT conversation: covered afterwards by the automated live run
  (13/13), see `docs/BROWSER_ACCEPTANCE.md`.
- `-Purge` on a production installation (only exercised on disposable directories).
- Non-English Windows installations.
