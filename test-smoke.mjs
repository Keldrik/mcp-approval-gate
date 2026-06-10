/**
 * Runtime smoke test (not shipped). Spawns the server over stdio and drives a
 * full flow: initialize -> tools/list -> call request_approval -> read the UI
 * resource -> submit_approval_decision -> verify idempotency.
 */
import { spawn } from "node:child_process";

const child = spawn("npx", ["tsx", "main.ts", "--stdio"], {
  cwd: process.cwd(),
  stdio: ["pipe", "pipe", "inherit"],
});

let buffer = "";
const waiters = new Map(); // id -> resolve
const seen = [];

child.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    seen.push(msg);
    if (msg.id != null && waiters.has(msg.id)) {
      waiters.get(msg.id)(msg);
      waiters.delete(msg.id);
    }
  }
});

function send(obj) {
  child.stdin.write(JSON.stringify(obj) + "\n");
}
function request(id, method, params) {
  return new Promise((resolve, reject) => {
    waiters.set(id, resolve);
    send({ jsonrpc: "2.0", id, method, params });
    setTimeout(() => reject(new Error(`timeout waiting for ${method} (id ${id})`)), 8000);
  });
}

const assert = (cond, label) => {
  console.log(`${cond ? "PASS" : "FAIL"}: ${label}`);
  if (!cond) process.exitCode = 1;
};

try {
  // 1. initialize
  const init = await request(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "0.0.0" },
  });
  assert(init.result?.serverInfo?.name === "approval-gate-mcp-server", "initialize returns server info");
  send({ jsonrpc: "2.0", method: "notifications/initialized" });

  // 2. tools/list
  const tools = await request(2, "tools/list", {});
  const names = (tools.result?.tools ?? []).map((t) => t.name).sort();
  assert(
    JSON.stringify(names) === JSON.stringify(["list_approvals", "request_approval", "submit_approval_decision"]),
    `tools/list returns the 3 tools (got: ${names.join(", ")})`,
  );
  const reqTool = tools.result.tools.find((t) => t.name === "request_approval");
  const uiUri = reqTool?._meta?.ui?.resourceUri;
  assert(uiUri === "ui://approval-gate/mcp-app.html", `request_approval declares its UI resource (_meta.ui.resourceUri = ${uiUri})`);

  // 3. call request_approval
  const call = await request(3, "tools/call", {
    name: "request_approval",
    arguments: {
      actionType: "send_email",
      title: "Send refund reply to Jane Doe",
      summary: "Reply to ticket #4821 approving a $40 refund.",
      fields: [
        { label: "To", value: "jane@example.com" },
        { label: "Subject", value: "Your refund has been approved" },
        { label: "Body", value: "Hi Jane,\n\nGood news — we've approved your $40 refund.", multiline: true },
      ],
    },
  });
  const payloadText = call.result?.content?.find((c) => c.type === "text")?.text;
  const requestObj = JSON.parse(payloadText);
  assert(typeof requestObj.id === "string" && requestObj.status === "pending", "request_approval returns a pending request with an id");

  // 4. read the UI resource
  const res = await request(4, "resources/read", { uri: uiUri });
  const html = res.result?.contents?.[0]?.text ?? "";
  assert(html.includes('<div id="root">') && res.result.contents[0].mimeType === "text/html;profile=mcp-app", "UI resource returns the bundled HTML with the MCP App mime type");

  // 5. submit a decision (edited)
  const dec = await request(5, "tools/call", {
    name: "submit_approval_decision",
    arguments: {
      requestId: requestObj.id,
      decision: "edited",
      editedFields: [
        { label: "To", value: "jane@example.com" },
        { label: "Subject", value: "Your $40 refund is approved" },
        { label: "Body", value: "Hi Jane,\n\nApproved — $40 is on its way.", multiline: true },
      ],
    },
  });
  const decText = dec.result?.content?.find((c) => c.type === "text")?.text ?? "";
  assert(decText.startsWith("APPROVED WITH EDITS") && decText.includes("$40 is on its way"), "submit_approval_decision (edited) returns approval + edited values");

  // 6. idempotency: a second decision must fail
  const dup = await request(6, "tools/call", {
    name: "submit_approval_decision",
    arguments: { requestId: requestObj.id, decision: "approved" },
  });
  assert(dup.result?.isError === true, "second decision on same request is rejected (idempotency)");

  // 7. audit trail
  const list = await request(7, "tools/call", { name: "list_approvals", arguments: {} });
  const audit = JSON.parse(list.result.content.find((c) => c.type === "text").text);
  assert(audit.count === 1 && audit.requests[0].status === "edited", "list_approvals shows the decided request in the audit trail");
} catch (e) {
  console.log("FAIL: " + e.message);
  process.exitCode = 1;
} finally {
  child.kill();
}
