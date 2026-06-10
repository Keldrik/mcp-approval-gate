/**
 * Shared, framework-agnostic types used by BOTH the MCP server and the View (UI).
 *
 * Keep this file type-only (no runtime imports) so it can be safely bundled into
 * the browser View without dragging in Node-only or server-only dependencies.
 */

/** The three decisions a human reviewer can make at the approval gate. */
export type ApprovalDecisionType = "approved" | "rejected" | "edited";

/** Lifecycle status of an approval request. */
export type ApprovalStatus = "pending" | ApprovalDecisionType;

/**
 * A single piece of the artifact under review (e.g. a "To" line, a "Subject",
 * or the email body). Rendered as a labelled row in the approval card.
 */
export interface ApprovalField {
  /** Human-readable label, e.g. "To", "Subject", "Body". */
  label: string;
  /** The current value the agent proposes. */
  value: string;
  /**
   * When true the View renders a multi-line textarea (and allows inline edits).
   * Use it for long content like an email body or a social post.
   */
  multiline?: boolean;
}

/** Record of the decision a reviewer made, attached once the gate is resolved. */
export interface ApprovalDecisionRecord {
  decision: ApprovalDecisionType;
  /** ISO timestamp of when the decision was made. */
  decidedAt: string;
  /** Optional note — typically the reason when rejecting. */
  note?: string;
  /**
   * Present only when `decision === "edited"`: the reviewer's edited version of
   * the fields. The agent should act on THESE values, not the originals.
   */
  editedFields?: ApprovalField[];
}

/**
 * A consequential action the agent wants to take, paused for human review.
 * This is the object the server creates, hands to the View, and stores for audit.
 */
export interface ApprovalRequest {
  /** Server-generated unique id. The View echoes it back when submitting. */
  id: string;
  /** Machine-ish category, e.g. "send_email", "issue_refund", "publish_post". */
  actionType: string;
  /** Short human summary, e.g. "Send refund reply to Jane Doe". */
  title: string;
  /** One-line description of exactly what will happen if approved. */
  summary: string;
  /** The artifact under review, broken into labelled fields. */
  fields: ApprovalField[];
  /** ISO timestamp of when the request was created. */
  createdAt: string;
  /** Current lifecycle status. */
  status: ApprovalStatus;
  /** The decision, once made. Absent while `status === "pending"`. */
  decision?: ApprovalDecisionRecord;
}
