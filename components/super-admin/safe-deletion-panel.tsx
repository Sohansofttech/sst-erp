"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteInstitution } from "@/app/super-admin/(protected)/[section]/actions";

export type SafeDeletionInstitution = {
  id: string;
  name: string;
  code: string | null;
  status: string;
  archivedAt: string | null;
  mappingStatus: "MATCHED" | "IDENTITY_CONFLICT" | "ID_MISMATCH" | "AMBIGUOUS" | "MISSING_APPLICATION" | "CHECK_FAILED";
  applicationId: string | null;
  isProtected: boolean;
  dependencyError: string | null;
};

export type SafeDeletionHistoryRecord = {
  id: string;
  institutionId: string;
  institutionName: string;
  actorName: string;
  reason: string;
  completedAt: string;
  completedAtLabel: string;
  outcome: string;
};

export function SafeDeletionPanel({ institutions, history }: { institutions: SafeDeletionInstitution[]; history: SafeDeletionHistoryRecord[] }) {
  const router = useRouter();
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [reason, setReason] = useState("");
  const [typedName, setTypedName] = useState("");
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);

  const availableInstitutions = useMemo(() => institutions.filter(({ id }) => !removedIds.includes(id)), [institutions, removedIds]);
  const selected = useMemo(() => availableInstitutions.find(({ id }) => id === selectedId) ?? null, [availableInstitutions, selectedId]);
  const identityVerified = selected?.mappingStatus === "MATCHED" && selected.applicationId === selected.id;
  const unavailableReason = selected?.isProtected
    ? "This institution is protected and cannot be deleted."
    : selected?.archivedAt
      ? "This institution is already archived and is not eligible for deletion."
      : selected && !identityVerified
        ? "The institution records could not be verified safely. Deletion is unavailable."
        : selected?.dependencyError
          ? "Institution details could not be verified. Deletion is unavailable."
          : null;
  const canDelete = Boolean(selected && !unavailableReason && typedName === selected.name && reason.trim().length >= 20);

  function submitDeletion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    if (!selected || !canDelete || unavailableReason) return;

    const formData = new FormData(event.currentTarget);
    formData.set("institutionId", selected.id);
    formData.set("institutionName", typedName);
    formData.set("reason", reason.trim());

    startTransition(async () => {
      try {
        const result = await deleteInstitution(formData);
        setRemovedIds((current) => current.includes(result.institutionId) ? current : [...current, result.institutionId]);
        setSelectedId("");
        setReason("");
        setTypedName("");
        setFeedback({ error: false, message: formatSuccessMessage() });
        router.refresh();
      } catch (error) {
        setFeedback({ error: true, message: formatErrorMessage(error) });
      }
    });
  }

  return <section className="sa-card sa-module-panel sa-deletion-panel">
    <header className="sa-deletion-header"><div><h3>Permanent Institution Deletion</h3><p>Select an institution, verify its identity, and provide a reason before submitting its deletion.</p></div></header>
    <form className="sa-deletion-form" onSubmit={submitDeletion}>
      <label htmlFor="deletion-institution">Institution</label>
      <select id="deletion-institution" name="institutionId" value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setTypedName(""); setFeedback(null); }} required>
        <option value="">Select an institution</option>
        {availableInstitutions.map((institution) => <option key={institution.id} value={institution.id}>{institution.name}{institution.isProtected ? " — Protected" : ""}</option>)}
      </select>
      {availableInstitutions.length === 0 && <p className="sa-deletion-help">No institutions are currently available for deletion.</p>}

      {selected && <div className="sa-deletion-selected" aria-live="polite">
        <h4>Selected institution</h4>
        <dl>
          <div><dt>Name</dt><dd>{selected.name}</dd></div>
          <div><dt>Institution ID</dt><dd>{selected.id}</dd></div>
          <div><dt>Institution code</dt><dd>{selected.code || "Not assigned"}</dd></div>
          <div><dt>Current status</dt><dd>{selected.archivedAt ? "Archived" : selected.status}</dd></div>
        </dl>
        {unavailableReason && <p className="sa-deletion-inline-error" role="alert">{unavailableReason}</p>}
      </div>}

      <label htmlFor="deletion-reason">Reason for deletion</label>
      <textarea id="deletion-reason" name="reason" value={reason} onChange={(event) => setReason(event.target.value)} minLength={20} maxLength={2000} rows={5} required placeholder="Explain why this institution should be permanently deleted (at least 20 characters)." />

      <label htmlFor="deletion-name-confirmation">Type the exact institution name to confirm</label>
      <input id="deletion-name-confirmation" name="institutionName" value={typedName} onChange={(event) => setTypedName(event.target.value)} autoComplete="off" required />
      <p className="sa-deletion-help">The reason and administrator identity are recorded. Historical records are retained when they can be safely detached.</p>
      <button className="sa-button sa-button-danger" type="submit" disabled={!canDelete || isPending}>{isPending ? "Deleting institution…" : "Delete Institution"}</button>
    </form>

    {feedback && <p className={`sa-form-message ${feedback.error ? "sa-form-error" : "sa-form-success"}`} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}

    <section className="sa-deletion-history" aria-labelledby="sa-deletion-history-title">
      <h3 id="sa-deletion-history-title">Recent deletion history</h3>
      {history.length === 0
        ? <p className="sa-deletion-help">No institution deletions have been recorded.</p>
        : <ol>{history.map((entry) => <li key={entry.id}>
          <div className="sa-deletion-history-heading"><strong>{entry.institutionName}</strong><time dateTime={entry.completedAt}>{entry.completedAtLabel}</time></div>
          <p>Institution ID: {entry.institutionId} · Outcome: {entry.outcome} · Actor: {entry.actorName}</p>
          <p>Reason: {entry.reason}</p>
        </li>)}</ol>}
    </section>
  </section>;
}

function formatSuccessMessage() {
  return "Institution deleted successfully.";
}

function formatErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const normalized = message.toLowerCase();
  if (normalized.includes("protected")) return "This institution is protected and cannot be deleted.";
  if (normalized.includes("typed institution name") || normalized.includes("exactly match")) return "Type the exact selected institution name to confirm deletion.";
  if (normalized.includes("reason") && normalized.includes("20")) return "Provide a deletion reason between 20 and 2000 characters.";
  if (normalized.includes("checkout request")) return "This institution has billing checkout activity that cannot yet be detached safely. No changes were made.";
  if (normalized.includes("retention update") || normalized.includes("institutionSnapshot")) return "Institution deletion is not available until the history-retention update is installed. No changes were made.";
  if (normalized.includes("cannot be detached") || normalized.includes("related records") || normalized.includes("foreign key") || normalized.includes("reference")) {
    return "This institution still has records that cannot be detached safely. No changes were made.";
  }
  return "Institution deletion failed. No changes were made. Please retry or contact your system administrator.";
}
