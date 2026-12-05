"use strict";

/* ChatGPT PowerShell Bridge - background service worker.
 *
 * The service worker owns the Native Messaging connection, the approval queue
 * and the execution history. It never executes a command on its own: the popup
 * asks for an explicit approval, and the host issues a single-use token bound
 * to the exact command, directory and runtime shown in that popup.
 */

importScripts("protocol.js");

const P = self.CPBProtocol;
const STORAGE_KEY = "cpb.ui.v1";
const PENDING_LIMIT = 20;
const HISTORY_LIMIT = 25;
// Short guard against double clicks and duplicated page messages. A command
// that is still queued is rejected separately, so re-running the same block
// after it finished stays possible.
const DEDUPE_WINDOW_MS = 1500;
const HEARTBEAT_MS = 20000;

let port = null;
let inflight = new Map();
let heartbeat = null;
let connecting = null;
let lastConnectAttempt = 0;
let recentCandidates = new Map();

const state = {
  connected: false,
  hello: null,
  error: null,
  pending: [],
  history: [],
  active: {},
  lastResult: null
};

const ready = restoreState();

/* ------------------------------------------------------------ persistence */

async function restoreState() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    const data = stored[STORAGE_KEY];
    if (data && typeof data === "object") {
      if (Array.isArray(data.pending)) state.pending = data.pending.slice(0, PENDING_LIMIT);
      if (Array.isArray(data.history)) state.history = data.history.slice(0, HISTORY_LIMIT);
      if (Array.isArray(data.recent)) {
        recentCandidates = new Map(data.recent.slice(-100));
      }
      if (data.lastResult) state.lastResult = data.lastResult;
    }
  } catch (error) {
    console.warn("[CPB] could not restore state", error);
  }
  updateBadge();
}

let persistTimer = null;
function persist() {
  if (persistTimer) return;
  persistTimer = setTimeout(async () => {
    persistTimer = null;
    // Approval tokens are single-use and must never be written to disk. A
    // restored item is re-prepared (and re-previewed) before it can run.
    const pending = state.pending.map((item) => {
      const copy = Object.assign({}, item);
      delete copy.prepared;
      delete copy.edited;
      return copy;
    });
    const payload = {
      pending: pending,
      history: state.history.slice(0, HISTORY_LIMIT),
      recent: Array.from(recentCandidates.entries()).slice(-100),
      lastResult: state.lastResult
    };
    try {
      await chrome.storage.local.set({ [STORAGE_KEY]: payload });
    } catch (error) {
      console.warn("[CPB] could not persist state", error);
    }
  }, 50);
}

/* ---------------------------------------------------------------- natives */

function notify() {
  updateBadge();
  persist();
  refreshActivity();
  try {
    chrome.runtime.sendMessage({ source: "cpb-bg", action: "STATE_CHANGED" }, () => {
      void chrome.runtime.lastError;
    });
  } catch (error) {
    /* no popup open */
  }
}

function updateBadge() {
  const count = state.pending.length;
  try {
    chrome.action.setBadgeText({ text: count ? String(count) : "" });
    chrome.action.setBadgeBackgroundColor({ color: "#b45309" });
  } catch (error) {
    /* action may be unavailable in tests */
  }
}

function refreshActivity() {
  const busy = state.pending.length > 0 || Object.keys(state.active).length > 0;
  if (busy && !heartbeat) {
    heartbeat = setInterval(() => {
      request("PING", {}, 8000).catch(() => handleDisconnect("Native host stopped responding"));
    }, HEARTBEAT_MS);
  } else if (!busy && heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}

function request(action, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!port) {
      reject(new Error("NOT_CONNECTED"));
      return;
    }
    const requestId = crypto.randomUUID();
    const timer = setTimeout(() => {
      inflight.delete(requestId);
      reject(new Error("TIMEOUT"));
    }, timeoutMs || 20000);
    inflight.set(requestId, { resolve, reject, timer });
    try {
      port.postMessage({
        protocol: P.PROTOCOL,
        action: action,
        request_id: requestId,
        payload: payload || {}
      });
    } catch (error) {
      clearTimeout(timer);
      inflight.delete(requestId);
      reject(error);
    }
  });
}

