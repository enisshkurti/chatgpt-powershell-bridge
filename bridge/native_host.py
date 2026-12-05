"""Entry point launched by the browser for Native Messaging.

Chrome passes the calling extension origin as ``argv[1]``. The process is
strictly request/response: stdout carries framed protocol messages only.
"""

from __future__ import annotations

import sys
from pathlib import Path

if __package__ in (None, ""):  # pragma: no cover - direct script execution
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from bridge import config as config_module
from bridge.host import Host
from bridge.logging_setup import setup_logging
from security.policy import OriginError, validate_origin


def _run_cli(argv: list[str]) -> int | None:
    """Handle command-line modes. Returns an exit code, or None for messaging."""
    if not argv:
        return None
    flag = argv[0]
    if flag in ("--version", "-v"):
        print(__import__("bridge").__version__)
        return 0
    if flag in ("--help", "-h", "/?"):
        print("ChatGPT PowerShell Bridge native host")
        print("  (no arguments)  start the Native Messaging loop for the browser")
        print("  --diagnose      run installation diagnostics")
        print("  --version       print the host version")
        return 0
    if flag in ("--diagnose", "/diagnose"):
        from bridge import diagnostics

        return diagnostics.main([arg for arg in argv[1:] if arg == "--json"])
    return None


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)

    cli_result = _run_cli(argv)
    if cli_result is not None:
        return cli_result

    stdin = sys.stdin.buffer
    stdout = sys.stdout.buffer

    # Any stray print() must not corrupt the protocol stream.
    sys.stdout = sys.stderr

    cfg = config_module.load_config()
    logger = setup_logging(config_module.data_dir(), cfg.get("log_level", "info"))

    origin = argv[0] if argv else ""
    try:
        validate_origin(origin, cfg.get("allowed_extension_ids") or [])
    except OriginError as exc:
        logger.warning("rejected launch: %s origin=%r", exc, origin[:120])
        return 2

    host = Host(origin, stdout, cfg=cfg, logger=logger)
    logger.info("host %s started for %s", __import__("bridge").__version__, host.extension_id)
    try:
        host.run(stdin)
    except KeyboardInterrupt:  # pragma: no cover
        host.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
