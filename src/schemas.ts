/**
 * Zod validation schemas for tool inputs.
 *
 * These are exported as raw shapes (plain objects of Zod validators) because
 * that is exactly what the MCP TypeScript SDK's `registerTool` / `registerAppTool`
 * expect for their `inputSchema` field. The SDK assembles and validates them.
 *
 * Server-only: this file imports `zod` and should not be bundled into the View.
 */
import { z } from "zod";

/** A single labelled field of the artifact under review. */
export const approvalFieldSchema = z.object({
  label: z.string().min(1).max(80).describe("Field label, e.g. 'To' or 'Subject'."),
  value: z.string().max(5000).describe("Proposed value for this field."),
  multiline: z
    .boolean()
    .optional()
    .describe("Render as a multi-line, editable textarea (use for long bodies)."),
});

/**
 * Input shape for `request_approval` — the tool the AGENT calls to pause and
 * surface the approval card before doing something consequential.
 */
export const requestApprovalInput = {
  actionType: z
    .string()
    .min(1)
    .max(60)
    .describe(
      "Category of the action being gated, e.g. 'send_email', 'issue_refund', 'publish_post'.",
    ),
  title: z
    .string()
    .min(1)
    .max(160)
    .describe("Short human summary shown as the card heading, e.g. 'Send refund reply to Jane Doe'."),
  summary: z
    .string()
    .min(1)
    .max(500)
    .describe("One sentence stating exactly what will happen if the reviewer approves."),
  fields: z
    .array(approvalFieldSchema)
    .min(1)
    .max(20)
    .describe("The artifact under review, broken into labelled fields the reviewer can read/edit."),
};

/**
 * Input shape for `submit_approval_decision` — the tool the VIEW calls (via the
 * host) when the reviewer clicks Approve / Reject / Approve-with-edits.
 */
export const submitDecisionInput = {
  requestId: z.string().min(1).describe("The id of the approval request being resolved."),
  decision: z
    .enum(["approved", "rejected", "edited"])
    .describe("'approved' = use as-is, 'edited' = use editedFields, 'rejected' = do not proceed."),
  note: z
    .string()
    .max(1000)
    .optional()
    .describe("Optional note from the reviewer, typically the reason when rejecting."),
  editedFields: z
    .array(approvalFieldSchema)
    .optional()
    .describe("Required when decision is 'edited': the reviewer's corrected field values."),
};