function connect(force) {
  if (port && state.connected) return Promise.resolve(state.hello);
  if (connecting) return connecting;
  const now = Date.now();
  if (!force && now - lastConnectAttempt < 1500) {
    return Promise.reject(new Error("CONNECT_THROTTLED"));
  }
  lastConnectAttempt = now;

  connecting = new Promise((resolve, reject) => {
    let created;
    try {
      created = chrome.runtime.connectNative(P.HOST_NAME);
    } catch (error) {
      state.error = "The native host could not be started.";
      reject(error);
      return;
    }
    port = created;
    port.onMessage.addListener(handleNativeMessage);
    port.onDisconnect.addListener(() => {
      const message = chrome.runtime.lastError && chrome.runtime.lastError.message;
      handleDisconnect(message);
    });

    request("HELLO", { client_version: chrome.runtime.getManifest().version }, 8000)
      .then((payload) => {
        state.connected = true;
        state.hello = payload;
        state.error = null;
        resolve(payload);
        notify();
      })
      .catch((error) => {
        state.error =
          "Bridge not reachable. Install or repair the native host, then press Reconnect.";
        try {
          port.disconnect();
        } catch (disconnectError) {
          /* already gone */
        }
        reject(error);
        notify();
      });
  }).finally(() => {
    connecting = null;
  });

  return connecting;
}

function handleNativeMessage(message) {
  if (!message || message.protocol !== P.PROTOCOL) return;

  if (message.type === "response") {
    const entry = inflight.get(message.request_id);
    if (!entry) return;
    inflight.delete(message.request_id);
    clearTimeout(entry.timer);
    if (message.ok) {
      entry.resolve(message.payload || {});
    } else {
      const error = new Error((message.error && message.error.code) || "HOST_ERROR");
      error.code = (message.error && message.error.code) || "HOST_ERROR";
      error.detail = (message.error && message.error.detail) || "";
      entry.reject(error);
    }
    return;
  }

  if (message.type === "event" && message.event === "EXEC_FINISHED") {
    const execution = message.payload && message.payload.execution;
    if (execution) finishExecution(execution);
  }
}

function handleDisconnect(reason) {
  port = null;
  state.connected = false;
  state.hello = null;
  state.error = reason || "Native host disconnected.";
  for (const entry of inflight.values()) {
    clearTimeout(entry.timer);
    entry.reject(new Error("DISCONNECTED"));
  }
  inflight = new Map();
  notify();
}

async function ensureConnection() {
  if (state.connected && state.hello) return state.hello;
  try {
    return await connect(false);
  } catch (error) {
    if (error.message === "CONNECT_THROTTLED") return null;
    return null;
  }
}

/* --------------------------------------------------------------- approval */

async function prepareItem(item, command, cwd) {
  const hello = await ensureConnection();
  if (!hello) throw new Error("NOT_CONNECTED");
  const text = typeof command === "string" ? command : item.command;
  const payload = await request("PREPARE", {
    command: text,
    cwd: cwd || item.cwd || undefined,
    runtime: item.runtime || "auto"
  });
  item.prepared = payload.prepared;
  item.risk = payload.prepared.risk;
  item.runtimeLabel = payload.runtime_label;
  item.executionMode = payload.execution_mode;
  item.cwd = payload.prepared.cwd;
  item.error = null;
  item.preparedAt = Date.now();
  return item;
}

function publicItem(item) {
  return {
    id: item.id,
    command: item.command,
    cwd: item.cwd,
    runtimeLabel: item.runtimeLabel || null,
    risk: item.risk || null,
    executionMode: item.executionMode || null,
    preparedAt: item.preparedAt || null,
    pageUrl: item.pageUrl,
    conversationId: item.conversationId,
    error: item.error || null,
    ready: Boolean(item.prepared)
  };
}

function publicState() {
  const config = (state.hello && state.hello.config) || null;
  return {
    connected: state.connected,
    error: state.error,
    hostVersion: state.hello ? state.hello.host_version : null,
    executionMode: state.hello ? state.hello.execution_mode : null,
    runtimes: (state.hello && state.hello.runtimes) || [],
    config: config,
    pending: state.pending.map(publicItem),
    history: state.history.slice(0, HISTORY_LIMIT),
    active: Object.keys(state.active),
    lastResult: state.lastResult
  };
}

