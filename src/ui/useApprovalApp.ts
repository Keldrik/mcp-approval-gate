/**
 * useApprovalApp — a thin React hook around the MCP Apps `App` class.
 *
 * Responsibilities:
 *  - Connect the View to the host and complete the ui/initialize handshake.
 *  - Receive the approval request the agent sent (via `ontoolresult`).
 *  - Send the reviewer's decision back to the server (via `callServerTool`).
 *  - Keep the card's light/dark theme in sync with the host (Claude, ChatGPT, …).
 *
 * We intentionally drive the `App` class directly (instead of any higher-level
 * helper) so the data flow is explicit and easy to follow in a tutorial.
 */
import { App, applyDocumentTheme, getDocumentTheme } from "@modelcontextprotocol/ext-apps";
import { useEffect, useRef, useState } from "react";

import type { ApprovalDecisionType, ApprovalField, ApprovalRequest } from "../types";

/** What the UI is currently doing. Drives which part of the card is shown. */
export type Phase = "waiting" | "ready" | "submitting" | "done" | "error";

/** The resolved outcome, shown after the reviewer decides. */
export interface Outcome {
  decision: ApprovalDecisionType;
  /** Human-readable confirmation returned by the server. */
  message: string;
}

/** Optional extras passed when submitting a decision. */
export interface SubmitOptions {
  note?: string;
  editedFields?: ApprovalField[];
}

export interface UseApprovalApp {
  phase: Phase;
  request: ApprovalRequest | null;
  outcome: Outcome | null;
  error: string | null;
  submit: (decision: ApprovalDecisionType, options?: SubmitOptions) => Promise<void>;
}

/** Pull the first text content block out of a tool result, if any. */
function firstText(content: Array<{ type: string; text?: string }> | undefined): string | undefined {
  return content?.find((c) => c.type === "text")?.text;
}

export function useApprovalApp(): UseApprovalApp {
  const appRef = useRef<App | null>(null);
  const [phase, setPhase] = useState<Phase>("waiting");
  const [request, setRequest] = useState<ApprovalRequest | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const app = new App({ name: "Approval Gate", version: "1.0.0" });
    appRef.current = app;

    // Match the host's theme so the card looks native in light or dark mode.
    const syncTheme = () => {
      const theme = app.getHostContext()?.theme ?? getDocumentTheme();
      applyDocumentTheme(theme);
    };
    app.onhostcontextchanged = syncTheme;

    // IMPORTANT: register the result handler BEFORE connecting, or we may miss
    // the initial tool result that carries the approval request.
    app.ontoolresult = (params) => {
      const text = firstText(params.content);
      if (!text) {
        setError("No approval payload was received from the server.");
        setPhase("error");
        return;
      }
      try {
        const parsed = JSON.parse(text) as ApprovalRequest;
        setRequest(parsed);
        setPhase("ready");
      } catch {
        setError("Could not parse the approval payload sent by the server.");
        setPhase("error");
      }
    };

    app
      .connect()
      .then(syncTheme)
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "Failed to connect to the host.");
        setPhase("error");
      });

    // The View lives for the lifetime of the iframe; no teardown needed here.
  }, []);

  /** Send the reviewer's decision to the server and surface the outcome. */
  async function submit(decision: ApprovalDecisionType, options?: SubmitOptions): Promise<void> {
    const app = appRef.current;
    if (!app || !request) return;

    setPhase("submitting");
    setError(null);

    try {
      const result = await app.callServerTool({
        name: "submit_approval_decision",
        arguments: {
          requestId: request.id,
          decision,
          note: options?.note,
          editedFields: options?.editedFields,
        },
      });

      const message = firstText(result.content) ?? "Decision recorded.";

      if (result.isError) {
        setError(message.replace(/^Error:\s*/, ""));
        setPhase("ready"); // let the reviewer try again
        return;
      }

      setOutcome({ decision, message });
      setPhase("done");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to submit the decision.");
      setPhase("ready");
    }
  }

  return { phase, request, outcome, error, submit };
}
