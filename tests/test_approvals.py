import pytest

from bridge.approvals import ApprovalError, ApprovalStore, binding_hash


def test_binding_hash_depends_on_all_inputs():
    base = binding_hash("Get-Date", r"C:\Temp", "windows-powershell")
    assert base != binding_hash("Get-Date ", r"C:\Temp", "windows-powershell")
    assert base != binding_hash("Get-Date", r"C:\Other", "windows-powershell")
    assert base != binding_hash("Get-Date", r"C:\Temp", "pwsh")
    assert len(base) == 64


def test_prepare_and_redeem():
    store = ApprovalStore()
    item = store.prepare("Get-Date", r"C:\Temp", "pwsh", {"level": "low"})
    redeemed = store.redeem(item.approval_id, item.token, item.command_hash)
    assert redeemed.command_hash == item.command_hash


def test_single_use():
    store = ApprovalStore()
    item = store.prepare("Get-Date", r"C:\Temp", "pwsh", {})
    store.redeem(item.approval_id, item.token, item.command_hash)
    with pytest.raises(ApprovalError) as exc:
        store.redeem(item.approval_id, item.token, item.command_hash)
    assert exc.value.code == "APPROVAL_NOT_FOUND"


def test_wrong_token_invalidates(monkeypatch):
    store = ApprovalStore()
    item = store.prepare("Get-Date", r"C:\Temp", "pwsh", {})
    with pytest.raises(ApprovalError) as exc:
        store.redeem(item.approval_id, "wrong-token", item.command_hash)
    assert exc.value.code == "APPROVAL_TOKEN_INVALID"
    with pytest.raises(ApprovalError):
        store.redeem(item.approval_id, item.token, item.command_hash)


def test_modified_command_invalidates():
    store = ApprovalStore()
    item = store.prepare("Get-Date", r"C:\Temp", "pwsh", {})
    tampered = binding_hash("Remove-Item C:\\ -Recurse", r"C:\Temp", "pwsh")
    with pytest.raises(ApprovalError) as exc:
        store.redeem(item.approval_id, item.token, tampered)
    assert exc.value.code == "APPROVAL_BINDING_MISMATCH"


def test_expiry():
    now = [1000.0]
    store = ApprovalStore(ttl=60, clock=lambda: now[0])
    item = store.prepare("Get-Date", r"C:\Temp", "pwsh", {})
    now[0] += 61
    with pytest.raises(ApprovalError) as exc:
        store.redeem(item.approval_id, item.token, item.command_hash)
    assert exc.value.code == "APPROVAL_NOT_FOUND"


def test_clear():
    store = ApprovalStore()
    store.prepare("Get-Date", r"C:\Temp", "pwsh", {})
    store.prepare("Get-Location", r"C:\Temp", "pwsh", {})
    assert store.clear() == 2
    assert len(store) == 0
