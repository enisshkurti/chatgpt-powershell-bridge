"""Process-containment tests for the Windows job object used by the executor.

These run only on Windows with a real PowerShell runtime. They measure that a
grandchild process started with Start-Process dies when the execution is
cancelled, which is the behaviour taskkill alone cannot guarantee.
"""

from __future__ import annotations

import os
import subprocess
import time

import pytest

from bridge.executor import Executor
from bridge.runtimes import detect_runtimes
from security.jobobject import JobObject

pytestmark = pytest.mark.skipif(os.name != "nt", reason="job objects are Windows-only")


def _runtime_path() -> str:
    runtimes = detect_runtimes()
    if not runtimes:
        pytest.skip("no PowerShell runtime available")
    return runtimes[0].path


def _pid_exists(pid: int) -> bool:
    completed = subprocess.run(
        ["tasklist", "/FI", f"PID eq {pid}", "/NH"],
        capture_output=True,
        text=True,
        timeout=20,
        shell=False,
    )
    return str(pid) in (completed.stdout or "")


def test_job_object_can_be_created():
    job = JobObject()
    assert job.active, job.error
    job.close()
    assert not job.active


def test_cancelled_execution_kills_grandchildren(tmp_path):
    runtime = _runtime_path()
    pid_file = tmp_path / "child.pid"
    ps_pid_file = str(pid_file).replace("'", "''")
    script = (
        f"$p = Start-Process -FilePath '{runtime}' "
        "-ArgumentList '-NoProfile','-Command','Start-Sleep 60' -PassThru; "
        f"[IO.File]::WriteAllText('{ps_pid_file}', $p.Id); "
        "Start-Sleep 60"
    )

    executor = Executor(65536)
    execution = executor.start(
        command=script,
        cwd=str(tmp_path),
        runtime_path=runtime,
        runtime_key="windows-powershell",
        timeout_seconds=60,
    )
    assert execution.job is not None and execution.job.active, "job containment must be active"

    child_pid = None
    deadline = time.time() + 25
    while time.time() < deadline:
        if pid_file.is_file():
            text = pid_file.read_text(encoding="utf-8").strip()
            if text.isdigit():
                child_pid = int(text)
                break
        time.sleep(0.25)
    if child_pid is None:
        executor.stop_all()
        pytest.skip("PowerShell did not report a grandchild pid in time")

    assert _pid_exists(child_pid), "grandchild should be running before cancellation"
    assert executor.cancel(execution.execution_id) is True

    result = executor.wait(execution, timeout=25)
    assert result is not None
    assert result["status"] == "CANCELLED"

    gone = False
    deadline = time.time() + 10
    while time.time() < deadline:
        if not _pid_exists(child_pid):
            gone = True
            break
        time.sleep(0.25)
    assert gone, f"grandchild {child_pid} survived cancellation"


def test_stop_all_kills_every_active_execution(tmp_path):
    runtime = _runtime_path()
    executor = Executor(65536)
    ids = []
    for _ in range(2):
        execution = executor.start(
            command="Start-Sleep 60",
            cwd=str(tmp_path),
            runtime_path=runtime,
            runtime_key="windows-powershell",
            timeout_seconds=60,
        )
        ids.append(execution)
    assert executor.stop_all() == 2
    for execution in ids:
        result = executor.wait(execution, timeout=25)
        assert result is not None
        assert result["status"] == "CANCELLED"
