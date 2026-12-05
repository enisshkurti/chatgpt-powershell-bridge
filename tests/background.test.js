"use strict";

/* Regression tests for extension/background.js.
 *
 * background.js normally runs inside a Manifest V3 service worker. This
 * harness loads the real file into a Node vm context with a minimal Chrome and
 * Native Messaging stub, so the service-worker logic (approval queue, token
 * handling, insertion routing, dedupe) is exercised without a browser.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const EXT_ID = "diijmkpljheligcamccifepinpejmngb";
const ROOT = path.resolve(__dirname, "..");
const CONFIG = {
  simulation_mode: false,
  allow_real_execution: true,
  auto_insert_results: false,
  auto_submit_results: false,
  timeout_seconds: 120,
  max_timeout_seconds: 600,
  max_output_bytes: 262144,
  default_runtime: "auto",
  approved_directories: [],
  approved_directory_count: 0
};

function loadBackground(options) {
  options = options || {};
  const posted = [];
  const storage = new Map();
  const badge = { text: "" };
  const sentToTabs = [];
  const messageListeners = [];
  let connectCalls = 0;

  const runtime = {
    id: EXT_ID,
    lastError: undefined,
    onMessage: { addListener: (fn) => messageListeners.push(fn) },
    onInstalled: { addListener: () => {} },
    onConnect: { addListener: () => {} },
    getManifest: () => ({ version: "1.0.1" }),
    getURL: (rel) => `chrome-extension://${EXT_ID}/${rel}`,
    sendMessage: (message, callback) => {
      if (typeof callback === "function") callback({ status: "OK" });
    },
    connectNative: (name) => {
      connectCalls += 1;
      const listeners = { message: [], disconnect: [] };
      const port = {
        name: name,
        postMessage: (message) => {
          posted.push(message);
          queueMicrotask(() => respond(message));
        },
        onMessage: { addListener: (fn) => listeners.message.push(fn) },
        onDisconnect: { addListener: (fn) => listeners.disconnect.push(fn) },
        disconnect: () => {
          listeners.disconnect.forEach((fn) => fn());
        }
      };
      return port;
    }
  };

  function respond(message) {
    const port = currentPort;
    if (!port) return;
    let payload = null;
    let error = null;
    if (message.action === "HELLO") {
      payload = {
        host_version: "1.0.1",
        protocol: "CPB/1.0",
        execution_mode: "real",
        config: CONFIG,
        runtimes: [{ key: "windows-powershell", label: "Windows PowerShell 5.1 (5.1)", version: "5.1" }],
        pending_approvals: 0,
        active_executions: [],
        session_id: "session-1"
      };
    } else if (message.action === "PREPARE") {
      const command = message.payload && message.payload.command;
      if (typeof command !== "string" || !command.trim()) {
        error = "COMMAND_REQUIRED";
      } else {
        payload = {
          prepared: {
            approval_id: "approval-" + posted.length,
            token: "token-" + posted.length,
            command: command,
            command_hash: "hash-" + posted.length,
            cwd: (message.payload && message.payload.cwd) || "C:\\work",
            runtime: "windows-powershell",
            risk: { level: "low", categories: [], reasons: ["test"] },
            expires_at: 0
          },
          runtime_label: "Windows PowerShell 5.1 (5.1)",
          execution_mode: "real",
          requires_approval: true
        };
      }
    } else if (message.action === "EXECUTE") {
      const body = message.payload || {};
      if (body.confirm !== true || !body.approval_id || !body.token || !body.command_hash) {
        error = "CONFIRMATION_REQUIRED";
      } else if (options.executeSimulated) {
        payload = {
          execution: {
            execution_id: "exec-sim",
            status: "SIMULATED",
            simulation: true,
            executed: false,
            command: "Get-Date",
            stdout: "",
            stderr: "",
            exit_code: null,
            duration_ms: 0,
            cwd: "C:\\work"
          },
          execution_mode: "simulation"
        };
      } else {
        payload = { execution_id: "exec-1", status: "STARTED", execution_mode: "real", can_cancel: true };
      }
    } else if (message.action === "STOP_ALL") {
      payload = { stopped: 1, approvals_cleared: 1 };
    } else if (message.action === "CLEAR_HISTORY") {
      payload = { cleared: true };
    } else if (message.action === "SET_CONFIG") {
      payload = { config: Object.assign({}, CONFIG, message.payload.settings || {}), execution_mode: "real" };
    } else if (message.action === "PING") {
      payload = { host_version: "1.0.1" };
    } else if (message.action === "CANCEL") {
      payload = { cancelled: true, execution_id: message.payload.execution_id };
    } else {
      error = "UNKNOWN_ACTION";
    }

    const frame = error
      ? { protocol: "CPB/1.0", type: "response", request_id: message.request_id, ok: false, error: { code: error } }
      : { protocol: "CPB/1.0", type: "response", request_id: message.request_id, ok: true, payload: payload };
    port.onMessage.addListener && null;
    listeners.message.forEach((fn) => fn(frame));
  }

  let listeners = { message: [], disconnect: [] };
  let currentPort = null;
  const originalConnectNative = runtime.connectNative;
  runtime.connectNative = (name) => {
    const port = originalConnectNative(name);
    currentPort = port;
    listeners = {
      message: [],
      disconnect: []
    };
    const wrapped = {
      name: port.name,
      postMessage: port.postMessage,
      disconnect: port.disconnect,
      onMessage: { addListener: (fn) => (listeners.message.push(fn), port.onMessage.addListener(fn)) },
      onDisconnect: { addListener: (fn) => (listeners.disconnect.push(fn), port.onDisconnect.addListener(fn)) }
    };
    currentPort = wrapped;
    return wrapped;
  };

  const chrome = {
    runtime,
    storage: {
      local: {
        get: async (key) => (storage.has(key) ? { [key]: storage.get(key) } : {}),
        set: async (values) => {
          for (const [key, value] of Object.entries(values)) storage.set(key, value);
        }
      }
    },
    action: {
      setBadgeText: ({ text }) => {
        badge.text = text;
      },
      setBadgeBackgroundColor: () => {}
    },
    tabs: {
      query: async () => [{ id: 7, url: "https://chatgpt.com/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }],
      sendMessage: async (tabId, message) => {
        sentToTabs.push({ tabId, message });
        return { status: options.insertStatus || "INSERTED" };
      }
    }
  };

  const context = vm.createContext({
    chrome,
    console: { info: () => {}, warn: () => {}, error: () => {} },
    crypto: { randomUUID: () => require("node:crypto").randomUUID() },
    setTimeout,
    clearTimeout,
    setInterval: (fn) => 0,
    clearInterval: () => {},
    queueMicrotask,
    URL,
    Map,
    Set,
    Promise,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error,
    JSON,
    Math,
    globalThis: null
  });
  context.self = context;
  context.globalThis = context;

  const protocolSource = fs.readFileSync(path.join(ROOT, "extension", "protocol.js"), "utf8");
  vm.runInContext(protocolSource, context, { filename: "protocol.js" });
  context.CPBProtocol = context.CPBProtocol;

  const backgroundSource = fs.readFileSync(path.join(ROOT, "extension", "background.js"), "utf8");
  const wrapped = backgroundSource.replace('importScripts("protocol.js");', "");
  vm.runInContext(wrapped, context, { filename: "background.js" });

  function call(message, sender) {
    return new Promise((resolve) => {
      let answered = false;
      const sendResponse = (response) => {
        answered = true;
        resolve(response);
      };
      for (const listener of messageListeners) {
        listener(message, sender || popupSender(), sendResponse);
      }
      setTimeout(() => {
        if (!answered) resolve(undefined);
      }, 1500);
    });
  }

  const popupSender = () => ({ id: EXT_ID, url: `chrome-extension://${EXT_ID}/ui/popup.html` });
  const contentSender = (url) => ({
    id: EXT_ID,
    tab: { id: 42, url: url || "https://chatgpt.com/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" },
    url: url || "https://chatgpt.com/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    frameId: 0
  });

  function emit(frame) {
    for (const listener of listeners.message) listener(frame);
  }

  return {
    call,
    emit,
    popupSender,
    contentSender,
    posted,
    storage,
    badge,
    sentToTabs,
    get connectCalls() {
      return connectCalls;
    },
    config: CONFIG
  };
}

const CONTENT_URL = "https://chatgpt.com/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

test("PREPARE carries the queued command text", async () => {
  const bg = loadBackground();
  const response = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1", conversationId: "c1" },
    bg.contentSender(CONTENT_URL)
  );
  assert.equal(response.status, "QUEUED", JSON.stringify(response));
  const prepare = bg.posted.find((message) => message.action === "PREPARE");
  assert.ok(prepare, "PREPARE must reach the native host");
  assert.equal(prepare.payload.command, "Get-Date");
  assert.equal(response.item.ready, true);
  assert.equal(response.item.error, null);
});

test("a command that fails to prepare is reported, not silently queued", async () => {
  const bg = loadBackground();
  // Empty command must be rejected locally rather than queued.
  const response = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "   " },
    bg.contentSender(CONTENT_URL)
  );
  assert.equal(response.status, "EMPTY");
  assert.equal(bg.posted.filter((message) => message.action === "PREPARE").length, 0);
});

test("content messages from a non-ChatGPT frame are rejected", async () => {
  const bg = loadBackground();
  const response = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date" },
    bg.contentSender("https://evil.example/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")
  );
  assert.equal(response.status, "REJECTED");
});

test("duplicate candidates are collapsed", async () => {
  const bg = loadBackground();
  const message = { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" };
  const first = await bg.call(message, bg.contentSender(CONTENT_URL));
  const second = await bg.call(message, bg.contentSender(CONTENT_URL));
  assert.equal(first.status, "QUEUED");
  assert.equal(second.status, "DUPLICATE");
  assert.equal(bg.posted.filter((entry) => entry.action === "PREPARE").length, 1);
});

test("approving an unedited command redeems the prepared approval once", async () => {
  const bg = loadBackground();
  const queued = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" },
    bg.contentSender(CONTENT_URL)
  );
  const response = await bg.call({ action: "APPROVE", id: queued.item.id }, bg.popupSender());
  assert.equal(response.status, "OK", JSON.stringify(response));
  const execute = bg.posted.filter((message) => message.action === "EXECUTE");
  assert.equal(execute.length, 1);
  assert.equal(execute[0].payload.confirm, true);
  assert.equal(execute[0].payload.approval_id, "approval-2");
  assert.equal(execute[0].payload.token, "token-2");
  assert.equal(execute[0].payload.command_hash, "hash-2");
});

test("an edited command requires a fresh preview before it can run", async () => {
  const bg = loadBackground();
  const queued = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" },
    bg.contentSender(CONTENT_URL)
  );
  const first = await bg.call(
    { action: "APPROVE", id: queued.item.id, command: "Get-Location" },
    bg.popupSender()
  );
  assert.equal(first.status, "PREVIEW_UPDATED", JSON.stringify(first));
  assert.equal(bg.posted.filter((message) => message.action === "EXECUTE").length, 0);
  assert.equal(first.state.pending[0].command, "Get-Location");

  const second = await bg.call({ action: "APPROVE", id: queued.item.id }, bg.popupSender());
  assert.equal(second.status, "OK");
  const prepare = bg.posted.filter((message) => message.action === "PREPARE").pop();
  assert.equal(prepare.payload.command, "Get-Location");
  assert.equal(bg.posted.filter((message) => message.action === "EXECUTE").length, 1);
});

test("approval tokens are not written to extension storage", async () => {
  const bg = loadBackground();
  await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" },
    bg.contentSender(CONTENT_URL)
  );
  await new Promise((resolve) => setTimeout(resolve, 120));
  const stored = bg.storage.get("cpb.ui.v1");
  assert.ok(stored, "state should be persisted");
  const serialized = JSON.stringify(stored);
  assert.equal(serialized.includes("token-"), false, "no approval token at rest");
  assert.equal(serialized.includes("hash-"), false, "no approval hash at rest");
  assert.equal(stored.pending.length, 1);
  assert.equal(stored.pending[0].command, "Get-Date");
});

test("a result only goes to the tab and conversation that produced it", async () => {
  const bg = loadBackground();
  const queued = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" },
    bg.contentSender(CONTENT_URL)
  );
  await bg.call({ action: "APPROVE", id: queued.item.id }, bg.popupSender());
  // The popup asked to insert a result the background does not know about.
  const missing = await bg.call({ action: "INSERT_RESULT", executionId: "does-not-exist" }, bg.popupSender());
  assert.equal(missing.status, "ERROR");
  assert.match(missing.detail, /no longer available/);
  assert.equal(bg.sentToTabs.length, 0);
});

test("unknown executions are never substituted with the last result", async () => {
  const bg = loadBackground({ executeSimulated: true });
  const queued = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" },
    bg.contentSender(CONTENT_URL)
  );
  await bg.call({ action: "APPROVE", id: queued.item.id }, bg.popupSender());
  const response = await bg.call({ action: "INSERT_RESULT", executionId: "nope" }, bg.popupSender());
  assert.equal(response.status, "ERROR");
  assert.equal(bg.sentToTabs.length, 0, "the last result must never be substituted");
});

test("a finished execution is inserted into its originating tab and conversation", async () => {
  const bg = loadBackground();
  const queued = await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" },
    bg.contentSender(CONTENT_URL)
  );
  await bg.call({ action: "APPROVE", id: queued.item.id }, bg.popupSender());
  bg.emit({
    protocol: "CPB/1.0",
    type: "event",
    event: "EXEC_FINISHED",
    request_id: "x",
    payload: {
      execution: {
        execution_id: "exec-1",
        status: "COMPLETED",
        exit_code: 0,
        command: "Get-Date",
        cwd: "C:\\work",
        duration_ms: 12,
        stdout: "Friday",
        stderr: "",
        truncated: false,
        redaction: { count: 0, categories: [], sensitive: false }
      }
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const inserted = await bg.call({ action: "INSERT_RESULT", executionId: "exec-1" }, bg.popupSender());
  assert.equal(inserted.status, "OK", JSON.stringify(inserted));
  assert.equal(inserted.insertion, "INSERTED");
  assert.equal(bg.sentToTabs.length, 1);
  assert.equal(bg.sentToTabs[0].tabId, 42);
  assert.equal(bg.sentToTabs[0].message.conversationId, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  assert.match(bg.sentToTabs[0].message.text, /Friday/);
});

test("emergency stop clears queued approvals locally", async () => {
  const bg = loadBackground();
  await bg.call(
    { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" },
    bg.contentSender(CONTENT_URL)
  );
  const response = await bg.call({ action: "STOP_ALL" }, bg.popupSender());
  assert.equal(response.status, "OK");
  assert.equal(response.state.pending.length, 0);
  assert.equal(bg.posted.filter((message) => message.action === "STOP_ALL").length, 1);
});

test("the same block can be queued again once it is no longer pending", async () => {
  const bg = loadBackground();
  const message = { source: "cpb-content", action: "CANDIDATE", command: "Get-Date", sourceKey: "m:1" };
  const first = await bg.call(message, bg.contentSender(CONTENT_URL));
  assert.equal(first.status, "QUEUED");
  await bg.call({ action: "APPROVE", id: first.item.id }, bg.popupSender());
  // The short anti-double-click window must not block a deliberate re-run.
  await new Promise((resolve) => setTimeout(resolve, 1600));
  const second = await bg.call(message, bg.contentSender(CONTENT_URL));
  assert.equal(second.status, "QUEUED");
});

test("popup actions are rejected when the sender is not the popup", async () => {
  const bg = loadBackground();
  const response = await bg.call({ action: "GET_UI_STATE" }, bg.contentSender(CONTENT_URL));
  assert.equal(response, undefined);
});
