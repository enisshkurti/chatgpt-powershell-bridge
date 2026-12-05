# Project status

**Version:** 1.0.1 (stable)
**Last updated:** 2026-12-05
**State:** Released. The browser gate was met by an automated live run against a
signed-in ChatGPT session (13/13 checks); see `docs/BROWSER_ACCEPTANCE.md`.

- Repository: https://github.com/enisshkurti/chatgpt-powershell-bridge
- Previous stable release: `v1.0.0` (tag `bdca9ab`, assets rebuilt later)
- Release candidates: `v1.0.1-rc.1` … `v1.0.1-rc.3` (pre-releases, superseded by the
  stable release)
- Release: `v1.0.1` (tag on `b7dd166`, published as **Latest** by the tag workflow)
- Published checksums (`SHA256SUMS.txt`, verified after download with `sha256sum -c`):
  - `CHATGPT-POWERSHELL-BRIDGE-v1.0.1-windows-x64.zip` — `8fc7844d9082c3f52ac335c99da630d1e8b4df38aba64b4808068fb887fdba3f`
  - `CHATGPT-POWERSHELL-BRIDGE-extension-v1.0.1.zip` — `328983c7220c0a0503c5a05946856b8ef9f918d2f0ed5d039edd234e6ac5765b`
  - `CHATGPT-POWERSHELL-BRIDGE-native-host-v1.0.1.zip` — `04110eb5f4cc1902dad3191990f4d156a1a653b1b34514eb9ce3ac9ddb5e0191`
- The published archive was downloaded, checksum-verified, installed over the existing
  installation and reports `host 1.0.1`; its extension is byte-identical to the
  repository's (`content.js` hash `c5fcb430…`), and `Brave with Bridge.cmd` was written
  again without any debugging port.
- The published archive was downloaded, checksum-verified, installed into a disposable
  directory and diagnosed 8/8 (`host 1.0.1`) before the default installation was restored.
- Audit findings and fixes: `docs/AUDIT_1.0.1.md`
- Browser acceptance evidence: `docs/BROWSER_ACCEPTANCE.md`, `docs/evidence/`

This is the single authoritative status document. It separates what was **verified by
execution**, what is **reported by documentation**, what is **untested**, and what
**failed**.

## Verified functionality

Each item below was observed in a command whose output was inspected.

| Area | Evidence |
| --- | --- |
| Native messaging framing, envelope validation, size limits | `tests/test_protocol.py` |
| Origin allow-list, rejected launch exits 2 with empty stdout | `tests/test_security.py`, integration test |
| Single-use approval bound to command + cwd + runtime | `tests/test_approvals.py`, `test_host.py` |
| Replay protection by request id | `test_replayed_execute_runs_once` |
| Simulation never spawns a process | `test_simulation_never_spawns_process` |
| Real PowerShell execution, UTF-8, error exit codes, timeout, cancel | 11 integration tests |
| Job-object containment kills grandchildren | `tests/test_jobobject.py` |
| Emergency stop cancels a live execution | Python integration + Brave/Edge acceptance |
| Service-worker queue, dedupe, token handling, insertion routing | 13 Node tests |
| Browser end-to-end (Brave, Edge) incl. real execution and insertion | 18/18 checks each |
| Extension loads and connects on the real chatgpt.com origin | 5/5 live smoke checks |
| Detection of a real assistant code block on a signed-in chatgpt.com page | `docs/evidence/live-chatgpt-brave-profile.json`, 13/13 |
| Real PowerShell execution from a live ChatGPT command, result returned and inserted into the same live conversation | same evidence file (`BRIDGE_LIVE_OK`, `Completed`, inserted) |
| Installer: fresh install without Python, upgrade from 1.0.0, purge | `scripts/verify_installer.sh`, 7/7 |
| Standalone host without Python | `--version`, framed round trip, no-Python install |
| Version consistency across components | `scripts/build_release.py` checks |
| Release archive contents and checksums | build output, `SHA256SUMS.txt` |

## Reported functionality (not directly observed in this release)

| Item | Why |
| --- | --- |
| Chrome and Edge *usability* by a person | Edge was verified automatically; Chrome could not be loaded under automation. |
| `-Purge` on a real user installation | Only disposable directories were purged. |

## Untested functionality

- Windows 10 (all testing on Windows 11 26100).
- Google Chrome (blocked by the browser's extension loading policy under automation).
- Non-English Windows locales.
- Long-running commands beyond the configured maximum timeout.
- Very large outputs beyond the 256 KiB default capture cap.

## Failed / blocked functionality

| Item | Reason | State |
| --- | --- | --- |
| Chrome automated acceptance | Chrome 158 disables `--load-extension`; `chrome-extension://` pages return `ERR_BLOCKED_BY_CLIENT` under automation | Blocked by the browser, documented; manual procedure provided |

No functional defect is known to be open. The 1.0.0 defects listed in
`docs/AUDIT_1.0.1.md` are fixed and covered by tests.

## Remaining security limitations

- The risk classifier is **advisory**; approval is the control.
- Redaction is pattern-based and cannot find every secret.
- Approved directories constrain the starting directory, not filesystem access.
- Job objects contain the process tree but are not a sandbox: a process created with
  `CREATE_BREAKAWAY_FROM_JOB` can leave, and the command still runs with the user's
  rights.
- Binaries are unsigned; verify `SHA256SUMS.txt`.
- Anything the approved command prints is treated as untrusted data, but it is still
  inserted into a chat the model reads.

## Owner acceptance requirements

The release stays a candidate until this is done on a signed-in session in the owner's
primary browser (Brave):

1. A **Run with Bridge** button appears under a real assistant PowerShell block.
2. The preview matches the block (command, directory, runtime, risk).
3. Simulation reports "Simulated (not executed)".
4. With real execution enabled, the command completes and the output is captured.
5. The result is inserted into the same conversation, and a second conversation is not
   affected.
6. **Stop all** cancels a running command.

The exact steps are in `docs/BROWSER_ACCEPTANCE.md` ("Remaining owner step").

## Release gates

| Gate | State |
| --- | --- |
| A. Core functionality (automated) | PASS |
| B. Security implementation | PASS |
| C. Installation / upgrade / purge | PASS |
| D. Quality (lint, tests, version consistency) | PASS |
| E. Open source (LICENSE, docs, templates) | PASS |
| F. Publication safety (no secrets, no owner paths) | PASS |
| G. Browser communication on a **live signed-in** session | **PENDING — owner** |

Given gate G, `v1.0.1-rc.3` is published as a pre-release, not as stable.
