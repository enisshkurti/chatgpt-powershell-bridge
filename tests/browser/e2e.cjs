"use strict";

/* Genuine browser acceptance for the ChatGPT PowerShell Bridge.
 *
 * What is real here:
 *   - a real Brave / Chrome / Edge process with a fresh, isolated profile
 *   - the real, unmodified extension from ./extension (MV3, committed key)
 *   - the real native messaging registration and the real host executable
 *   - real PowerShell processes and real captured output
 *
 * What is simulated:
 *   - the page itself: https://chatgpt.com is mapped to a local TLS server that
 *     serves a replica of the ChatGPT markup (see fixture.mjs). Live chatgpt.com
 *     requires an owner sign-in and is therefore recorded as pending.
 *
 * Usage:
 *   node tests/browser/e2e.cjs [--browser brave|chrome|edge] [--keep]
 */

const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { Cdp } = require("./cdp.cjs");
const { render } = require("./fixture.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const EXTENSION_DIR = path.join(ROOT, "extension");
const CONV_A = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const CONV_B = "11111111-2222-3333-4444-555555555555";
const CONV_C = "33333333-4444-5555-6666-777777777777";
const ORIGIN = "https://chatgpt.com";
const MANIFEST_KEY_ID = "diijmkpljheligcamccifepinpejmngb";

const BROWSERS = {
  brave: [
    "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
    "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"
  ],
  chrome: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"
  ],
  edge: [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ]
};

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] && !process.argv[index + 1].startsWith("--")) {
    return process.argv[index + 1];
  }
  return fallback;
}

const browserName = arg("browser", "brave");
const keepOpen = process.argv.includes("--keep");
const remotePort = Number(arg("port", "9333"));

const results = [];
const artifacts = {};

function record(name, status, detail) {
  results.push({ name, status, detail: detail || "" });
  const line = `[${status}] ${name}${detail ? " — " + detail : ""}`;
  console.log(line);
}

async function check(name, fn) {
  try {
    const detail = await fn();
    record(name, detail === false ? "FAIL" : "PASS", typeof detail === "string" ? detail : "");
  } catch (error) {
    record(name, "FAIL", error.message);
  }
}

/* ---------------------------------------------------------------- server */

function makeCertificate(directory) {
  const keyPath = path.join(directory, "key.pem");
  const certPath = path.join(directory, "cert.pem");
  return new Promise((resolve) => {
    const child = spawn(
      "openssl",
      [
        "req", "-x509", "-newkey", "rsa:2048", "-nodes",
        "-keyout", keyPath, "-out", certPath, "-days", "2",
        "-subj", "/CN=chatgpt.com",
        "-addext", "subjectAltName=DNS:chatgpt.com,DNS:*.chatgpt.com"
      ],
      { stdio: "ignore" }
    );
    child.on("exit", (code) => resolve(code === 0 ? { keyPath, certPath } : null));
    child.on("error", () => resolve(null));
  });
}

function startServer(cert) {
  return new Promise((resolve, reject) => {
    const server = https.createServer(
      { key: fs.readFileSync(cert.keyPath), cert: fs.readFileSync(cert.certPath) },
      (request, response) => {
        if (request.url === "/health") {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ ok: true }));
          return;
        }
        if (request.url === "/favicon.ico") {
          response.writeHead(204);
          response.end();
          return;
        }
        response.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store"
        });
        response.end(render(request.url.split("?")[0]));
      }
    );
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

/* --------------------------------------------------------------- browser */

function launch(browser, profileDir, port, originPort) {
  const args = [
    `--user-data-dir=${profileDir}`,
    `--load-extension=${EXTENSION_DIR}`,
    `--disable-extensions-except=${EXTENSION_DIR}`,
    `--remote-debugging-port=${port}`,
    `--disable-features=DisableLoadExtensionCommandLineSwitch`,
    "--enable-unsafe-extension-debugging",
    `--host-resolver-rules=MAP chatgpt.com 127.0.0.1:${originPort}, EXCLUDE 127.0.0.1`,
    "--ignore-certificate-errors",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--disable-background-networking",
    "--window-size=1200,900",
    "about:blank"
  ];
  const child = spawn(browser, args, { stdio: "ignore", detached: false });
  return child;
}

/* ------------------------------------------------------------- page helpers */