async function addCandidate(message, sender) {
  const command = P.normalizeCommand(message.command).slice(0, P.MAX_COMMAND_CHARS);
  if (!command) return { status: "EMPTY" };
  if (!sender.tab || !Number.isInteger(sender.tab.id)) return { status: "REJECTED" };

  const conversationId =
    P.conversationIdFromUrl(sender.url || sender.tab.url || "") || "";
  const dedupeKey = [
    sender.tab.id,
    conversationId,
    typeof message.sourceKey === "string" ? message.sourceKey : P.commandFingerprint(command)
  ].join(":");

  for (const item of state.pending) {
    if (item.dedupeKey === dedupeKey) return { status: "DUPLICATE" };
  }
  const seenAt = recentCandidates.get(dedupeKey);
  if (seenAt && Date.now() - seenAt < DEDUPE_WINDOW_MS) return { status: "DUPLICATE" };
  recentCandidates.set(dedupeKey, Date.now());
  if (recentCandidates.size > 200) {
    const oldest = Array.from(recentCandidates.entries()).slice(0, 100);
    for (const [key] of oldest) recentCandidates.delete(key);
  }

  const item = {
    id: crypto.randomUUID(),
    dedupeKey: dedupeKey,
    command: command,
    cwd: "",
    runtime: "auto",
    tabId: sender.tab.id,
    conversationId: conversationId,
    pageUrl: sender.url || sender.tab.url || "",
    createdAt: Date.now(),
    prepared: null,
    risk: null,
    error: null
  };
  state.pending.unshift(item);
  state.pending = state.pending.slice(0, PENDING_LIMIT);

  try {
    await prepareItem(item);
  } catch (error) {
    item.error =
      error.code === "NOT_CONNECTED"
        ? "Bridge not connected. Start the native host, then press Refresh."
        : describeError(error);
  }
  notify();
  return { status: "QUEUED", item: publicItem(item) };
}

function describeError(error) {
  if (!error) return "Unknown error";
  const code = error.code || error.message;
  const map = {
    NO_RUNTIME_AVAILABLE: "No PowerShell runtime was found on this computer.",
    RESULT_NOT_FOUND: "That result is no longer available. Run the command again.",
    NO_CHATGPT_TAB: "Open the ChatGPT conversation that produced this result.",
    CONVERSATION_MISMATCH: "This tab now shows a different conversation.",
    COMPOSER_NOT_FOUND: "The ChatGPT message box could not be found.",
    DIRECTORY_NOT_FOUND: "The working directory does not exist.",
    DIRECTORY_NOT_APPROVED: "That directory is outside your approved directories.",
    APPROVAL_NOT_FOUND: "This approval expired. Review the command again.",
    APPROVAL_TOKEN_INVALID: "This approval is no longer valid.",
    APPROVAL_BINDING_MISMATCH: "The command changed after approval and was blocked.",
    CONFIRMATION_REQUIRED: "Confirmation is required.",
    NOT_CONNECTED: "Bridge not connected.",
    DISCONNECTED: "The bridge disconnected.",
    TIMEOUT: "The bridge did not answer in time.",
    INVALID_DIRECTORY: "That working directory is not valid.",
    SESSION_NOT_ESTABLISHED: "Reconnect to the bridge and try again."
  };
  return map[code] || String(code);
}

async function approve(id, changes) {
  const item = state.pending.find((entry) => entry.id === id);
  if (!item) throw new Error("APPROVAL_NOT_FOUND");

  if (changes && typeof changes.command === "string") {
    const next = P.normalizeCommand(changes.command);
    if (!next) throw new Error("COMMAND_REQUIRED");
    if (next !== item.command) {
      item.command = next;
      item.prepared = null;
      item.edited = true;
    }
  }
  if (changes && typeof changes.cwd === "string" && changes.cwd.trim() !== item.cwd) {
    item.cwd = changes.cwd.trim();
    item.prepared = null;
    item.edited = true;
  }

  if (!item.prepared) {
    await prepareItem(item);
    notify();
    // An edited command must be re-previewed: the user has not yet seen the
    // risk assessment and directory for the text they typed.
    if (item.edited) {
      item.edited = false;
      return { status: "PREVIEW_UPDATED", item: publicItem(item), state: publicState() };
    }
  }

  const prepared = item.prepared;
  const execute = () =>
    request("EXECUTE", {
      confirm: true,
      approval_id: prepared.approval_id,
      token: prepared.token,
      command_hash: prepared.command_hash
    });

  let payload;
  try {
    payload = await execute();
  } catch (error) {
    if (
      error.code === "APPROVAL_NOT_FOUND" ||
      error.code === "APPROVAL_EXPIRED" ||
      error.code === "APPROVAL_TOKEN_INVALID"
    ) {
      await prepareItem(item);
      payload = await execute();
    } else {
      throw error;
    }
  }

  state.pending = state.pending.filter((entry) => entry.id !== id);

  if (payload.execution) {
    finishExecution(payload.execution, item);
  } else if (payload.execution_id) {
    state.active[payload.execution_id] = {
      tabId: item.tabId,
      conversationId: item.conversationId
    };
  }
  notify();
  return { status: "STARTED", executionId: payload.execution_id || null };
}

