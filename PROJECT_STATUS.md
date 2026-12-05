# Project status

**Version:** 1.0.1 (stable)
**Last updated:** 2026-12-05
**State:** **DEVELOPMENT COMPLETED — MAINTENANCE MODE.**
The owner accepted `v1.0.1` within its documented and tested compatibility scope. The
browser gate was met by an automated live run against a signed-in ChatGPT session
(13/13 checks); see `docs/BROWSER_ACCEPTANCE.md`.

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
- The published archive was also downloaded, checksum-verified, installed into a
  disposable directory and diagnosed 8/8 (`host 1.0.1`) before the default installation
  was confirmed.
- Audit findings and fixes: `docs/AUDIT_1.0.1.md`
- Browser acceptance evidence: `docs/BROWSER_ACCEPTANCE.md`, `docs/evidence/`

This is the single authoritative status document. It separates what was **verified by
execution**, what is **reported by documentation**, what is **untested**, and what
**failed**.

## Maintenance mode

No further development is planned. The project is closed for feature work; only these
kinds of change are in scope from now on:

1. A ChatGPT markup change that breaks code-block detection or composer insertion, fixed
   in `extension/content.js` and re-validated with
   `node tests/browser/live-e2e.cjs --attach --signed-in --port <port>` against a
   signed-in, **dedicated** browser profile.
2. A security defect (scope escape, approval bypass, replay, leak of a captured value).
3. A dependency or toolchain advisory that has a fix compatible with the released
   versions.

Anything else — new features, new runtimes, new browsers, architecture changes — is out
of scope for the 1.0.x line.

Closure state at handoff:

- Working tree clean and identical to `origin/main` (`a435f51`); tag `v1.0.1` pushed.
- `v1.0.1` remains the latest stable release (`draft=false`, `prerelease=false`).
- The dedicated live-validation Brave profile
  (`%LOCALAPPDATA%\ChatGptPowerShellBridge\brave-profile`, which held the temporary
  ChatGPT sign-in used for acceptance) was deleted after confirming it was distinct from
  the owner's Default Brave profile and no process used it.
- No bridge debugging port is listening; all temporary CDP browsers were closed.
  (Ports 9180, 9336 and 9347 on this machine belong to Logitech G HUB and Docker
  Desktop, not to this project.)
- The working per-user installation is preserved: `host 1.0.1`, native-messaging
  registry entry, extension directory identical to the repository, and
  `Brave with Bridge.cmd` without a debugging port.
- Historical evidence under `docs/evidence/` is retained unchanged. Build scratch
  directories (`.buildtmp/`) and local tool caches were removed; they are reproducible
  from the build scripts.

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
| Installer: fresh install without Python, upgrade from 1.0.0, purge | `scripts/verify_installer.sh`, exit 0 |
| Standalone host without Python | `--version`, framed round trip, no-Python install |
| Version consistency across components | `scripts/build_release.py` checks |
| Release archive contents and checksums | build output, `SHA256SUMS.txt` |

## Reported functionality (not directly observed in this release)

| Item | Why |
| --- | --- |
| Chrome and Edge *usability* by a person | Edge was verified automatically; Chrome could not be loaded under automation. |
| `-Purge` on a real user installation | Only disposable directories were purged. |
| Visual appearance of the live page during acceptance | The live run drove the page over the DevTools protocol; the rendered layout was not reviewed by eye. |

## Untested functionality (remaining compatibility limitations)

- Windows 10 (all testing on Windows 11 26100).
- Windows Server, macOS and Linux (the host execution path is Windows-specific; not
  supported).
- Google Chrome end-to-end (blocked by the browser's extension loading policy under
  automation); manual procedure only.
- Other Chromium browsers (registration key is not written by the installer).
- Non-English Windows locales.
- PowerShell 6 (detection accepts `pwsh` generically; untested) and Python 3.9–3.11
  (declared, not individually exercised).
- Long-running commands beyond the configured maximum timeout.
- Very large outputs beyond the 256 KiB default capture cap.
- ChatGPT itself: its DOM is not a public API, so **no compatibility certification** is
  offered. Detection and insertion are the fragile parts; execution is not.

## Failed / blocked functionality

| Item | Reason | State |
| --- | --- | --- |
| Chrome automated acceptance | Chrome 158 disables `--load-extension`; `chrome-extension://` pages return `ERR_BLOCKED_BY_CLIENT` under automation | Blocked by the browser, documented; manual procedure provided |

No functional defect is known to be open. The 1.0.0 defects listed in
`docs/AUDIT_1.0.1.md` are fixed and covered by tests.

## Remaining security limitations

These are accepted, documented limits of the 1.0.x design — not open bugs.

- The risk classifier is **advisory**; approval is the control.
- Redaction is pattern-based and cannot find every secret.
- Approved directories constrain the starting directory, not filesystem access.
- Job objects contain the process tree but are not a sandbox: a process created with
  `CREATE_BREAKAWAY_FROM_JOB` can leave, and the command still runs with the user's
  rights.
- Commands run with the user's full privileges; there is no separate low-privilege
  account or app-container.
- Binaries are unsigned; integrity rests on `SHA256SUMS.txt` from the GitHub release and
  on the user verifying it. No code-signing certificate exists for this project.
- Anything the approved command prints is treated as untrusted data, but it is still
  inserted into a chat the model reads (prompt-injection surface for the model, not for
  the bridge).
- Real execution is off by default (`simulation_mode: true`,
  `allow_real_execution: false`); enabling it is a deliberate per-user decision.
- The native host trusts the registered extension id list in `config.json`; a local
  process able to rewrite that file already has the user's rights.
- No auto-update channel: a user keeps whichever `v1.0.1` assets they installed.

## Owner acceptance

The owner accepted `v1.0.1` within the scope above. The steps that produced the evidence
are kept in `docs/BROWSER_ACCEPTANCE.md` ("Manual replay checklist") for re-validation
after a ChatGPT UI change; they are no longer a release gate.

## Release gates

| Gate | State |
| --- | --- |
| A. Core functionality (automated) | PASS |
| B. Security implementation | PASS |
| C. Installation / upgrade / purge | PASS |
| D. Quality (lint, tests, version consistency) | PASS |
| E. Open source (LICENSE, docs, templates) | PASS |
| F. Publication safety (no secrets, no owner paths) | PASS |
| G. Browser communication on a **live signed-in** session | PASS (13/13 automated live run) |

All gates passed; `v1.0.1` is published as the stable, latest release.
