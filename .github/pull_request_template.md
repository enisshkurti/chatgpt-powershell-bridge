## What and why

<!-- A short description of the change and the problem it solves. -->

## Type

- [ ] Bug fix
- [ ] Feature
- [ ] Security hardening
- [ ] Documentation
- [ ] Refactor (no behaviour change)

## Verification

<!-- Paste the commands you ran and their result. -->

- [ ] `python -m pytest` passes
- [ ] `python -m ruff check bridge security tests scripts` passes
- [ ] `node --check` on changed extension files and `node --test tests/protocol.test.js` passes
- [ ] Manual check, if the change touches browser behaviour (describe what you did)

## Security checklist

- [ ] No execution path bypasses approval, origin validation or the simulation default
- [ ] No new dependency, or it is justified and added to `docs/DEPENDENCIES.md`
- [ ] No secrets, personal paths or machine-specific identifiers added
- [ ] Protocol changes are validated, size-limited and tested

## Notes for reviewers

<!-- Anything risky, deliberately out of scope, or worth a second look. -->
