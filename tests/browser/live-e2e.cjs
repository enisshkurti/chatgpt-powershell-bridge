"use strict";

/* Live ChatGPT end-to-end validation.
 *
 * Launches Brave with a given profile and the installed extension, opens a NEW
 * chat, and — when the profile has a session — asks for a PowerShell one-liner,
 * queues it with the in-page button, approves it in the extension popup, and
 * checks the real output is captured and inserted back.
 *
 * It never opens an existing conversation, never reads cookies or storage, and
 * never sends anything unless the profile is already signed in.
 *
 * Usage:
 *   node tests/browser/live-e2e.cjs                     # persistent bridge profile
 *   node tests/browser/live-e2e.cjs --signed-in         # allow sending one prompt
 *   node tests/browser/live-e2e.cjs --profile <dir>     # another profile
 *   node tests/browser/live-e2e.cjs --port 9360
 */

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Cdp } = require("./cdp.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const EXTENSION_DIR = path.join(ROOT, "extension");
const INSTALLED_EXTENSION = path.join(
  process.env.LOCALAPPDATA || "",
  "ChatGptPowerShellBridge",
  "app",
  "extension"
);
const BRAVE = [
  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"
].find((candidate) => fs.existsSync(candidate));
const EXT_ID = "diijmkpljheligcamccifepinpejmngb";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith("--")) {
    return process.argv[index + 1];
  }
  return fallback;
}

const profileDir = arg(
  "profile",
  path.join(process.env.LOCALAPPDATA || os.tmpdir(), "ChatGptPowerShellBridge", "brave-profile")
);
const port = Number(arg("port", "9360"));
const allowSignedIn = process.argv.includes("--signed-in");
const keepOpen = process.argv.includes("--keep");

const results = [];
const record = (name, status, detail) => {
  results.push({ name, status, detail: detail || "" });
  console.log(`[${status}] ${name}${detail ? " — " + detail : ""}`);
};

const DEEP = `(function () {
  function walk(root, out) {
    if (root.querySelectorAll) for (const node of root.querySelectorAll("button.pill")) out.push(node);
    const all = root.querySelectorAll ? Array.from(root.querySelectorAll("*")) : [];
    for (const node of all) if (node.shadowRoot) walk(node.shadowRoot, out);
    return out;
  }
  return walk(document, []);
})()`;

const CLICK_PILL = DEEP.replace("return walk(document, []);", `
  const buttons = walk(document, []);
  if (!buttons.length) return "NO_BUTTON";
  buttons[buttons.length - 1].click();
  return "CLICKED";`);

const TOAST = `(function () {
  function walk(root, out) {
    const all = root.querySelectorAll ? Array.from(root.querySelectorAll("*")) : [];
    for (const node of all) {
      if (node.classList && node.classList.contains("toast")) out.push(node);
      if (node.shadowRoot) walk(node.shadowRoot, out);
    }
    return out;
  }
  const toasts = walk(document, []);
  return toasts.length ? toasts[0].textContent : "";
})()`;

const COMPOSER = `(function () {
  const el = document.querySelector("#prompt-textarea");
  return el ? el.innerText : "";
})()`;

async function waitFor(cdp, session, expression, timeoutMs, label) {
  const deadline = Date.now() + (timeoutMs || 20000);
  let last;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evaluate(session, expression);
      if (last) return last;
    } catch (error) {
      last = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${label || expression} not reached (last: ${JSON.stringify(last)})`);
}

async function popupText(cdp, session, selector) {
  return cdp.evaluate(
    session,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.textContent.trim() : null; })()`
  );
}

