# Test plan

## Approach

Tests are split by what they can prove. Unit and integration tests must run without a browser. Browser and installer checks are documented as manual where automation is not possible, and are reported honestly as `NOT TESTED` rather than inferred.

Status vocabulary used in the report: `PASS`, `FAIL`, `BLOCKED`, `NOT TESTED`, `SIMULATED`, `MANUAL VERIFICATION REQUIRED`.

## 1. Unit tests (pytest)

| Area | Cases |
| --- | --- |
| Protocol framing | round trip, partial reads, invalid length, oversized frame, invalid JSON, EOF |
| Envelope validation | wrong protocol, unknown action, bad request id, non-object payload, extra fields |
| Configuration | secure defaults, invalid types ignored, clamping, corrupt file fallback, unknown setting rejection, public view |
| Approvals | binding hash inputs, single use, wrong token invalidation, modified command, expiry, clear |
| Paths | existing dir, missing, file-not-dir, traversal, approved roots, symlink escape, empty → home |
| Risk classification | read-only, deletion, disk format, download-and-execute, install, empty, unknown |
| Redaction | private keys, cloud tokens, connection strings, sensitivity, plain text stability |
| History | round trip, compaction, clear, disabled |
| Host | origin rejection, handshake gate, prepare binding, simulation never spawns, confirmation required, tamper rejection, replay idempotency, emergency stop, settings validation, oversized result fitting |
| Extension helpers (Node) | normalisation, PowerShell heuristics, fingerprints, conversation URLs, result formatting, clamping |

## 2. Integration tests (real host process)

Spawn `bridge/native_host.py` and speak the real framed protocol:

- HELLO handshake with runtime discovery.
- PREPARE → EXECUTE → `EXEC_FINISHED` for `Write-Output`.
- UTF-8/Unicode round trip.
- Controlled error (`Write-Error`, `exit 3`).
- Multiline script arithmetic.
- Timeout with `Start-Sleep`.
- Cancellation of a long-running command.
- EXECUTE without a valid approval is rejected and nothing runs.
- Duplicate request id executes once.
- Simulation mode never executes.
- History persistence.
- Rejected origin cannot start the host (exit code 2, empty stdout).

## 3. End-to-end (real PowerShell)

Only harmless commands, only in the workspace or temporary directories:

`Get-Date`, `Get-Location`, `Get-ChildItem`, `Get-Host`, `Write-Output`, multiline arithmetic, controlled errors, controlled timeout, UTF-8 text, long output (truncation).

No filesystem-writing test outside a temporary directory, no credentials, no network services.

## 4. Security tests

| Claim | Test |
| --- | --- |
| Commands cannot execute before approval | `test_no_execution_without_approval`, `test_execution_requires_confirmation` (stub never called) |
| Simulation never executes | `test_simulation_never_spawns_process`, `test_simulation_mode_never_executes` |
| Modified command invalidates approval | `test_modified_command_invalidates`, `test_tampered_command_never_executes` |
| Unauthorized origins rejected | `test_rejects_unknown_origin`, `test_reject_bad_origins`, `test_rejected_origin_cannot_start` |
| Invalid messages rejected | protocol tests |
| Duplicate requests do not duplicate execution | `test_replayed_execute_runs_once`, `test_duplicate_execute_request_is_idempotent` |
| Output cannot trigger execution | covered by design and by formatting tests; no execution path consumes output |
| Sensitive output is not auto-submitted | `test_password_output_marks_sensitive` plus popup submit guard |
| Emergency stop works | `test_emergency_stop_clears_approvals`, plus manual check |
| Timeout works | `test_timeout` |
| Approvals are single use | `test_single_use` |

## 5. Installer and packaging

- Clean install, diagnostics, repair, uninstall, reinstall.
- Standalone executable protocol test.
- Python launcher protocol test.
- Release packaging and checksum verification.

## 6. Browser matrix (manual)

For each of Chrome, Edge and Brave: load the unpacked extension, confirm connected status, detect a code block, approve a simulated command, approve a real `Get-Date`, insert the result, verify it lands in the same conversation, test Emergency stop and reload the page mid-queue.

## 7. Installation matrix (manual)

Clean Windows machine without Python (standalone path), Windows machine with Python only, upgrade over an existing install, uninstall with and without `-Purge`.

## 8. Exit criteria

- All automated tests pass with no skipped failures other than environment-dependent ones.
- Lint clean.
- No critical or high-severity defect open.
- Browser and installer checks documented with actual observed results.
- Every documented limitation is reproducible from the code.