function finishExecution(execution, origin) {
  const active = state.active[execution.execution_id] || origin || {};
  delete state.active[execution.execution_id];

  const entry = Object.assign({}, execution, {
    _tabId: Number.isInteger(active.tabId) ? active.tabId : null,
    _conversationId: active.conversationId || null,
    _finishedAt: Date.now()
  });
  entry.stdout = String(entry.stdout || "").slice(0, 20000);
  entry.stderr = String(entry.stderr || "").slice(0, 20000);

  state.history.unshift(entry);
  state.history = state.history.slice(0, HISTORY_LIMIT);
  state.lastResult = entry;

  const config = (state.hello && state.hello.config) || {};
  const sensitive = Boolean(entry.sensitive || (entry.redaction && entry.redaction.sensitive));
  if (config.auto_insert_results && !sensitive && !entry.simulation) {
    insertResult(entry.execution_id, Boolean(config.auto_submit_results)).catch(() => {});
  }
  notify();
}

async function findTabForConversation(conversationId) {
  // Only an exact conversation match is acceptable: falling back to "any
  // ChatGPT tab" would paste a result into an unrelated conversation.
  if (!conversationId) return null;
  try {
    const tabs = await chrome.tabs.query({ url: "https://chatgpt.com/*" });
    const match = tabs.find((tab) => (tab.url || "").includes("/c/" + conversationId));
    return match ? match.id : null;
  } catch (error) {
    return null;
  }
}

async function insertResult(executionId, submit) {
  const entry = state.history.find((item) => item.execution_id === executionId);
  if (!entry) throw new Error("RESULT_NOT_FOUND");
  if (entry.sensitive || (entry.redaction && entry.redaction.sensitive)) {
    if (submit) throw new Error("SENSITIVE_OUTPUT_HELD");
  }

  const text = P.formatResultForChat(entry);
  let tabId = entry._tabId;
  if (!Number.isInteger(tabId)) {
    tabId = await findTabForConversation(entry._conversationId);
  }
  if (!Number.isInteger(tabId)) throw new Error("NO_CHATGPT_TAB");
  if (!entry._conversationId && !Number.isInteger(entry._tabId)) throw new Error("NO_CHATGPT_TAB");

  const response = await chrome.tabs.sendMessage(tabId, {
    source: "cpb-bg",
    action: "INSERT_RESULT",
    text: text,
    submit: submit === true && !entry.sensitive,
    conversationId: entry._conversationId || null
  });
  if (!response || response.status !== "INSERTED") {
    throw new Error(response && response.status ? response.status : "INSERT_FAILED");
  }
  return { status: "INSERTED" };
}

/* ----------------------------------------------------------- message router */

const POPUP_ACTIONS = new Set([
  "GET_UI_STATE",
  "RECONNECT",
  "DISCARD",
  "CANCEL",
  "STOP_ALL",
  "CLEAR_HISTORY",
  "SET_SETTINGS",
  "INSERT_RESULT",
  "APPROVE",
  "PREPARE_PENDING",
  "REFRESH"
]);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;
  if (sender.id !== chrome.runtime.id) return false;

  // The approval UI is trusted by URL: only an extension page can present it.
  // It may run as the toolbar popup (no tab) or in a tab when the user opens
  // the popup page directly.
  const isPopup = sender.url === chrome.runtime.getURL("ui/popup.html");
  const isContent =
    Boolean(sender.tab) &&
    sender.frameId === 0 &&
    typeof sender.url === "string" &&
    sender.url.indexOf("https://chatgpt.com/") === 0;

  if (message.source === "cpb-content" && message.action === "CANDIDATE") {
    if (!isContent) {
      sendResponse({ status: "REJECTED" });
      return false;
    }
    ready
      .then(() => addCandidate(message, sender))
      .then(sendResponse)
      .catch((error) => sendResponse({ status: "ERROR", detail: describeError(error) }));
    return true;
  }

  if (!isPopup || !POPUP_ACTIONS.has(message.action)) {
    return false;
  }

  handlePopup(message)
    .then(sendResponse)
    .catch((error) =>
      sendResponse({ status: "ERROR", code: error.code || null, detail: describeError(error) })
    );
  return true;
});

