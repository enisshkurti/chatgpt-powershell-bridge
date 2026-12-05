"use strict";

/* ChatGPT PowerShell Bridge - page adapter.
 *
 * Responsibilities: detect PowerShell code blocks in assistant messages, offer
 * a non-blocking "Run with Bridge" button, and insert approved results into the
 * composer of the same conversation. Detection is advisory; execution always
 * requires approval in the extension popup, never in page UI.
 */

(() => {
  if (location.origin !== "https://chatgpt.com") return;
  const P = globalThis.CPBProtocol;
  if (!P) return;

  const DECORATED = "data-cpb-decorated";
  const MAX_BLOCKS = 200;
  let scanTimer = null;
  let decorationCount = 0;
  let disposed = false;

  function conversationId() {
    return P.conversationIdFromUrl(location.href) || "";
  }

  function scope() {
    return conversationId() || "chatgpt:new";
  }

  /* ------------------------------------------------------------ page UI */

  const uiHost = document.createElement("div");
  uiHost.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483000;";
  const uiRoot = uiHost.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    .toast {
      position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%);
      max-width: min(520px, 88vw); padding: 10px 14px; border-radius: 8px;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #18181b; color: #fafafa; border: 1px solid #3f3f46;
      box-shadow: 0 8px 24px rgba(0,0,0,.28); pointer-events: none;
      opacity: 0; transition: opacity .15s ease;
    }
    .toast.visible { opacity: 1; }
    @media (prefers-color-scheme: light) {
      .toast { background: #fafafa; color: #18181b; border-color: #d4d4d8;
               box-shadow: 0 8px 24px rgba(0,0,0,.12); }
    }
    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      font: 500 11px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 5px 9px; border-radius: 6px; cursor: pointer;
      color: #fafafa; background: #27272a; border: 1px solid #3f3f46;
      letter-spacing: .01em;
    }
    .pill:hover { background: #3f3f46; }
    .pill:disabled { opacity: .55; cursor: default; }
    .pill svg { width: 11px; height: 11px; }
    @media (prefers-color-scheme: light) {
      .pill { background: #f4f4f5; color: #18181b; border-color: #d4d4d8; }
      .pill:hover { background: #e4e4e7; }
    }
  `;
  uiRoot.appendChild(style);

  const toast = document.createElement("div");
  toast.className = "toast";
  uiRoot.appendChild(toast);
  let toastTimer = null;

  function showToast(text) {
    toast.textContent = text;
    toast.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("visible"), 4200);
  }

  function mountUI() {
    if (!uiHost.isConnected && document.body) {
      document.body.appendChild(uiHost);
    }
  }

  const SHIELD =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
    '<path d="M8 1.5 13 3.5v4.2c0 3.1-2.1 5.6-5 6.8-2.9-1.2-5-3.7-5-6.8V3.5L8 1.5Z"/></svg>';

  function decorate(pre, command, sourceKey) {
    const bar = document.createElement("div");
    bar.style.cssText = "display:flex;justify-content:flex-end;margin:6px 0 2px;";
    const shadow = bar.attachShadow({ mode: "open" });
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pill";
    button.innerHTML = SHIELD + "<span>Run with Bridge</span>";
    button.title = "Queue this command for review in the ChatGPT PowerShell Bridge extension";
    shadow.appendChild(button);

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (button.disabled) return;
      button.disabled = true;
      button.querySelector("span").textContent = "Sending…";
      chrome.runtime.sendMessage(
        {
          source: "cpb-content",
          action: "CANDIDATE",
          command: command,
          sourceKey: sourceKey,
          conversationId: conversationId(),
          pageUrl: location.href
        },
        (response) => {
          button.disabled = false;
          button.querySelector("span").textContent = "Run with Bridge";
          if (chrome.runtime.lastError || !response) {
            showToast("Bridge unavailable. Reload the page and try again.");
            return;
          }
          if (response.status === "QUEUED") {
            showToast("Queued for review — open the bridge extension to approve it.");
          } else if (response.status === "DUPLICATE") {
            showToast("Already queued. Open the bridge extension to review it.");
          } else {
            showToast(response.detail || "The command could not be queued.");
          }
        }
      );
    });

    pre.insertAdjacentElement("afterend", bar);
    pre.setAttribute(DECORATED, "1");
    decorationCount += 1;
  }

  function messageKey(root, index) {
    const holder =
      root.closest("[data-message-id], [data-dil-message-id]") ||
      root.querySelector("[data-message-id], [data-dil-message-id]");
    const id =
      holder && (holder.getAttribute("data-message-id") || holder.getAttribute("data-dil-message-id"));
    if (id) return "m:" + id + ":" + index;
    const text = (root.innerText || "").slice(0, 400);
    return "h:" + P.commandFingerprint(text) + ":" + index;
  }

  function scan() {
    if (disposed || decorationCount >= MAX_BLOCKS) return;
    mountUI();

    let roots = document.querySelectorAll('[data-message-author-role="assistant"]');
    if (!roots.length) {
      roots = document.querySelectorAll('article[data-testid^="conversation-turn"]');
    }
    if (!roots.length) {
      // Current ChatGPT marks assistant turns with data-dil-response and code
      // blocks with data-code-block; the legacy role attributes are gone.
      roots = document.querySelectorAll("[data-dil-response]");
    }
    if (!roots.length) {
      roots = document.querySelectorAll('[data-client-defined-widget="code_block"]');
    }

    roots.forEach((root) => {
      if (decorationCount >= MAX_BLOCKS) return;
      if (root.getAttribute("data-message-author-role") === "user") return;
      const blocks = root.querySelectorAll("pre");
      blocks.forEach((pre, index) => {
        if (decorationCount >= MAX_BLOCKS) return;
        if (pre.getAttribute(DECORATED)) return;
        if (pre.closest("[data-cpb-ignore]")) return;
        const code = pre.querySelector("code") || pre;
        const raw = code.innerText || "";
        if (raw.trim().length < 2 || raw.length > P.MAX_COMMAND_CHARS) return;
        const hint = (code.className || "") + " " + (pre.dataset.language || "");
        if (!P.looksLikePowerShell(raw, hint).isPowerShell) return;
        decorate(pre, P.normalizeCommand(raw), messageKey(root, index));
      });
    });
  }

  function scheduleScan() {
    if (disposed || scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scan();
    }, 450);
  }

  /* ------------------------------------------------------------- composer */

  function isRendered(element) {
    if (!element || element.offsetParent === null) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findComposer() {
    // ChatGPT renders a hidden 0x0 composer alongside the real one, so an id or
    // role match alone is not enough: the element must actually have a box.
    const direct = document.querySelector("#prompt-textarea");
    if (isRendered(direct)) return direct;

    // The live composer is a ProseMirror textbox without a stable id.
    // Prefer the rendered editor whose label talks about chatting, then the
    // last rendered editor inside a form, so a search box never wins.
    const editors = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter(isRendered);
    if (!editors.length) return null;
    const labelled = editors.filter((element) =>
      /chat|ask|message|prompt/i.test(element.getAttribute("aria-label") || "")
    );
    if (labelled.length) return labelled[labelled.length - 1];
    const inForm = editors.filter((element) => element.closest("form"));
    if (inForm.length) return inForm[inForm.length - 1];
    return editors[editors.length - 1];
  }

  function findSendButton() {
    return (
      document.querySelector('[data-testid="send-button"]') ||
      document.querySelector('button[aria-label="Send prompt"]') ||
      Array.from(document.querySelectorAll("button")).find((button) =>
        /^send/i.test(button.getAttribute("aria-label") || "")
      ) ||
      null
    );
  }

  function insertIntoComposer(text, submit) {
    const editor = findComposer();
    if (!editor) return false;

    editor.focus();
    const existing = (editor.innerText || "").trim();
    const payload = (existing ? "\n\n" : "") + text;

    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, payload);
    } catch (error) {
      inserted = false;
    }
    if (!inserted) {
      editor.textContent = (existing ? existing + "\n\n" : "") + text;
      editor.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
      );
    }

    if (submit) {
      setTimeout(() => {
        const button = findSendButton();
        if (button && !button.disabled) button.click();
      }, 350);
    }
    return true;
  }

  /* -------------------------------------------------------------- messages */

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return;
    if (!message || message.source !== "cpb-bg") return;

    if (message.action === "PING_CONTEXT") {
      sendResponse({ status: "OK", conversationId: conversationId() });
      return;
    }

    if (message.action === "INSERT_RESULT") {
      const expected = message.conversationId;
      const current = conversationId();
      // Insertion is only allowed in the conversation that produced the
      // result. An empty expected id means the command was queued from a new
      // chat, which by the time it finishes has become this conversation.
      if (expected && expected !== current) {
        sendResponse({ status: "CONVERSATION_MISMATCH" });
        return;
      }
      if (typeof message.text !== "string" || !message.text) {
        sendResponse({ status: "EMPTY_RESULT" });
        return;
      }
      const ok = insertIntoComposer(message.text, message.submit === true);
      sendResponse({ status: ok ? "INSERTED" : "COMPOSER_NOT_FOUND" });
      return;
    }

    if (message.action === "GET_SCOPE") {
      sendResponse({ status: "OK", scope: scope(), conversationId: conversationId() });
    }
  });

  /* ------------------------------------------------------------- lifecycle */

  const observer = new MutationObserver(scheduleScan);

  function start() {
    mountUI();
    scheduleScan();
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  window.addEventListener("pagehide", () => {
    disposed = true;
    observer.disconnect();
    if (scanTimer) clearTimeout(scanTimer);
    uiHost.remove();
  });

  start();
})();