const DEEP_COUNT = `(function () {
  function walk(root, out) {
    if (root.querySelectorAll) {
      for (const node of root.querySelectorAll("button.pill")) out.push(node);
    }
    const all = root.querySelectorAll ? Array.from(root.querySelectorAll("*")) : [];
    for (const node of all) {
      if (node.shadowRoot) walk(node.shadowRoot, out);
    }
    return out;
  }
  return walk(document, []).length;
})()`;

const DEEP_CLICK_FIRST = `(function () {
  function walk(root, out) {
    if (root.querySelectorAll) {
      for (const node of root.querySelectorAll("button.pill")) out.push(node);
    }
    const all = root.querySelectorAll ? Array.from(root.querySelectorAll("*")) : [];
    for (const node of all) {
      if (node.shadowRoot) walk(node.shadowRoot, out);
    }
    return out;
  }
  const buttons = walk(document, []);
  if (!buttons.length) return "NO_BUTTON";
  buttons[0].click();
  return "CLICKED";
})()`;

const PILL_CLICK = `(function () {
  function walk(root, out) {
    if (root.querySelectorAll) {
      for (const node of root.querySelectorAll("button.pill")) out.push(node);
    }
    const all = root.querySelectorAll ? Array.from(root.querySelectorAll("*")) : [];
    for (const node of all) {
      if (node.shadowRoot) walk(node.shadowRoot, out);
    }
    return out;
  }
  const buttons = walk(document, []);
  if (!buttons.length) return "NO_BUTTON";
  buttons[0].click();
  return "CLICKED";
})()`;

const TOAST_TEXT = `(function () {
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

const COMPOSER_TEXT = `(function () {
  const editor = document.getElementById("prompt-textarea");
  return editor ? editor.innerText : "";
})()`;

async function typeInto(cdp, session, selector, value) {
  await cdp.evaluate(
    session,
    `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return false;
      element.focus();
      element.value = ${JSON.stringify(value)};
      element.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`
  );
}

async function popupText(cdp, session, selector) {
  return cdp.evaluate(
    session,
    `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      return element ? element.textContent.trim() : null;
    })()`
  );
}

async function click(cdp, session, selector) {
  return cdp.evaluate(
    session,
    `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return "MISSING";
      element.click();
      return "CLICKED";
    })()`
  );
}

async function waitForText(cdp, session, selector, predicate, timeoutMs, label) {
  const deadline = Date.now() + (timeoutMs || 20000);
  let last = null;
  while (Date.now() < deadline) {
    last = await popupText(cdp, session, selector);
    if (last && predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${label || selector} did not reach expected state (last: ${JSON.stringify(last)})`);
}

async function waitForToast(cdp, session, predicate, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 8000);
  let last = "";
  while (Date.now() < deadline) {
    last = await cdp.evaluate(session, TOAST_TEXT);
    if (last && predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`toast never matched; last toast: ${JSON.stringify(last)}`);
}

async function waitForNewToast(cdp, session, previous, predicate, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 10000);
  let last = "";
  while (Date.now() < deadline) {
    last = await cdp.evaluate(session, TOAST_TEXT);
    if (last && last !== previous && (!predicate || predicate(last))) return last;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`no new toast; previous ${JSON.stringify(previous)}, last ${JSON.stringify(last)}`);
}

/* ------------------------------------------------------------------- main */