async function handlePopup(message) {
  await ready;
  const action = message.action;

  if (action === "GET_UI_STATE") {
    await ensureConnection();
    return { status: "OK", state: publicState() };
  }

  if (action === "RECONNECT" || action === "REFRESH") {
    if (port) {
      try {
        port.disconnect();
      } catch (error) {
        /* ignore */
      }
      handleDisconnect("Reconnecting…");
    }
    try {
      await connect(true);
    } catch (error) {
      return { status: "ERROR", detail: describeError(error) };
    }
    for (const item of state.pending) {
      if (!item.prepared) {
        try {
          await prepareItem(item);
        } catch (error) {
          item.error = describeError(error);
        }
      }
    }
    notify();
    return { status: "OK", state: publicState() };
  }

  if (action === "APPROVE") {
    if (typeof message.id !== "string") throw new Error("INVALID_REQUEST");
    const result = await approve(message.id, {
      command: message.command,
      cwd: message.cwd
    });
    return {
      // An edited command is re-previewed instead of executed, so the user can
      // see the new command, directory and risk before approving it.
      status: result.status === "PREVIEW_UPDATED" ? "PREVIEW_UPDATED" : "OK",
      executionId: result.executionId || null,
      state: publicState()
    };
  }

  if (action === "PREPARE_PENDING") {
    const item = state.pending.find((entry) => entry.id === message.id);
    if (!item) return { status: "ERROR", detail: "That approval is no longer queued." };
    if (typeof message.command === "string") {
      const next = P.normalizeCommand(message.command);
      if (!next) return { status: "ERROR", detail: "Enter a command first." };
      item.command = next;
    }
    if (typeof message.cwd === "string") item.cwd = message.cwd.trim();
    item.prepared = null;
    try {
      await prepareItem(item);
    } catch (error) {
      item.error = describeError(error);
      notify();
      return { status: "ERROR", detail: item.error, state: publicState() };
    }
    notify();
    return { status: "OK", state: publicState() };
  }

  if (action === "DISCARD") {
    state.pending = state.pending.filter((item) => item.id !== message.id);
    notify();
    return { status: "OK", state: publicState() };
  }

  if (action === "CANCEL") {
    await request("CANCEL", { execution_id: message.executionId });
    return { status: "OK" };
  }

  if (action === "STOP_ALL") {
    if (port) {
      try {
        await request("STOP_ALL", {}, 8000);
      } catch (error) {
        /* host may be gone; still reset local state */
      }
    }
    state.active = {};
    state.pending = [];
    notify();
    return { status: "OK", state: publicState() };
  }

  if (action === "CLEAR_HISTORY") {
    try {
      await request("CLEAR_HISTORY", { confirm: true }, 8000);
    } catch (error) {
      /* local clear still applies */
    }
    state.history = [];
    state.lastResult = null;
    notify();
    return { status: "OK", state: publicState() };
  }

  if (action === "SET_SETTINGS") {
    const settings = message.settings || {};
    const payload = await request("SET_CONFIG", { settings: settings, confirm: true });
    if (state.hello) {
      state.hello.config = payload.config;
      state.hello.execution_mode = payload.execution_mode;
    }
    notify();
    return { status: "OK", state: publicState() };
  }

  if (action === "INSERT_RESULT") {
    const insertion = await insertResult(message.executionId, message.submit === true);
    return { status: "OK", insertion: insertion.status };
  }

  return { status: "UNKNOWN_ACTION" };
}

chrome.runtime.onInstalled.addListener(() => {
  updateBadge();
});

console.info("[CPB] service worker ready");
