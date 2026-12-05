"""PyInstaller entry point for the standalone native host.

The bridge package is frozen next to this module, so no Python installation is
required on the target machine.
"""

import sys

from bridge.native_host import main

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