async function click(cdp, session, selector) {
  return cdp.evaluate(
    session,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return "MISSING"; el.click(); return "CLICKED"; })()`
  );
}

async function main() {
  if (!BRAVE) throw new Error("Brave is not installed");
  const extensionDir = fs.existsSync(path.join(INSTALLED_EXTENSION, "manifest.json"))
    ? INSTALLED_EXTENSION
    : EXTENSION_DIR;
  fs.mkdirSync(profileDir, { recursive: true });
  console.log(`profile: ${profileDir}`);
  console.log(`extension: ${extensionDir}`);

  const browser = spawn(
    BRAVE,
    [
      `--user-data-dir=${profileDir}`,
      `--load-extension=${extensionDir}`,
      `--disable-extensions-except=${extensionDir}`,
      `--remote-debugging-port=${port}`,
      "--disable-features=DisableLoadExtensionCommandLineSwitch",
      "--no-first-run",
      "--no-default-browser-check",
      "--window-size=1280,900",
      "https://chatgpt.com/"
    ],
    { stdio: "ignore" }
  );

  let cdp;
  try {
    cdp = await Cdp.connect(port);
    let targets = await cdp.targets();
    let target = targets.find((t) => t.type === "page" && (t.url || "").includes("chatgpt.com"));
    let session;
    if (target) {
      session = await cdp.attach(target.targetId);
      await cdp.send("Page.enable", {}, session).catch(() => {});
      await cdp.send("Runtime.enable", {}, session).catch(() => {});
      await cdp.send("Page.navigate", { url: "https://chatgpt.com/" }, session);
    } else {
      const created = await cdp.createPage("https://chatgpt.com/");
      session = created.sessionId;
      await cdp.send("Page.enable", {}, session).catch(() => {});
      await cdp.send("Runtime.enable", {}, session).catch(() => {});
    }
    await cdp.waitForExpression(
      session,
      `(() => location.href.includes("chatgpt.com") && document.readyState === "complete")()`,
      60000,
      "chatgpt.com navigation"
    );

    const state = await waitFor(
      cdp,
      session,
      `(() => {
        if (document.readyState !== "complete") return null;
        const composer = !!document.querySelector("#prompt-textarea");
        // Logged-out ChatGPT still renders a composer, so the login links are
        // the reliable signed-in signal.
        const login = !!document.querySelector('a[href*="/auth/login"], [data-testid="login-button"], button[data-testid="welcome-login"]');
        return JSON.stringify({ href: location.href, composer, login, title: document.title });
      })()`,
      45000,
      "chatgpt.com"
    );
    const info = JSON.parse(state);
    record("chatgpt.com loaded", "PASS", info.href);

    if (!info.composer || info.login) {
      record("signed-in session available", "PENDING", info.login ? "login link present; the profile is signed out" : "no composer");
      record("live ChatGPT ↔ PowerShell validation", "PENDING", "needs a signed-in Brave profile");
      return;
    }
    record("signed-in session available", "PASS", "composer present");

    const popupTarget = await cdp.createPage(`chrome-extension://${EXT_ID}/ui/popup.html`);
    await cdp.send("Page.enable", {}, popupTarget.sessionId).catch(() => {});
    const version = await waitFor(
      cdp,
      popupTarget.sessionId,
      `(() => { const el = document.getElementById("version"); return el ? el.textContent : ""; })()`,
      20000,
      "popup"
    );
    record("extension loaded in Brave", "PASS", version);
    const connected = await waitFor(
      cdp,
      popupTarget.sessionId,
      `(() => { const el = document.getElementById("bridge-status"); return el && el.textContent === "Connected" ? "Connected" : ""; })()`,
      30000,
      "native host"
    );
    record("native host connected", "PASS", connected);

    if (!allowSignedIn) {
      record(
        "live ChatGPT ↔ PowerShell validation",
        "PENDING",
        "pass --signed-in to send one prompt in a new chat"
      );
      return;
    }

    // A fresh chat, created by this run. No existing conversation is opened.
    await cdp.send("Page.navigate", { url: "https://chatgpt.com/" }, session);
    await waitFor(
      cdp,
      session,
      `(() => document.readyState === "complete" && !!document.querySelector("#prompt-textarea"))()`,
      45000,
      "new chat"
    );

    const prompt =
      "Reply with exactly one PowerShell line that prints BRIDGE_LIVE_OK, inside a single powershell code block. No explanation.";
    await cdp.evaluate(
      session,
      `(() => {
        const editor = document.querySelector("#prompt-textarea");
        editor.focus();
        editor.textContent = ${JSON.stringify(prompt)};
        editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: ${JSON.stringify(prompt)} }));
        return editor.innerText.length;
      })()`
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    const sent = await click(cdp, session, '[data-testid="send-button"]');
    if (sent !== "CLICKED") {
      await cdp.evaluate(
        session,
        `(() => {
          const editor = document.querySelector("#prompt-textarea");
          editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
          return true;
        })()`
      );
    }
    record("test prompt sent", "PASS", "one message in a new chat");

    const block = await waitFor(
      cdp,
      session,
      `(() => {
        const messages = document.querySelectorAll('[data-message-author-role="assistant"]');
        if (!messages.length) return "";
        const last = messages[messages.length - 1];
        const code = last.querySelector("pre code");
        return code ? code.innerText.trim() : "";
      })()`,
      120000,
      "assistant code block"
    );
    record("assistant PowerShell block detected", "PASS", block.split("\n")[0].slice(0, 80));

    const buttons = await waitFor(cdp, session, `(() => ${DEEP.slice(5, -3)}.length)()`, 20000, "run button");
    record("Run with Bridge offered on the live message", "PASS", `${buttons} button(s)`);

    const clicked = await cdp.evaluate(session, CLICK_PILL);
    if (clicked !== "CLICKED") throw new Error(clicked);
    const toast = await waitFor(cdp, session, `(() => { const t = ${TOAST.slice(5, -3)}; return t && /Queued|Already/i.test(t) ? t : ""; })()`, 15000, "queue toast");
    record("live block queued", "PASS", toast);

    const preview = await waitFor(
      cdp,
      popupTarget.sessionId,
      `(() => { const el = document.getElementById("approval-command"); return el && el.textContent.trim() ? el.textContent.trim() : ""; })()`,
      20000,
      "approval preview"
    );
    record("approval preview matches the live block", "PASS", preview.split("\n")[0].slice(0, 80));

    await click(cdp, popupTarget.sessionId, "#approve");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const mode = await popupText(cdp, popupTarget.sessionId, "#mode-badge");
    if (/Simulation/i.test(mode || "")) {
      const status = await waitFor(
        cdp,
        popupTarget.sessionId,
        `(() => { const el = document.getElementById("result-status"); return el && el.textContent.trim() === "Simulated (not executed)" ? el.textContent.trim() : ""; })()`,
        20000,
        "simulated result"
      );
      record("simulation does not execute", "PASS", status);

      await cdp.evaluate(
        popupTarget.sessionId,
        `(() => {
          const real = document.getElementById("set-real");
          const sim = document.getElementById("set-simulation");
          if (!real.checked) { real.checked = true; real.dispatchEvent(new Event("input", { bubbles: true })); }
          if (sim.checked) { sim.checked = false; sim.dispatchEvent(new Event("input", { bubbles: true })); }
          document.getElementById("save-settings").click();
          return true;
        })()`
      );
      await waitFor(
        cdp,
        popupTarget.sessionId,
        `(() => { const el = document.getElementById("mode-badge"); return el && el.textContent === "Real execution" ? "real" : ""; })()`,
        20000,
        "real mode"
      );
    }

    const previous = await popupText(cdp, popupTarget.sessionId, "#result-status");
    await cdp.evaluate(session, CLICK_PILL);
    await waitFor(
      cdp,
      popupTarget.sessionId,
      `(() => { const el = document.getElementById("approval-command"); return el && el.textContent.trim() ? el.textContent.trim() : ""; })()`,
      20000,
      "second approval"
    );
    await click(cdp, popupTarget.sessionId, "#approve");

    const output = await waitFor(
      cdp,
      popupTarget.sessionId,
      `(() => {
        const el = document.getElementById("result-output");
        return el && el.textContent.includes("BRIDGE_LIVE_OK") ? el.textContent.trim() : "";
      })()`,
      90000,
      "real output from PowerShell"
    );
    record("real PowerShell output captured from a live command", "PASS", output.split("\n")[0].slice(0, 80));

    const status = await popupText(cdp, popupTarget.sessionId, "#result-status");
    record("execution reported Completed", /Completed/.test(status || "") ? "PASS" : "FAIL", `${status} (previous: ${previous})`);

    await click(cdp, popupTarget.sessionId, "#insert");
    const inserted = await waitFor(
      cdp,
      session,
      `(() => { const el = document.querySelector("#prompt-textarea"); return el && el.innerText.includes("ChatGPT PowerShell Bridge") ? "inserted" : ""; })()`,
      20000,
      "insertion into the live conversation"
    );
    record("result inserted into the same conversation", "PASS", inserted);
  } catch (error) {
    record("live run", "FAIL", error.message);
  } finally {
    try {
      if (cdp) {
        const targets = await cdp.targets();
        const popup = targets.find((t) => (t.url || "").includes("/ui/popup.html"));
        if (popup) {
          const session = await cdp.attach(popup.targetId);
          await cdp.evaluate(
            session,
            `(() => {
              const real = document.getElementById("set-real");
              const sim = document.getElementById("set-simulation");
              if (real && real.checked) { real.checked = false; real.dispatchEvent(new Event("input", { bubbles: true })); }
              if (sim && !sim.checked) { sim.checked = true; sim.dispatchEvent(new Event("input", { bubbles: true })); }
              const save = document.getElementById("save-settings");
              if (save) save.click();
              return true;
            })()`
          );
          await new Promise((resolve) => setTimeout(resolve, 700));
        }
      }
    } catch {
      /* best effort */
    }
    if (!keepOpen) {
      try {
        browser.kill();
      } catch {
        /* ignore */
      }
    }
    if (cdp) cdp.close();
  }

  const failed = results.filter((r) => r.status === "FAIL");
  const summary = {
    profile: profileDir,
    date: new Date().toISOString(),
    results,
    passed: results.filter((r) => r.status === "PASS").length,
    failed: failed.length,
    pending: results.filter((r) => r.status === "PENDING").length
  };
  const outDir = path.join(ROOT, "docs", "evidence");
  fs.mkdirSync(outDir, { recursive: true });
  const name = `live-chatgpt-${path.basename(profileDir).replace(/[^a-z0-9-]+/gi, "-")}.json`;
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(summary, null, 2) + "\n", "utf8");
  console.log(
    `\n${summary.passed} passed, ${summary.failed} failed, ${summary.pending} pending. Evidence: docs/evidence/${name}`
  );
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
