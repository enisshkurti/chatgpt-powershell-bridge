# Release process

## Versioning

Semantic versioning. One version lives in four places and must match:

- `bridge/__init__.py` (`__version__`)
- `extension/manifest.json` (`version`)
- `pyproject.toml` (`project.version`)
- `CHANGELOG.md` (`## [x.y.z]` section)

`scripts/build_release.py` refuses to build otherwise.

## Steps

1. **Update the changelog.** Move entries from *Unreleased* into a dated version section.
2. **Bump the version** in the four files above.
3. **Run the full suite:**

   ```powershell
   .\.venv\Scripts\python -m pytest -q
   .\.venv\Scripts\python -m ruff check bridge security tests scripts
   node --test tests/protocol.test.js
   ```

4. **Build the executable** (optional but part of the official package):

   ```powershell
   .\.venv\Scripts\python -m PyInstaller --noconfirm --onefile --name CPB-NativeHost `
     --distpath dist --workpath .buildtmp\pyinstaller --specpath .buildtmp `
     --paths . --hidden-import bridge.native_host packaging\host_entry.py
   ```

5. **Run an installer cycle** on a clean profile: install, diagnose, repair, uninstall.
6. **Package:**

   ```powershell
   .\.venv\Scripts\python scripts\build_release.py
   ```

7. **Secret scan** the working tree and staged content (gitleaks locally, or the CI job).
8. **Commit** with a release message, tag `v<x.y.z>`, push `main` and the tag.
9. **Publish the GitHub Release** with the three archives and `SHA256SUMS.txt`:

   ```powershell
   gh release create v1.0.0 dist\*.zip dist\SHA256SUMS.txt `
     --title "CHATGPT-POWERSHELL-BRIDGE v1.0.0 — First Public Release" `
     --notes-file RELEASE_NOTES.md
   ```

10. **Verify** the release page: assets downloadable, checksums match, README renders, version metadata correct.

## Authorization

Publishing a release, changing repository visibility and pushing tags require the owner's explicit approval. Do not publish a stable release while any gate in `docs/RELEASE_CHECKLIST.md` is blocked.

## Rollback

- Delete or mark the GitHub Release as a draft; keep the tag if commits are already published, or publish a corrective patch release.
- Never force-push a published branch.
- If an artifact contains sensitive data, delete the asset immediately and rotate the exposed credential before publishing a replacement.
