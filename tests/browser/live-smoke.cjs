"use strict";

/* Live-origin smoke check.
 *
 * Loads the real https://chatgpt.com in an isolated Brave profile with the
 * unmodified extension. No account is used, no cookie is read and no message is
 * sent: this only proves that the extension installs on the real origin, that
 * the content script runs there, and that the native host connects. Code-block
 * detection on real assistant output needs a signed-in session and is recorded
 * as pending in docs/TEST_REPORT.md.
 */

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Cdp } = require("./cdp.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const EXTENSION_DIR = path.join(ROOT, "extension");
const BRAVE = [
  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"
].find((candidate) => fs.existsSync(candidate));

const PORT = Number(process.argv[process.argv.indexOf("--port") + 1]) || 9350;

async function main() {
  if (!BRAVE) throw new Error("Brave is not installed");
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "cpb-live-"));
  const browser = spawn(
    BRAVE,
    [
      `--user-data-dir=${profileDir}`,
      `--load-extension=${EXTENSION_DIR}`,
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--remote-debugging-port=${PORT}`,
      "--disable-features=DisableLoadExtensionCommandLineSwitch",
      "--no-first-run",
      "--no-default-browser-check",
      "--window-size=1200,900",
      "https://chatgpt.com/"
    ],
    { stdio: "ignore" }
  );

  const results = [];
  const consoleErrors = [];
  let cdp;
  try {
    cdp = await Cdp.connect(PORT);
    const targets = await cdp.targets();
    const page = targets.find((target) => target.type === "page" && (target.url || "").includes("chatgpt.com"));
    if (!page) throw new Error("chatgpt.com tab not found");
    const sessionId = await cdp.attach(page.targetId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Log.enable", {}, sessionId).catch(() => {});
    cdp.on("Runtime.exceptionThrown", (params) => consoleErrors.push(JSON.stringify(params).slice(0, 300)), sessionId);
    cdp.on(
      "Runtime.consoleAPICalled",
      (params) => {
        if (params.type === "error") consoleErrors.push(JSON.stringify(params.args).slice(0, 300));
      },
      sessionId
    );

    await new Promise((resolve) => setTimeout(resolve, 6000));

    const info = await cdp.evaluate(
      sessionId,
      `JSON.stringify({
        href: location.href,
        title: document.title,
        host: Array.from(document.querySelectorAll("div")).some((el) => el.style.zIndex === "2147483000")
      })`
    );
    results.push({ check: "real origin page loaded", status: "PASS", detail: JSON.parse(info).href });
    const parsed = JSON.parse(info);
    results.push({
      check: "content script mounted its UI host on chatgpt.com",
      status: parsed.host ? "PASS" : "FAIL",
      detail: parsed.host ? "shadow host present" : "shadow host not found"
    });

    const popup = await cdp.createPage("chrome-extension://diijmkpljheligcamccifepinpejmngb/ui/popup.html").catch(() => null);
    if (popup) {
      await cdp.send("Page.enable", {}, popup.sessionId).catch(() => {});
      const version = await cdp
        .waitForExpression(popup.sessionId, `(() => { const el = document.getElementById("version"); return el ? el.textContent : ""; })()`, 15000, "popup")
        .catch(() => "");
      results.push({ check: "extension popup loads", status: /^v\d/.test(version) ? "PASS" : "FAIL", detail: version });
      const status = await cdp
        .waitForExpression(
          popup.sessionId,
          `(() => { const el = document.getElementById("bridge-status"); return el ? el.textContent : ""; })()`,
          25000,
          "bridge status"
        )
        .catch(() => "");
      results.push({
        check: "native host connects from the real origin",
        status: status === "Connected" ? "PASS" : "FAIL",
        detail: status
      });
    }
    results.push({
      check: "no extension console errors on chatgpt.com",
      status: consoleErrors.length === 0 ? "PASS" : "FAIL",
      detail: consoleErrors.slice(0, 3).join(" | ") || "none"
    });
  } finally {
    if (cdp) cdp.close();
    try {
      browser.kill();
    } catch {
      /* ignore */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* locked */
    }
  }

  const summary = {
    browser: "brave",
    date: new Date().toISOString(),
    results,
    passed: results.filter((item) => item.status === "PASS").length,
    failed: results.filter((item) => item.status === "FAIL").length
  };
  const outDir = path.join(ROOT, "docs", "evidence");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "live-chatgpt-brave.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");
  for (const item of results) console.log(`[${item.status}] ${item.check} — ${item.detail}`);
  console.log(`\n${summary.passed} passed, ${summary.failed} failed`);
  process.exit(summary.failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
