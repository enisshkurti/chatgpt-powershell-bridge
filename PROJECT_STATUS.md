# Project status

**Version:** 1.0.0
**State:** V1.0.0 RELEASED
**Last updated:** 2026-12-05

- Repository: https://github.com/enisshkurti/chatgpt-powershell-bridge
- Release: https://github.com/enisshkurti/chatgpt-powershell-bridge/releases/tag/v1.0.0
- Release commit (tag `v1.0.0`): `bdca9ab`
- CI: Python, Node, secret scan and packaging jobs green on `main`

This is the single authoritative status document. It records what is implemented, what was verified, and what remains.

## Implemented

| Area | State |
| --- | --- |
| Native Messaging host (Python + standalone exe) | Complete |
| Origin validation, schema validation, size limits | Complete |
| Simulation mode and real-execution opt-in | Complete |
| Single-use approvals bound to command, cwd and runtime | Complete |
| PowerShell 5.1 / 7 detection and selection | Complete |
| Execution timeout, cancel, emergency stop, child cleanup | Complete |
| Risk classification | Complete (advisory) |
| Working-directory validation, approved roots | Complete |
| Secret redaction | Complete (best effort) |
| Extension: detection, approval UI, queue, history, settings | Complete |
| Result copy / insert / opt-in submit | Complete |
| Installer, uninstaller, repair, diagnostics | Complete |
| Standalone executable packaging | Complete |
| Documentation set | Complete |
| CI (lint, tests, packaging, secret scan) | Complete |

## Verification summary

- Python unit + integration tests: 85 tests, 84 passed, 1 skipped.
- Node extension tests: 8 passed.
- Real PowerShell end-to-end: 11 integration tests passed (Linux CI skips them; they require Windows).
- Installer cycle on Windows 11 26100: clean install, repair, uninstall, reinstall — diagnostics 8/8 PASS.
- Standalone executable: framed HELLO → PREPARE → EXECUTE → `EXEC_FINISHED` with real PowerShell, without Python.

See `docs/TEST_REPORT.md` for the evidence table and `docs/COMPATIBILITY.md` for what is NOT tested.

## Known limitations

- Chrome, Edge and Brave extension UI was not exercised end to end in an automated browser in this session; manual verification is required and documented.
- Windows 10 not tested (Windows 11 only).
- Static risk classification cannot prove a command is safe.
- Redaction is pattern-based.
- No persistent shell session.
- ChatGPT DOM integration requires maintenance.

## Next step

Manual browser acceptance on each supported browser (`docs/RELEASE_CHECKLIST.md`, section B), then address roadmap 1.1 items.