async function main() {
  const browserPath = (BROWSERS[browserName] || BROWSERS.brave).find((candidate) =>
    fs.existsSync(candidate)
  );
  if (!browserPath) throw new Error(`${browserName} is not installed`);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cpb-e2e-"));
  const cert = await makeCertificate(tempRoot);
  if (!cert) throw new Error("openssl is required to create the test certificate");
  const server = await startServer(cert);
  const originPort = server.address().port;
  console.log(`fixture server on https://chatgpt.com:${originPort} -> 127.0.0.1`);

  const profileDir = path.join(tempRoot, "profile");
  const browser = launch(browserPath, profileDir, remotePort, originPort);
  let cdp = null;
  let exitCode = 0;

  try {
    cdp = await Cdp.connect(remotePort);
    const info = await cdp.send("Browser.getVersion");
    artifacts.browser = info.product;

    let page = null;
    let extensionId = MANIFEST_KEY_ID;

    async function openPopupViaWorker() {
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        const targets = await cdp.targets();
        const worker = targets.find(
          (target) =>
            target.type === "service_worker" &&
            (target.url || "").startsWith(`chrome-extension://${extensionId}/`)
        );
        if (worker) {
          const sessionId = await cdp.attach(worker.targetId);
          const url = `chrome-extension://${extensionId}/ui/popup.html`;
          await cdp.evaluate(
            sessionId,
            `chrome.tabs.create({ url: ${JSON.stringify(url)}, active: false })`
          );
          const found = await (async () => {
            const until = Date.now() + 15000;
            while (Date.now() < until) {
              const list = await cdp.targets();
              const tab = list.find((target) => target.type === "page" && target.url === url);
              if (tab) return tab;
              await new Promise((resolve) => setTimeout(resolve, 250));
            }
            return null;
          })();
          if (found) {
            const pageSession = await cdp.attach(found.targetId);
            return { targetId: found.targetId, sessionId: pageSession };
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      return null;
    }

    await check("extension is installed and active", async () => {
      const targets = await cdp.targets();
      const prefix = `chrome-extension://${MANIFEST_KEY_ID}/`;
      const loadedTarget = targets.find((target) => (target.url || "").startsWith(prefix));
      if (!loadedTarget) {
        // Chrome stopped honouring --load-extension in 137; load it over CDP.
        // The manifest key fixes the extension id either way.
        const loaded = await cdp.send("Extensions.loadUnpacked", { path: EXTENSION_DIR });
        if (loaded && loaded.id) extensionId = loaded.id;
      }
      artifacts.extensionId = extensionId;
      const target = await cdp.createPage(`chrome-extension://${extensionId}/ui/popup.html`);
      await cdp.send("Page.enable", {}, target.sessionId).catch(() => {});
      // Chrome refuses automation navigation to chrome-extension:// pages, so
      // fall back to opening the popup from the extension's service worker.
      const href = await cdp
        .evaluate(target.sessionId, "location.href")
        .catch(() => "");
      if (String(href).startsWith("chrome-error://")) {
        const viaWorker = await openPopupViaWorker();
        if (!viaWorker) throw new Error("the popup page is blocked and the service worker never started");
        page = viaWorker;
      } else {
        page = target;
      }
      const version = await cdp.waitForExpression(
        page.sessionId,
        `(() => { const el = document.getElementById("version"); return el ? el.textContent : ""; })()`,
        20000,
        "extension popup"
      );
      if (!/^v\d+\.\d+\.\d+/.test(version)) throw new Error(`unexpected popup version: ${version}`);
      artifacts.extensionVersion = version;
      return `popup reports ${version}`;
    });

    if (!page) throw new Error("extension did not load; aborting browser checks");
    const popup = page;

    await check("native host connection (HELLO handshake)", async () => {
      const status = await waitForText(
        cdp,
        popup.sessionId,
        "#bridge-status",
        (text) => text === "Connected" || text === "Offline",
        25000
      );
      if (status !== "Connected") {
        const hint = await popupText(cdp, popup.sessionId, "#error-text");
        throw new Error(`bridge is ${status}: ${hint || "no detail"}`);
      }
      return "Connected";
    });

    await check("PowerShell runtime detection", async () => {
      const status = await popupText(cdp, popup.sessionId, "#ps-status");
      if (!status || status === "—" || status === "Not found") {
        throw new Error(`runtime status: ${status}`);
      }
      return status;
    });

    await check("reset to simulation mode before the run", async () => {
      // Never depend on the machine's previous settings: start from the
      // shipping default so the simulation check is meaningful.
      await cdp.evaluate(
        popup.sessionId,
        `(() => {
          const real = document.getElementById("set-real");
          const sim = document.getElementById("set-simulation");
          if (real.checked) { real.checked = false; real.dispatchEvent(new Event("input", { bubbles: true })); }
          if (!sim.checked) { sim.checked = true; sim.dispatchEvent(new Event("input", { bubbles: true })); }
          document.getElementById("save-settings").click();
          return true;
        })()`
      );
      const mode = await waitForText(
        cdp,
        popup.sessionId,
        "#mode-badge",
        (text) => text === "Simulation",
        15000,
        "simulation mode"
      );
      return mode;
    });

    const conversation = await cdp.createPage(`${ORIGIN}/c/${CONV_A}`);
    await cdp.send("Page.enable", {}, conversation.sessionId);
    await cdp.send("Runtime.enable", {}, conversation.sessionId);
    await cdp.waitForExpression(
      conversation.sessionId,
      `(() => document.readyState === "complete" && !!document.querySelector('[data-message-author-role="assistant"]'))()`,
      20000,
      "conversation page"
    );

    await check("code-block detection adds the Run with Bridge button", async () => {
      const count = await cdp.waitForExpression(
        conversation.sessionId,
        DEEP_COUNT,
        20000,
        "run button"
      );
      if (!count) throw new Error("no Run with Bridge button appeared");
      return `${count} button(s)`;
    });

    const commandA = "Write-Output 'CPB_E2E_A'";

    await check("clicking the button queues the command", async () => {
      const clicked = await cdp.evaluate(conversation.sessionId, PILL_CLICK);
      if (clicked !== "CLICKED") throw new Error(clicked);
      const toast = await waitForToast(cdp, conversation.sessionId, (text) => /Queued/i.test(text));
      return toast;
    });

    await check("approval preview shows command, directory and runtime", async () => {
      const command = await waitForText(
        cdp,
        popup.sessionId,
        "#approval-command",
        (text) => text.length > 0,
        15000
      );
      if (command !== commandA) throw new Error(`preview shows ${JSON.stringify(command)}`);
      const cwd = await popupText(cdp, popup.sessionId, "#approval-cwd");
      const runtime = await popupText(cdp, popup.sessionId, "#approval-runtime");
      const risk = await popupText(cdp, popup.sessionId, "#approval-risk");
      if (!cwd || !runtime || !risk) throw new Error(`incomplete preview: ${cwd} / ${runtime} / ${risk}`);
      return `${command} · ${cwd} · ${runtime} · risk ${risk}`;
    });

    await check("nothing executes before explicit approval", async () => {
      const hidden = await cdp.evaluate(
        popup.sessionId,
        `(() => document.getElementById("result-section").hidden)()`
      );
      if (!hidden) throw new Error("a result section is already visible");
      return "no result before approval";
    });

    await check("simulation mode previews without executing", async () => {
      await click(cdp, popup.sessionId, "#approve");
      const status = await waitForText(
        cdp,
        popup.sessionId,
        "#result-status",
        (text) => text.length > 0,
        20000
      );
      if (!/Simulated/i.test(status)) throw new Error(`status ${status}`);
      const mode = await popupText(cdp, popup.sessionId, "#mode-badge");
      return `${status} · ${mode}`;
    });

    await check("enabling real execution from settings", async () => {
      await cdp.evaluate(
        popup.sessionId,
        `(() => {
          const real = document.getElementById("set-real");
          const sim = document.getElementById("set-simulation");
          if (!real.checked) { real.checked = true; real.dispatchEvent(new Event("input", { bubbles: true })); }
          if (sim.checked) { sim.checked = false; sim.dispatchEvent(new Event("input", { bubbles: true })); }
          document.getElementById("save-settings").click();
          return true;
        })()`
      );
      // The badge is authoritative: it comes from the host's execution mode,
      // whereas the note can still hold the previous "Saved." message.
      const mode = await waitForText(
        cdp,
        popup.sessionId,
        "#mode-badge",
        (text) => /Real execution/i.test(text),
        20000,
        "real execution mode"
      );
      if (!/Real execution/i.test(mode)) throw new Error(`mode badge ${mode}`);
      return mode;
    });

    const marker = `CPB_E2E_${Date.now()}`;
    const realCommand = `Write-Output '${marker}'`;

    await check("real execution of a harmless command", async () => {
      await cdp.evaluate(
        conversation.sessionId,
        `(() => {
          const code = document.querySelector('[data-message-author-role="assistant"] pre code');
          code.textContent = ${JSON.stringify(realCommand)};
          const pre = code.closest("pre");
          pre.removeAttribute("data-cpb-decorated");
          const bar = pre.nextElementSibling;
          if (bar && bar.shadowRoot) bar.remove();
          return code.textContent;
        })()`
      );
      await new Promise((resolve) => setTimeout(resolve, 1800));
      const clicked = await cdp.evaluate(conversation.sessionId, PILL_CLICK);
      if (clicked !== "CLICKED") throw new Error(clicked);
      const toast = await waitForToast(cdp, conversation.sessionId, (text) => /Queued|Already/i.test(text));
      if (!/^Queued/i.test(toast)) throw new Error(`queue rejected: ${toast}`);
      const preview = await waitForText(
        cdp,
        popup.sessionId,
        "#approval-command",
        (text) => text.includes(marker),
        15000
      );
      if (preview !== realCommand) throw new Error(`preview mismatch: ${preview}`);
      await click(cdp, popup.sessionId, "#approve");
      // Wait for this run's own output, not the previous result card.
      await waitForText(
        cdp,
        popup.sessionId,
        "#result-output",
        (text) => text.includes(marker),
        45000,
        "this run's stdout"
      );
      const status = await waitForText(
        cdp,
        popup.sessionId,
        "#result-status",
        (text) => /Completed|Failed|Timed out|Cancelled/.test(text),
        20000
      );
      if (!/Completed/i.test(status)) throw new Error(`status ${status}`);
      const exit = await popupText(cdp, popup.sessionId, "#result-exit");
      if (exit !== "0") throw new Error(`exit code ${exit}`);
      return `${status}, exit ${exit}`;
    });

    await check("structured output capture (stdout, exit, duration)", async () => {
      const output = await popupText(cdp, popup.sessionId, "#result-output");
      const duration = await popupText(cdp, popup.sessionId, "#result-duration");
      if (!output || !output.includes(marker)) throw new Error("stdout missing from result");
      if (!duration || duration === "—") throw new Error("duration missing");
      return `stdout captured (${output.length} chars), duration ${duration}`;
    });

    await check("result insertion into the originating conversation", async () => {
      await click(cdp, popup.sessionId, "#insert");
      const text = await cdp.waitForExpression(
        conversation.sessionId,
        `(() => {
          const editor = document.getElementById("prompt-textarea");
          return editor && editor.innerText.includes(${JSON.stringify(marker)}) ? editor.innerText : "";
        })()`,
        15000,
        "composer insertion"
      );
      if (!text.includes("ChatGPT PowerShell Bridge")) throw new Error("result block not inserted");
      artifacts.inserted = text.slice(0, 400);
      return `inserted ${text.length} chars into the same tab`;
    });

    await check("results are not inserted into another conversation", async () => {
      await cdp.send("Page.navigate", { url: `${ORIGIN}/c/${CONV_B}` }, conversation.sessionId);
      await cdp.waitForExpression(
        conversation.sessionId,
        `(() => document.readyState === "complete" && location.pathname.includes(${JSON.stringify(CONV_B)}))()`,
        20000,
        "conversation B"
      );
      await new Promise((resolve) => setTimeout(resolve, 800));
      const previous = await popupText(cdp, popup.sessionId, "#toast");
      await click(cdp, popup.sessionId, "#insert");
      const detail = await waitForNewToast(cdp, popup.sessionId, previous, null, 12000);
      const composer = await cdp.evaluate(conversation.sessionId, COMPOSER_TEXT);
      if (composer.includes(marker)) throw new Error("result was inserted into the wrong conversation");
      if (!/different conversation/i.test(detail)) throw new Error(`unexpected toast: ${detail}`);
      return detail;
    });

    await check("duplicate execution prevention", async () => {
      await cdp.send("Page.navigate", { url: `${ORIGIN}/c/${CONV_A}` }, conversation.sessionId);
      await cdp.waitForExpression(
        conversation.sessionId,
        `(() => document.readyState === "complete" && !!document.querySelector("button.pill, pre + div"))()`,
        20000,
        "conversation A reload"
      );
      await new Promise((resolve) => setTimeout(resolve, 900));
      await cdp.evaluate(conversation.sessionId, PILL_CLICK);
      const first = await waitForToast(cdp, conversation.sessionId, (text) => text.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await cdp.evaluate(conversation.sessionId, PILL_CLICK);
      const deadline = Date.now() + 8000;
      let second = "";
      while (Date.now() < deadline) {
        second = await cdp.evaluate(conversation.sessionId, TOAST_TEXT);
        if (/Already queued/i.test(second)) break;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      if (!/Already queued/i.test(second)) throw new Error(`second click produced ${JSON.stringify(second)} (first: ${first})`);
      const queued = await popupText(cdp, popup.sessionId, "#queue-count");
      if (!/^1 queued/.test(queued || "")) throw new Error(`queue count ${queued}`);
      return first;
    });

    await check("emergency stop cancels a running command", async () => {
      await cdp.evaluate(conversation.sessionId, `document.getElementById("prompt-textarea").innerText = ""`);
      await click(cdp, popup.sessionId, "#discard");
      await cdp.send("Page.navigate", { url: `${ORIGIN}/c/${CONV_C}` }, conversation.sessionId);
      await cdp.waitForExpression(
        conversation.sessionId,
        `(() => document.readyState === "complete" && !!document.querySelector("button.pill, pre + div"))()`,
        20000,
        "conversation C"
      );
      await new Promise((resolve) => setTimeout(resolve, 900));
      await cdp.evaluate(conversation.sessionId, PILL_CLICK);
      await waitForText(
        cdp,
        popup.sessionId,
        "#approval-command",
        (text) => /Start-Sleep/i.test(text),
        15000
      );
      const previous = await popupText(cdp, popup.sessionId, "#result-status");
      await click(cdp, popup.sessionId, "#approve");
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await click(cdp, popup.sessionId, "#stop");
      const status = await waitForText(
        cdp,
        popup.sessionId,
        "#result-status",
        (text) => text !== previous && /Cancelled|Timed out|Failed/i.test(text),
        30000,
        "cancelled result"
      );
      if (!/Cancelled/i.test(status)) throw new Error(`status ${status}`);
      return status;
    });

    await check("page reload keeps detection working", async () => {
      await cdp.send("Page.navigate", { url: `${ORIGIN}/c/${CONV_A}` }, conversation.sessionId);
      await cdp.waitForExpression(
        conversation.sessionId,
        `(() => document.readyState === "complete" && !!document.querySelector("button.pill, pre + div"))()`,
        20000,
        "page reload"
      );
      const count = await cdp.evaluate(conversation.sessionId, DEEP_COUNT);
      if (!count) throw new Error("no Run button after reload");
      await click(cdp, popup.sessionId, "#refresh");
      const status = await waitForText(
        cdp,
        popup.sessionId,
        "#bridge-status",
        (text) => text === "Connected",
        20000
      );
      return `${count} button(s), bridge ${status}`;
    });

    await check("edited command needs a fresh preview and is not executed", async () => {
      await cdp.evaluate(conversation.sessionId, PILL_CLICK);
      await waitForToast(cdp, conversation.sessionId, (text) => /Queued/i.test(text));
      await waitForText(
        cdp,
        popup.sessionId,
        "#approval-command",
        (text) => text.includes("CPB_E2E_A"),
        15000
      );
      await click(cdp, popup.sessionId, "#edit");
      await typeInto(cdp, popup.sessionId, "#edit-command", "Write-Output 'EDITED_NOT_APPROVED'");
      await click(cdp, popup.sessionId, "#approve");
      const toast = await waitForText(
        cdp,
        popup.sessionId,
        "#toast",
        (text) => /Preview updated|Run again/i.test(text),
        15000
      );
      const preview = await popupText(cdp, popup.sessionId, "#approval-command");
      if (!preview.includes("EDITED_NOT_APPROVED")) throw new Error(`preview not refreshed: ${preview}`);
      const status = await popupText(cdp, popup.sessionId, "#result-status");
      if (status && /Completed/i.test(status)) throw new Error("edited command executed without a second approval");
      if (!/Preview updated/i.test(toast)) throw new Error(`toast ${toast}`);
      return toast;
    });
  } catch (error) {
    record("harness", "FAIL", error.message);
    exitCode = 1;
  } finally {
    // Leave the machine as we found it: simulation mode back on.
    try {
      if (cdp) {
        const targets = await cdp.targets();
        const popupTarget = targets.find((target) => (target.url || "").includes("/ui/popup.html"));
        if (popupTarget) {
          const sessionId = await cdp.attach(popupTarget.targetId);
          await cdp.evaluate(
            sessionId,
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
      try {
        await new Promise((resolve) => setTimeout(resolve, 500));
      } catch {
        /* ignore */
      }
    }
    server.close();
    if (cdp) cdp.close();
    if (!keepOpen) {
      try {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      } catch {
        /* profile may still be locked */
      }
    }
  }

  const failed = results.filter((item) => item.status === "FAIL");
  if (failed.length) exitCode = 1;

  const summary = {
    browser: browserName,
    browserProduct: artifacts.browser || "",
    extensionVersion: artifacts.extensionVersion || "",
    date: new Date().toISOString(),
    results,
    passed: results.filter((item) => item.status === "PASS").length,
    failed: failed.length
  };
  const outDir = path.join(ROOT, "docs", "evidence");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `browser-${browserName}.json`);
  fs.writeFileSync(outFile, JSON.stringify(summary, null, 2) + "\n", "utf8");
  console.log(`\n${summary.passed} passed, ${summary.failed} failed. Evidence: ${outFile}`);
  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
