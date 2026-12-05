"use strict";

/* Local replica of the ChatGPT page used for browser acceptance.
 *
 * The extension is loaded unmodified and believes it is talking to
 * https://chatgpt.com: the harness maps that host to loopback and serves this
 * page over TLS. The markup mirrors the selectors the content script relies on
 * (data-message-author-role, pre > code, #prompt-textarea, send button), but it
 * is NOT the real product. See docs/TEST_REPORT.md. */

const CONVERSATIONS = {
  "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee": {
    title: "Conversation A",
    command: "Write-Output 'CPB_E2E_A'"
  },
  "11111111-2222-3333-4444-555555555555": {
    title: "Conversation B",
    command: "Write-Output 'CPB_E2E_B'"
  },
  "33333333-4444-5555-6666-777777777777": {
    title: "Conversation C",
    command: "Start-Sleep 45"
  }
};

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function render(pathname) {
  const match = pathname.match(/^\/c\/([0-9a-f-]{36})\/?$/i);
  const id = match ? match[1].toLowerCase() : null;
  const conversation = CONVERSATIONS[id] || CONVERSATIONS["aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"];
  const heading = id ? conversation.title : "New chat";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(heading)}</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; margin: 0; background: #212121; color: #ececec; }
  main { max-width: 720px; margin: 0 auto; padding: 32px 16px 160px; }
  article { margin: 0 0 24px; }
  pre { background: #0d0d0d; border: 1px solid #303030; border-radius: 10px; padding: 12px;
        overflow: auto; font: 13px/1.45 ui-monospace, Consolas, monospace; }
  form { position: fixed; bottom: 0; left: 0; right: 0; background: #212121;
         border-top: 1px solid #303030; padding: 14px; }
  .composer { max-width: 720px; margin: 0 auto; display: flex; gap: 8px; }
  #prompt-textarea { flex: 1; min-height: 44px; max-height: 200px; overflow: auto;
      background: #2f2f2f; border-radius: 12px; padding: 12px; outline: none;
      white-space: pre-wrap; }
  [data-testid="send-button"] { width: 44px; border-radius: 10px; border: 0;
      background: #ececec; color: #111; font-weight: 600; }
</style>
</head>
<body>
<main>
  <h1 style="font-size:16px;opacity:.7">${escapeHtml(heading)}</h1>
  <article data-testid="conversation-turn-1">
    <div data-message-author-role="user" data-message-id="user-1">
      <p>Give me a PowerShell command that prints ${escapeHtml(conversation.title)}.</p>
    </div>
  </article>
  <article data-testid="conversation-turn-2">
    <div data-message-author-role="assistant" data-message-id="assistant-1">
      <p>Here is a harmless command:</p>
      <pre><code class="language-powershell">${escapeHtml(conversation.command)}</code></pre>
      <p>Run it and tell me what it prints.</p>
    </div>
  </article>
</main>
<form onsubmit="return false">
  <div class="composer">
    <div id="prompt-textarea" contenteditable="true" role="textbox" aria-label="Chat with ChatGPT"></div>
    <button data-testid="send-button" type="button">Send</button>
  </div>
</form>
</body>
</html>`;
}

module.exports = { render, CONVERSATIONS };
