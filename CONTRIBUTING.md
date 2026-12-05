# Contributing

Thanks for taking the time to improve the bridge. Small, focused pull requests with a clear rationale are easiest to review.

## Before you start

- For anything larger than a bug fix, open an issue first so the design can be agreed before you invest time.
- Security problems go through [SECURITY.md](SECURITY.md), never a public issue.
- By contributing you agree that your contribution is licensed under the project's MIT license.

## Development setup

Requirements: Windows, Python 3.9+, Node 18+ (for extension tests), and a Chromium browser for manual checks.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install pytest ruff pyinstaller
.\.venv\Scripts\python -m pytest
node --test tests/protocol.test.js
```

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for the full workflow, architecture notes and how to load the extension.

## Standards

- **Security first.** Never add an execution path that skips approval, origin validation or the simulation default. If a test fails because a control is missing, fix the control — not the test.
- **Keep the layers separate.** Page/DOM concerns belong in the ChatGPT adapter, protocol concerns in the host, and policy in `security/`.
- **No new dependencies without a reason.** Every dependency is a supply-chain and licensing cost; document it in `docs/DEPENDENCIES.md`.
- **Tests for behaviour.** Add coverage for parsing, validation, approvals, paths, redaction, risk rules and protocol changes. End-to-end tests must use harmless commands and temporary directories.
- **Match the existing style.** Python is formatted for ruff (`E`, `F`, `I`, `B`, `UP`), JavaScript is plain ES2022 with no build step.
- **Do not commit generated or private files.** `.venv/`, `dist/`, `.buildtmp/`, logs, history and the archived prototype are ignored for a reason.

## Pull request checklist

- [ ] The change is scoped to the issue or stated purpose.
- [ ] `python -m pytest` passes.
- [ ] `python -m ruff check bridge security tests scripts` passes.
- [ ] `node --check` passes on changed extension files and `node --test` passes.
- [ ] New behaviour is documented (README, docs, or CHANGELOG under "Unreleased").
- [ ] No secrets, personal paths or machine-specific identifiers are included.
- [ ] Security implications are described if the protocol or execution path changed.

## Commit messages

Use a short imperative subject (`Reject replayed EXECUTE requests`), then a body explaining why. Keep commits logical; avoid mixing refactors with fixes.

## Reporting bugs

Include version, browser, Windows build, whether simulation mode was on, the extension's error text, and relevant lines from `logs/host.log` with anything sensitive removed. Diagnostic output from `install\diagnose.ps1` is very helpful.
