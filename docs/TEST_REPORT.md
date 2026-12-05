# Test report

**Version:** 1.0.0
**Date:** 2026-12-05
**Environment:** Windows 11 (build 26100), Python 3.13.17, Node 24.22.2, Windows PowerShell 5.1.26100.9818, PowerShell 7.7.0

## Summary

| Suite | Result | Count |
| --- | --- | --- |
| Python unit tests | PASS | 72 passed, 1 skipped |
| Python integration tests (real host + PowerShell) | PASS | 11 passed |
| Node extension tests | PASS | 8 passed |
| Ruff static analysis | PASS | 0 findings |
| JavaScript syntax (`node --check`, 4 files) | PASS | 4 passed |
| Standalone executable end-to-end | PASS | manual harness below |
| Installer cycle | PASS | install, diagnose, repair, uninstall, reinstall |
| Browser extension end-to-end | NOT TESTED | requires manual run in each browser |

Totals: **91 automated tests passed, 1 skipped, 0 failed.**

The skipped test is the symlink-escape case, skipped only when the machine cannot create symlinks without elevation.

## Commands and observed output

```
$ python -m pytest -q
........................................................................ [ 86%]
.s.........
83 passed, 1 skipped

$ python -m pytest tests/test_integration.py -q
...........  (11 passed)

$ node --test tests/protocol.test.js
tests 8, pass 8, fail 0

$ python -m ruff check bridge security tests scripts
All checks passed!
```

Integration coverage (real PowerShell through the production framing and approval code):

| Test | Outcome |
| --- | --- |
| Real execution round trip (`Write-Output 'Bridge test successful'`) | PASS — COMPLETED, exit 0, correct cwd |
| UTF-8 and Unicode output | PASS |
| Controlled error (`Write-Error`; exit 3) | PASS — FAILED, exit 3, stderr captured |
| Multiline script | PASS — printed 42 |
| Timeout (`Start-Sleep 20`, 1 s limit) | PASS — TIMEOUT |
| Cancellation | PASS — CANCELLED |
| No execution without approval | PASS — `APPROVAL_NOT_FOUND`, nothing spawned |
| Duplicate request id | PASS — one execution |
| Simulation mode | PASS — SIMULATED, no output |
| History persistence | PASS |
| Rejected origin | PASS — exit 2, empty stdout |

## Standalone executable

`dist/CPB-NativeHost.exe` (8.5 MB, PyInstaller one-file) launched with a fake origin and framed messages:

```
HELLO ok: True mode: real runtimes: ['Windows PowerShell 5.1 (5.1.26100.9818)', 'PowerShell 7+ (7.7.0)']
EXECUTE ok: True status: STARTED
EVENT: EXEC_FINISHED COMPLETED 'standalone ok'
exit code: 0
```

No Python installation was used by the executable.

## Installer

| Step | Result | Evidence |
| --- | --- | --- |
| Fresh install | PASS | files copied to `%LOCALAPPDATA%\…\app`, manifest written, Chrome/Edge/Brave registered |
| Diagnostics after install | PASS | 8/8 checks, including `native-messaging - Brave, Chrome, Edge` and `extension - version 1.0.0` |
| Python launcher path (`native-host.cmd`) | PASS | framed HELLO returned `{ok: true, mode: simulation}` |
| Repair | PASS | re-copied, re-registered, diagnostics 8/8 |
| Uninstall | PASS | app, native and launcher removed, registry keys gone, config preserved |
| Reinstall after uninstall | PASS | registration restored |
| Uninstaller purge mode | NOT TESTED | targeted deletion of the whole folder; code inspected only |

## Security checks observed

- Simulation mode executed nothing: stub executor recorded zero starts; event result `SIMULATED`, `executed: false`.
- Tampered command hash rejected with `APPROVAL_BINDING_MISMATCH`; executor never called.
- Approval reused after redemption rejected with `APPROVAL_NOT_FOUND`.
- Host launched with an unknown extension origin exited with code 2 and wrote nothing to stdout.
- Oversized result frames were truncated and flagged rather than dropped.

## What was not verified

| Item | Status | Why |
| --- | --- | --- |
| Chrome extension end-to-end | NOT TESTED | Requires an interactive browser session with the unpacked extension; not available to this automated run. |
| Edge extension end-to-end | NOT TESTED | Same. |
| Brave extension end-to-end | NOT TESTED | Same. |
| Windows 10 | NOT TESTED | Only Windows 11 build 26100 available. |
| Real ChatGPT page detection | NOT TESTED | Requires a signed-in browser session and live page. The adapter was verified by unit tests and syntax checks only. |
| Uninstaller `-Purge` | NOT TESTED | Avoided destroying the retained test configuration. |
| macOS / Linux | NOT SUPPORTED | Execution targets Windows PowerShell. |

No PASS above is inferred from a build or a mock; each automated result comes from executing the cited code path.
