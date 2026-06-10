/**
 * ApprovalCard — the interactive gate the reviewer sees inline in the chat.
 *
 * States:
 *   waiting     → the host hasn't delivered a request yet
 *   ready/view  → show the artifact + [Approve] [Edit] [Reject]
 *   ready/edit  → editable fields + [Approve changes] [Cancel]
 *   ready/reject→ reason box + [Confirm rejection] [Cancel]
 *   submitting  → buttons disabled while the decision is sent
 *   done        → outcome banner (approved / edited / rejected)
 *   error       → message; the reviewer can retry
 */
import { useMemo, useState } from "react";

import type { ApprovalField } from "../types";
import { useApprovalApp } from "./useApprovalApp";

/** Local UI sub-mode while a request is pending a decision. */
type Mode = "view" | "edit" | "reject";

export function ApprovalCard() {
  const { phase, request, outcome, error, submit } = useApprovalApp();

  const [mode, setMode] = useState<Mode>("view");
  // Working copy of field values for edit mode, keyed by index.
  const [edited, setEdited] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");

  const busy = phase === "submitting";

  // Initialise the edit buffer from the request the first time we enter edit mode.
  const fieldValues = useMemo(() => request?.fields.map((f) => f.value) ?? [], [request]);

  function enterEdit() {
    setEdited([...fieldValues]);
    setMode("edit");
  }

  function cancel() {
    setMode("view");
    setEdited(null);
    setReason("");
  }

  function approveAsIs() {
    void submit("approved");
  }

  function approveEdited() {
    if (!request || !edited) return;
    // If nothing actually changed, record a plain approval instead of an edit.
    const changed = edited.some((v, i) => v !== request.fields[i]?.value);
    if (!changed) {
      void submit("approved");
      return;
    }
    const editedFields: ApprovalField[] = request.fields.map((f, i) => ({
      ...f,
      value: edited[i] ?? f.value,
    }));
    void submit("edited", { editedFields });
  }

  function confirmReject() {
    void submit("rejected", { note: reason.trim() || undefined });
  }

  // --- Render states ---------------------------------------------------------

  if (phase === "waiting") {
    return (
      <div className="card card--muted" role="status">
        <span className="spinner" aria-hidden="true" /> Waiting for an approval request…
      </div>
    );
  }

  if (phase === "error" && !request) {
    return (
      <div className="card card--error" role="alert">
        <strong>Something went wrong.</strong>
        <p>{error}</p>
      </div>
    );
  }

  if (phase === "done" && outcome) {
    const cls =
      outcome.decision === "rejected"
        ? "banner banner--reject"
        : outcome.decision === "edited"
          ? "banner banner--edit"
          : "banner banner--approve";
    const label =
      outcome.decision === "rejected"
        ? "Rejected"
        : outcome.decision === "edited"
          ? "Approved with edits"
          : "Approved";
    return (
      <div className="card" aria-live="polite">
        <div className={cls}>
          <span className="banner__icon" aria-hidden="true">
            {outcome.decision === "rejected" ? "✕" : "✓"}
          </span>
          <span className="banner__label">{label}</span>
        </div>
        <p className="outcome-msg">{outcome.message}</p>
      </div>
    );
  }

  if (!request) return null;

  return (
    <div className="card" aria-live="polite">
      <header className="card__head">
        <span className="badge">{request.actionType}</span>
        <h2 className="card__title">{request.title}</h2>
        <p className="card__summary">{request.summary}</p>
      </header>

      <dl className="fields">
        {request.fields.map((field, i) => (
          <div className="field" key={`${field.label}-${i}`}>
            <dt className="field__label">{field.label}</dt>
            <dd className="field__value">
              {mode === "edit" ? (
                field.multiline ? (
                  <textarea
                    className="input input--area"
                    aria-label={field.label}
                    value={edited?.[i] ?? ""}
                    rows={Math.min(10, Math.max(3, (edited?.[i]?.split("\n").length ?? 1) + 1))}
                    onChange={(e) =>
                      setEdited((prev) => {
                        const next = [...(prev ?? fieldValues)];
                        next[i] = e.target.value;
                        return next;
                      })
                    }
                  />
                ) : (
                  <input
                    className="input"
                    aria-label={field.label}
                    value={edited?.[i] ?? ""}
                    onChange={(e) =>
                      setEdited((prev) => {
                        const next = [...(prev ?? fieldValues)];
                        next[i] = e.target.value;
                        return next;
                      })
                    }
                  />
                )
              ) : field.multiline ? (
                <pre className="value-block">{field.value}</pre>
              ) : (
                <span>{field.value}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>

      {mode === "reject" && (
        <div className="reject-box">
          <label className="field__label" htmlFor="reason">
            Reason (optional)
          </label>
          <textarea
            id="reason"
            className="input input--area"
            rows={3}
            placeholder="Why are you rejecting this?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      )}

      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}

      <footer className="actions">
        {mode === "view" && (
          <>
            <button className="btn btn--approve" onClick={approveAsIs} disabled={busy}>
              {busy ? "Working…" : "Approve"}
            </button>
            <button className="btn btn--edit" onClick={enterEdit} disabled={busy}>
              Edit
            </button>
            <button className="btn btn--reject" onClick={() => setMode("reject")} disabled={busy}>
              Reject
            </button>
          </>
        )}

        {mode === "edit" && (
          <>
            <button className="btn btn--approve" onClick={approveEdited} disabled={busy}>
              {busy ? "Working…" : "Approve changes"}
            </button>
            <button className="btn btn--ghost" onClick={cancel} disabled={busy}>
              Cancel
            </button>
          </>
        )}

        {mode === "reject" && (
          <>
            <button className="btn btn--reject" onClick={confirmReject} disabled={busy}>
              {busy ? "Working…" : "Confirm rejection"}
            </button>
            <button className="btn btn--ghost" onClick={cancel} disabled={busy}>
              Cancel
            </button>
          </>
        )}
      </footer>

      <p className="req-id" title="Approval request id">
        #{request.id}
      </p>
    </div>
  );
}
