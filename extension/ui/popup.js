"use strict";

/* ChatGPT PowerShell Bridge - popup controller. */

const $ = (id) => document.getElementById(id);
const P = window.CPBProtocol;

let state = null;
let settingsDirty = false;
let busy = false;
let inspected = null;

function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ status: "ERROR", detail: chrome.runtime.lastError.message });
        return;
      }
      resolve(response || { status: "ERROR", detail: "No response" });
    });
  });
}

function toast(text) {
  const element = $("toast");
  element.textContent = text;
  element.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    element.hidden = true;
  }, 3600);
}

function riskClass(level) {
  if (level === "critical" || level === "high") return "bad";
  if (level === "moderate") return "warn";
  return "ok";
}

function modeBadge(mode) {
  if (mode === "real") return { text: "Real execution", className: "bad" };
  if (mode === "locked") return { text: "Execution locked", className: "warn" };
  return { text: "Simulation", className: "ok" };
}

function shortRuntime(label) {
  if (!label) return "—";
  const match = label.match(/(\d+\.\d+(?:\.\d+)?)/);
  if (!match) return label;
  return /pwsh|7\+/i.test(label) ? `7 (${match[1]})` : match[1];
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function setBusy(value) {
  busy = value;
  for (const id of ["approve", "edit", "discard", "stop", "clear-history", "insert", "insert-send", "reconnect", "refresh"]) {
    const element = $(id);
    if (element) element.disabled = value;
  }
  if (!value && state) render();
}

/* ------------------------------------------------------------------ state */

async function refresh(showBusy) {
  if (busy) return;
  if (showBusy) setBusy(true);
  const response = await send({ action: "GET_UI_STATE" });
  if (showBusy) setBusy(false);
  if (response.status === "OK" && response.state) {
    state = response.state;
    render();
  } else if (response.detail) {
    showError(response.detail);
  }
}

function showError(text) {
  $("error-text").textContent = text;
  $("error-banner").hidden = false;
}

function currentApproval() {
  if (!state || !state.pending.length) return null;
  return state.pending[0];
}

function resultEntry() {
  if (inspected) return inspected;
  return state ? state.lastResult : null;
}

function render() {
  if (!state) return;
  const connected = state.connected;
  const config = state.config || {};

  $("bridge-dot").className = "dot " + (connected ? "ok" : state.error ? "bad" : "warn");
  $("bridge-status").textContent = connected ? "Connected" : "Offline";
  $("ps-dot").className = "dot " + (state.runtimes.length ? "ok" : connected ? "bad" : "");
  $("ps-status").textContent = state.runtimes.length
    ? shortRuntime(state.runtimes[0].label)
    : connected
      ? "Not found"
      : "—";

  const mode = modeBadge(state.executionMode);
  $("mode-badge").textContent = mode.text;
  $("mode-badge").className = "badge " + mode.className;

  if (!connected && state.error) {
    $("error-text").textContent = state.error;
    $("error-banner").hidden = false;
  } else {
    $("error-banner").hidden = true;
  }

  $("onboarding").hidden = connected || state.pending.length > 0 || state.history.length > 0;

  /* approval */
  const approval = currentApproval();
  $("approval-section").hidden = !connected && state.pending.length === 0;
  $("approval-body").hidden = !approval;
  $("approval-empty").hidden = Boolean(approval);
  $("queue-count").textContent = state.pending.length ? state.pending.length + " queued" : "";
  if (approval) {
    if ($("edit-panel").hidden) {
      $("approval-command").textContent = approval.command;
      $("approval-cwd").textContent = approval.cwd || "(home directory)";
      $("approval-runtime").textContent = approval.runtimeLabel || "Detecting…";
      $("approval-risk").textContent = approval.risk ? approval.risk.level : "…";
      $("approval-risk").className = "badge " + (approval.risk ? riskClass(approval.risk.level) : "");
      const reasons = approval.risk && approval.risk.reasons ? approval.risk.reasons : [];
      $("risk-reasons").textContent = reasons.slice(0, 3).join(" · ");
      $("edit-command").value = approval.command;
      $("edit-cwd").value = approval.cwd || "";
    }
    $("approve").textContent = approval.ready ? "Run command" : "Prepare & run";
    $("approve").disabled = busy;
    if (approval.error) $("risk-reasons").textContent = approval.error;
  } else {
    $("edit-panel").hidden = true;
  }

  /* result */
  const entry = resultEntry();
  $("result-section").hidden = !entry;
  if (entry) {
    $("result-status").textContent = P.statusLabel(entry);
    $("result-status").className =
      "badge " + (entry.status === "COMPLETED" ? "ok" : entry.status === "SIMULATED" ? "warn" : "bad");
    $("result-exit").textContent =
      entry.exit_code === null || entry.exit_code === undefined ? "—" : String(entry.exit_code);
    $("result-duration").textContent = P.formatDuration(entry.duration_ms);
    $("result-cwd").textContent = entry.cwd || "—";
    const sensitive = Boolean(entry.sensitive || (entry.redaction && entry.redaction.sensitive));
    $("sensitive-note").hidden = !sensitive;
    const output = [entry.stdout, entry.stderr].filter(Boolean).join("\n");
    $("result-output").textContent =
      output || (entry.simulation ? "Simulation mode: nothing was executed." : "(no output)");
    $("insert").disabled = busy;
    $("insert-send").disabled = busy;
    $("insert-send").title = sensitive ? "Sensitive output is held for review" : "";
  }

  /* history */
  $("history-section").hidden = state.history.length === 0;
  const list = $("history-list");
  list.textContent = "";
  for (const item of state.history.slice(0, 8)) {
    const li = document.createElement("li");
    const time = document.createElement("span");
    time.className = "h-time";
    time.textContent = formatTime(item._finishedAt || item.started_at);
    const cmd = document.createElement("span");
    cmd.className = "h-cmd";
    cmd.textContent = (item.command || "").split("\n")[0].slice(0, 80);
    const status = document.createElement("span");
    status.className = "h-status";
    status.textContent = P.statusLabel(item).replace(/ \(.*\)$/, "");
    li.append(time, cmd, status);
    li.addEventListener("click", () => {
      inspected = item;
      render();
    });
    list.appendChild(li);
  }

  /* settings */
  if (!settingsDirty) {
    $("set-simulation").checked = Boolean(config.simulation_mode);
    $("set-real").checked = Boolean(config.allow_real_execution);
    $("set-auto-insert").checked = Boolean(config.auto_insert_results);
    $("set-auto-submit").checked = Boolean(config.auto_submit_results);
    if (config.timeout_seconds) $("set-timeout").value = config.timeout_seconds;
    if (typeof config.approved_directories !== "undefined") {
      $("set-dirs").value = (config.approved_directories || []).join("\n");
    }
    const select = $("set-runtime");
    select.textContent = "";
    const auto = document.createElement("option");
    auto.value = "auto";
    auto.textContent = "Automatic (prefer PowerShell 7)";
    select.appendChild(auto);
    for (const runtime of state.runtimes) {
      const option = document.createElement("option");
      option.value = runtime.key;
      option.textContent = runtime.label;
      select.appendChild(option);
    }
    select.value = config.default_runtime || "auto";
    $("set-auto-submit").disabled = !$("set-auto-insert").checked;
  }

  $("version").textContent = "v" + chrome.runtime.getManifest().version;
}

/* ---------------------------------------------------------------- actions */

async function act(message, successText) {
  if (busy) return;
  setBusy(true);
  const response = await send(message);
  setBusy(false);
  if (response && response.state) {
    state = response.state;
    render();
  }
  if (response && (response.status === "OK" || response.status === "PREVIEW_UPDATED")) {
    if (successText && response.status === "OK") toast(successText);
    return response;
  }
  toast((response && (response.detail || response.status)) || "Action failed");
  return null;
}

$("refresh").addEventListener("click", () => {
  refresh(true);
  toast("Refreshing bridge…");
});

$("reconnect").addEventListener("click", async () => {
  const response = await act({ action: "RECONNECT" });
  if (response) toast("Reconnected");
});

$("approve").addEventListener("click", async () => {
  const approval = currentApproval();
  if (!approval) return;
  const editing = !$("edit-panel").hidden;
  const response = await act({
    action: "APPROVE",
    id: approval.id,
    command: editing ? $("edit-command").value : approval.command,
    cwd: editing ? $("edit-cwd").value : approval.cwd
  });
  if (!response) return;
  if (response.status === "PREVIEW_UPDATED") {
    $("edit-panel").hidden = true;
    render();
    toast("Preview updated for the edited command — review it, then press Run again");
    return;
  }
  $("edit-panel").hidden = true;
  toast("Command approved");
});

$("edit").addEventListener("click", () => {
  const panel = $("edit-panel");
  panel.hidden = !panel.hidden;
  if (!panel.hidden) $("edit-command").focus();
});

$("update-preview").addEventListener("click", async () => {
  const approval = currentApproval();
  if (!approval) return;
  const response = await act({
    action: "PREPARE_PENDING",
    id: approval.id,
    command: $("edit-command").value,
    cwd: $("edit-cwd").value
  });
  if (response) {
    const fresh = currentApproval();
    if (fresh) {
      $("edit-command").value = fresh.command;
      $("edit-cwd").value = fresh.cwd || "";
    }
    toast("Preview updated");
  }
});

$("discard").addEventListener("click", async () => {
  const approval = currentApproval();
  if (!approval) return;
  $("edit-panel").hidden = true;
  await act({ action: "DISCARD", id: approval.id }, "Discarded");
});

$("stop").addEventListener("click", async () => {
  await act({ action: "STOP_ALL" }, "Stopped all executions");
});

$("clear-history").addEventListener("click", async () => {
  inspected = null;
  await act({ action: "CLEAR_HISTORY" }, "History cleared");
});

$("insert").addEventListener("click", async () => {
  const entry = resultEntry();
  if (!entry) return;
  await act({ action: "INSERT_RESULT", executionId: entry.execution_id, submit: false }, "Inserted into ChatGPT");
});

$("insert-send").addEventListener("click", async () => {
  const entry = resultEntry();
  if (!entry) return;
  if (entry.sensitive || (entry.redaction && entry.redaction.sensitive)) {
    toast("Sensitive output is held for review and cannot be sent automatically");
    return;
  }
  await act({ action: "INSERT_RESULT", executionId: entry.execution_id, submit: true }, "Inserted and sent");
});

$("copy").addEventListener("click", async () => {
  const entry = resultEntry();
  if (!entry) return;
  try {
    await navigator.clipboard.writeText(P.formatResultForChat(entry));
    toast("Copied");
  } catch (error) {
    toast("Clipboard unavailable in this context");
  }
});

for (const id of ["set-simulation", "set-real", "set-auto-insert", "set-auto-submit", "set-timeout", "set-runtime", "set-dirs"]) {
  const element = $(id);
  element.addEventListener("input", () => {
    settingsDirty = true;
    if (id === "set-auto-insert") {
      $("set-auto-submit").disabled = !$("set-auto-insert").checked;
      if (!$("set-auto-insert").checked) $("set-auto-submit").checked = false;
    }
  });
}

$("save-settings").addEventListener("click", async () => {
  const autoInsert = $("set-auto-insert").checked;
  const settings = {
    simulation_mode: $("set-simulation").checked,
    allow_real_execution: $("set-real").checked,
    auto_insert_results: autoInsert,
    auto_submit_results: autoInsert && $("set-auto-submit").checked,
    timeout_seconds: P.clampInt($("set-timeout").value, 1, 600, 120),
    default_runtime: $("set-runtime").value,
    user_approved_directories: $("set-dirs")
      .value.split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
  };
  setBusy(true);
  const response = await send({ action: "SET_SETTINGS", settings: settings });
  setBusy(false);
  if (response.status === "OK") {
    settingsDirty = false;
    state = response.state;
    render();
    $("settings-note").textContent = "Saved.";
    setTimeout(() => ($("settings-note").textContent = ""), 2500);
    toast("Settings saved");
  } else {
    $("settings-note").textContent = response.detail || "Could not save settings.";
  }
});

/* --------------------------------------------------------------- lifecycle */

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.source === "cpb-bg" && message.action === "STATE_CHANGED") {
    refresh(false);
  }
});

refresh(true);
const timer = setInterval(() => refresh(false), 2500);
window.addEventListener("pagehide", () => clearInterval(timer));
