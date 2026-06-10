/**
 * In-memory approval store.
 *
 * Holds pending requests and their eventual decisions, and acts as a simple
 * audit trail. It lives as module-level state, so it persists across the
 * stateless per-request MCP server instances within a single Node process.
 *
 * PRODUCTION NOTE: an in-memory map is fine for a demo or a single instance,
 * but it is lost on restart and is not shared across multiple processes/replicas.
 * For real use, back these functions with a database (e.g. Postgres) or Redis so
 * the audit trail is durable and horizontally scalable.
 */
import { randomUUID } from "node:crypto";
import type {
  ApprovalDecisionType,
  ApprovalField,
  ApprovalRequest,
} from "./types.js";

/** requestId -> ApprovalRequest */
const requests = new Map<string, ApprovalRequest>();

/** Input needed to open a new approval gate. */
export interface CreateRequestInput {
  actionType: string;
  title: string;
  summary: string;
  fields: ApprovalField[];
}

/** Create and store a new pending approval request, returning it. */
export function createRequest(input: CreateRequestInput): ApprovalRequest {
  const request: ApprovalRequest = {
    id: randomUUID(),
    actionType: input.actionType,
    title: input.title,
    summary: input.summary,
    fields: input.fields,
    createdAt: new Date().toISOString(),
    status: "pending",
  };
  requests.set(request.id, request);
  return request;
}

/** Look up a request by id (or undefined if unknown). */
export function getRequest(id: string): ApprovalRequest | undefined {
  return requests.get(id);
}

/** Discriminated result of attempting to record a decision. */
export type RecordDecisionResult =
  | { ok: true; request: ApprovalRequest }
  | { ok: false; error: string };

/** Arguments for recording a reviewer's decision. */
export interface RecordDecisionInput {
  requestId: string;
  decision: ApprovalDecisionType;
  note?: string;
  editedFields?: ApprovalField[];
}

/**
 * Record a reviewer's decision against a request.
 *
 * Enforces two safety rules that matter for a real approval gate:
 *  1. The request must exist.
 *  2. A request can only be decided ONCE (idempotency) — this prevents a
 *     double-click or a replayed call from approving something twice.
 */
export function recordDecision(input: RecordDecisionInput): RecordDecisionResult {
  const request = requests.get(input.requestId);

  if (!request) {
    return { ok: false, error: `No approval request found with id '${input.requestId}'.` };
  }

  if (request.status !== "pending") {
    return {
      ok: false,
      error: `Request '${input.requestId}' was already ${request.status} at ${request.decision?.decidedAt}. It cannot be decided again.`,
    };
  }

  if (input.decision === "edited" && (!input.editedFields || input.editedFields.length === 0)) {
    return { ok: false, error: "decision 'edited' requires a non-empty editedFields array." };
  }

  request.status = input.decision;
  request.decision = {
    decision: input.decision,
    decidedAt: new Date().toISOString(),
    note: input.note,
    editedFields: input.decision === "edited" ? input.editedFields : undefined,
  };

  return { ok: true, request };
}

/** Return all requests, newest first — the audit trail. */
export function listRequests(): ApprovalRequest[] {
  return [...requests.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Resolve the values the agent should actually act on for a decided request.
 * For an edited decision this returns the reviewer's corrected fields; otherwise
 * the original fields. Returns undefined if the request is unknown or pending.
 */
export function effectiveFields(id: string): ApprovalField[] | undefined {
  const request = requests.get(id);
  if (!request || request.status === "pending") return undefined;
  return request.decision?.editedFields ?? request.fields;
}
