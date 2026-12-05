# Dependency inventory

## Runtime

The shipped code has **no third-party runtime dependencies**.

| Component | Dependencies |
| --- | --- |
| Native host (`bridge/`, `security/`) | Python 3.9+ standard library (`json`, `struct`, `subprocess`, `hashlib`, `hmac`, `secrets`, `threading`, `pathlib`, `re`, `logging`) |
| Browser extension | None. No bundler, no framework, no `node_modules`. |
| Installer scripts | Windows PowerShell 5.1 (built into Windows) |

## Development and build only

| Package | Version used | License | Purpose |
| --- | --- | --- | --- |
| pytest | 9.2.0 | MIT | Python test runner |
| ruff | 0.17.6 | MIT | Linting and import sorting |
| PyInstaller | 6.22.3 | GPL-2.0-or-later with a special exception permitting proprietary bundled applications | Standalone executable packaging |
| Node.js | 24.22.2 | MIT | Extension unit tests (`node:test`) |
| gitleaks (CI action) | v2 action | MIT | Secret scanning |

None of these are shipped in the release archives except the PyInstaller *bootloader*, which is covered by PyInstaller's exception that explicitly allows distributing bundled executables under any license. The generated `CPB-NativeHost.exe` contains the Python runtime and project code only.

## Actions used in CI

`actions/checkout@v4`, `actions/setup-python@v5`, `actions/setup-node@v4`, `actions/upload-artifact@v4`, `gitleaks/gitleaks-action@v2` — all under permissive licenses and pinned to major versions. For stricter supply-chain policy, pin them to commit SHAs.

## License compatibility

All project-owned code is MIT. No third-party source files are vendored. The generated icons are produced by `scripts/make_icons.py` from project code.

## Known dependency risks

- **PyInstaller build is not reproducible byte-for-byte.** The release executable was built locally and its SHA-256 is published; rebuild from source if you need provenance.
- **CI actions float on major versions.** A compromised upstream action is a supply-chain risk; pinning to SHAs is recommended for forks.
- **No SBOM is published.** The dependency surface is small enough to enumerate manually above; a CycloneDX SBOM is a roadmap item if additional tooling is introduced.
