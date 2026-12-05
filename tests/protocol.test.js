"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const {
  normalizeCommand,
  looksLikePowerShell,
  commandFingerprint,
  isConversationUrl,
  conversationIdFromUrl,
  formatResultForChat,
  statusLabel,
  clampInt
} = require("../extension/protocol.js");

test("normalize strips prompts and trailing whitespace", () => {
  assert.equal(normalizeCommand("  PS C:\\Users\\me> Get-Date  \n\n"), "Get-Date");
  assert.equal(normalizeCommand("Get-Date\r\nGet-Location\r\n"), "Get-Date\nGet-Location");
  assert.equal(normalizeCommand(null), "");
});

test("detects PowerShell by language label", () => {
  assert.equal(looksLikePowerShell("anything", "language-powershell").isPowerShell, true);
  assert.equal(looksLikePowerShell("Get-Date", "language-bash").isPowerShell, false);
});

test("detects cmdlets and pipelines", () => {
  assert.equal(looksLikePowerShell("Get-ChildItem C:\\ | Where-Object { $_.Length -gt 10 }").isPowerShell, true);
  assert.equal(looksLikePowerShell("$items = Get-Process").isPowerShell, true);
});

test("rejects POSIX and JavaScript snippets", () => {
  assert.equal(looksLikePowerShell("ls -la /tmp\ncat file.txt").isPowerShell, false);
  assert.equal(looksLikePowerShell("const x = 1;\nconsole.log(x)").isPowerShell, false);
  assert.equal(looksLikePowerShell("sudo apt-get update").isPowerShell, false);
});

test("fingerprint is stable and distinct", () => {
  assert.equal(commandFingerprint("Get-Date"), commandFingerprint("Get-Date"));
  assert.notEqual(commandFingerprint("Get-Date"), commandFingerprint("Get-Location"));
  assert.match(commandFingerprint("x"), /^[0-9a-f]{8}$/);
});

test("conversation url helpers", () => {
  const url = "https://chatgpt.com/c/11111111-2222-3333-4444-555555555555";
  assert.equal(isConversationUrl(url), true);
  assert.equal(conversationIdFromUrl(url), "11111111-2222-3333-4444-555555555555");
  assert.equal(isConversationUrl("https://example.com/c/11111111-2222-3333-4444-555555555555"), false);
  assert.equal(conversationIdFromUrl("https://chatgpt.com/"), null);
});

test("result formatting includes the untrusted-data note", () => {
  const text = formatResultForChat({
    command: "Get-Date",
    status: "COMPLETED",
    exit_code: 0,
    duration_ms: 12,
    cwd: "C:\\work",
    stdout: "Monday",
    stderr: "",
    truncated: false
  });
  assert.match(text, /Status: Completed/);
  assert.match(text, /STDOUT:\nMonday/);
  assert.match(text, /untrusted data/);
  assert.match(formatResultForChat({ simulation: true }), /NOT executed/);
  assert.equal(statusLabel({ status: "TIMEOUT" }), "Timed out");
});

test("clampInt bounds values", () => {
  assert.equal(clampInt("9999", 1, 600, 120), 600);
  assert.equal(clampInt("abc", 1, 600, 120), 120);
  assert.equal(clampInt(30.9, 1, 600, 120), 30);
});
