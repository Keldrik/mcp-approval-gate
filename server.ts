/**
 * MCP server for the Approval Gate App.
 *
 * It exposes three tools and one UI resource:
 *
 *   request_approval         (agent -> )  Opens the gate. Declares a UI resource,
 *                                          so an MCP Apps host renders the
 *                                          interactive approval card inline.
 *   submit_approval_decision (View  -> )  Called by the card when the reviewer
 *                                          clicks Approve / Reject / Edit. Records
 *                                          the decision; its result tells the agent
 *                                          what the human chose.
 *   list_approvals           (agent -> )  Read-only audit trail of all gates.
 *
 * The agent's job: call request_approval, then WAIT. It must not perform the real
 * action until submit_approval_decision reports an "approved" or "edited" outcome.
 */
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fs from "node:fs/promises";
import path from "node:path";

import { requestApprovalInput, submitDecisionInput } from "./src/schemas.js";
import {
  createRequest,
  effectiveFields,
  listRequests,
  recordDecision,
} from "./src/store.js";
import type { ApprovalField } from "./src/types.js";

/** Directory holding the bundled View (`dist/mcp-app.html`), produced by Vite. */
const DIST_DIR = path.join(import.meta.dirname, "dist");

/** The URI that ties the `request_approval` tool to its UI resource. */
const RESOURCE_URI = "ui://approval-gate/mcp-app.html";

/** Render fields as a compact, readable block for the agent-facing tool text. */
function fieldsToText(fields: ApprovalField[]): string {
  return fields.map((f) => `${f.label}: ${f.value}`).join("\n");
}

/**
 * Build a fresh MCP server instance with all tools and resources registered.
 *
 * A factory (rather than a singleton) is used because the HTTP transport runs in
 * stateless mode and creates one server per request. The shared approval store
 * lives in `./src/store.js` at module scope, so state survives across instances.
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "approval-gate-mcp-server",
    version: "1.0.0",
  });

  // --- Tool 1: request_approval (agent-facing, carries the UI) ----------------
  registerAppTool(
    server,
    "request_approval",
    {
      title: "Request Human Approval",
      description: [
        "Pause and ask a human to approve a consequential action BEFORE you perform it.",
        "Use this for anything with real-world side effects the user would want to see first:",
        "sending an email, issuing a refund, publishing a post, deleting data, etc.",
        "",
        "This renders an interactive approval card. After calling it you MUST stop and wait.",
        "Do NOT perform the action yet. The reviewer's choice arrives via the",
        "`submit_approval_decision` tool result, which will be one of:",
        "  - approved: proceed using the original field values.",
        "  - edited:   proceed, but use the reviewer's edited field values instead.",
        "  - rejected: do NOT proceed; acknowledge and ask the user how to continue.",
        "",
        "Args: actionType, title, summary, fields[] (each {label, value, multiline?}).",
        "Returns: a JSON approval request including its server-generated `id`.",
      ].join("\n"),
      inputSchema: requestApprovalInput,
      _meta: { ui: { resourceUri: RESOURCE_URI } },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      const request = createRequest({
        actionType: args.actionType,
        title: args.title,
        summary: args.summary,
        fields: args.fields,
      });

      // The View reads this (the first text block) and JSON.parses it to render
      // the card. The `id` is what the card echoes back on submit.
      return {
        content: [{ type: "text", text: JSON.stringify(request) }],
      };
    },
  );

  // --- Tool 2: submit_approval_decision (View-facing) -------------------------
  // Registered as a normal tool (no UI of its own). The View calls it through the
  // host via `app.callServerTool(...)`. Its result is what the agent reads to
  // learn the human's decision.
  server.registerTool(
    "submit_approval_decision",
    {
      title: "Submit Approval Decision",
      description: [
        "Record a reviewer's decision for an approval request. Normally called by the",
        "approval card UI, not by the agent. A request can only be decided once.",
        "Args: requestId, decision ('approved'|'rejected'|'edited'), note?, editedFields?.",
      ].join("\n"),
      inputSchema: submitDecisionInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      const result = recordDecision({
        requestId: args.requestId,
        decision: args.decision,
        note: args.note,
        editedFields: args.editedFields,
      });

      if (!result.ok) {
        return { content: [{ type: "text", text: `Error: ${result.error}` }], isError: true };
      }

      const { request } = result;
      const decidedAt = request.decision?.decidedAt ?? new Date().toISOString();

      // Compose a clear, action-guiding message for the agent.
      let text: string;
      if (request.status === "rejected") {
        const reason = request.decision?.note ? ` Reason: ${request.decision.note}` : "";
        text =
          `REJECTED — request ${request.id} ("${request.title}") was rejected at ${decidedAt}.` +
          `${reason} Do NOT perform the action. Acknowledge to the user and ask how to proceed.`;
      } else {
        const fields = effectiveFields(request.id) ?? request.fields;
        const verb = request.status === "edited" ? "APPROVED WITH EDITS" : "APPROVED";
        const editNote =
          request.status === "edited"
            ? " The reviewer edited the content — use the values below, not the originals."
            : "";
        text =
          `${verb} — request ${request.id} ("${request.title}") was approved at ${decidedAt}.` +
          `${editNote} You may now perform the action (${request.actionType}) using these values:\n` +
          fieldsToText(fields);
      }

      return { content: [{ type: "text", text }] };
    },
  );

  // --- Tool 3: list_approvals (agent-facing, read-only audit trail) -----------
  server.registerTool(
    "list_approvals",
    {
      title: "List Approval Requests",
      description:
        "Return the full audit trail of approval requests and their decisions, newest first, as JSON.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const all = listRequests();
      return {
        content: [
          { type: "text", text: JSON.stringify({ count: all.length, requests: all }, null, 2) },
        ],
      };
    },
  );

  // --- UI resource: the bundled approval card ---------------------------------
  // The host fetches this when `request_approval` is called and renders the HTML
  // in a sandboxed iframe.
  registerAppResource(
    server,
    "Approval Card",
    RESOURCE_URI,
    { mimeType: RESOURCE_MIME_TYPE },
    async () => {
      const file = path.join(DIST_DIR, "mcp-app.html");
      let html: string;
      try {
        html = await fs.readFile(file, "utf-8");
      } catch {
        throw new Error(
          `UI bundle not found at ${file}. Build the View first with \`npm run build\`.`,
        );
      }
      return {
        contents: [{ uri: RESOURCE_URI, mimeType: RESOURCE_MIME_TYPE, text: html }],
      };
    },
  );

  return server;
}
