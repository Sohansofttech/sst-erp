"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Download, Trash2, X } from "lucide-react";
import { deleteInstitution, previewInstitutionCleanupBatch } from "@/app/super-admin/(protected)/[section]/actions";
import type { ApplicationOnlyCleanupPreview } from "@/lib/super-admin/institution-cleanup-batch";
import { createSafeInstitutionCleanupExport } from "@/lib/super-admin/institution-cleanup-export";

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
  const [isPreviewPending, startPreviewTransition] = useTransition();
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const [dryRun, setDryRun] = useState<ApplicationOnlyCleanupPreview | null>(null);
  const [previewFailure, setPreviewFailure] = useState<{ failedAt: string; message: string } | null>(null);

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

  function runBatchDryRun() {
    setFeedback(null);
    setDryRun(null);
    setPreviewFailure(null);
    startPreviewTransition(async () => {
      try {
        setDryRun(await previewInstitutionCleanupBatch());
      } catch (error) {
        setPreviewFailure({
          failedAt: new Date().toISOString(),
          message: `Preview failed. No live report is available and previous counts were cleared. ${formatErrorMessage(error)}`,
        });
      }
    });
  }

  function exportLatestPreview() {
    if (!dryRun || dryRun.provenance.freshness !== "LIVE_READ_ONLY" || isPreviewPending) return;
    const report = createSafeInstitutionCleanupExport(dryRun);
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const timestamp = dryRun.provenance.generatedAt.replace(/[:.]/g, "-");
    link.href = url;
    link.download = `sst-erp-application-cleanup-preview-${timestamp}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="sa-card sa-module-panel sa-deletion-panel">
    <header className="sa-deletion-header"><div><h3>Permanent Institution Deletion</h3><p>Select an institution, verify its identity, and provide a reason before submitting its deletion.</p></div><button className="sa-button sa-button-secondary" type="button" disabled={isPreviewPending || isPending} onClick={runBatchDryRun}>{isPreviewPending ? "Preparing preview…" : "Preview application-only cleanup"}</button></header>
    {previewFailure && <p className="sa-form-message sa-form-error" role="alert"><strong>Live preview failed at <time dateTime={previewFailure.failedAt}>{new Date(previewFailure.failedAt).toLocaleString()}</time>.</strong> {previewFailure.message}</p>}
    {dryRun && <section className="sa-deletion-dry-run" aria-live="polite" aria-label="Institution cleanup dry-run report">
      <h4>Application-only cleanup preview — no records changed</h4>
      <button className="sa-button sa-button-secondary" type="button" onClick={exportLatestPreview} disabled={isPreviewPending} aria-label="Export latest successful live cleanup preview as JSON"><Download size={16} aria-hidden="true" />Export latest preview (JSON)</button>
      <p><strong>Freshness:</strong> live read-only query completed at <time dateTime={dryRun.provenance.generatedAt}>{new Date(dryRun.provenance.generatedAt).toLocaleString()}</time> against {dryRun.provenance.databaseName}.{dryRun.provenance.schema}. This result is not cached. If the request fails, no previous counts remain displayed.</p>
      <p>{dryRun.targetCount} exact allowlist IDs checked in public.institutions. Platform registry records are outside this plan. Direct counts are separated from per-constraint counts; FK rows can overlap direct table counts.</p>
      {dryRun.crossRegistryColumns.length > 0 && <p><strong>Columns referencing the separate platform Institution registry; excluded and not counted as application ownership:</strong> {dryRun.crossRegistryColumns.join(", ")}</p>}
      {dryRun.platformColumnsExcluded.length > 0 && <p><strong>Platform table columns excluded from application-only scanning:</strong> {dryRun.platformColumnsExcluded.join(", ")}</p>}
      <h4>Schema dependency graph</h4>
      {dryRun.foreignKeyGraph.length ? <ul>{dryRun.foreignKeyGraph.map((edge) => <li key={`${edge.parentTable}:${edge.childTable}:${edge.constraint}`}>{edge.parentTable} → {edge.childTable} — {edge.constraint}, ON DELETE {edge.onDelete}, depth {edge.depth}, {edge.scope}; target row count {edge.rowCountStatus === "DIRECT_COUNTED" ? "counted directly" : edge.rowCountStatus === "CROSS_REGISTRY_UNVERIFIED" ? "UNVERIFIED platform boundary" : "UNVERIFIED downstream"}</li>)}</ul> : <p>No public FK edges from the application registry were returned by this live catalog query.</p>}
      <h4>Proposed sequence</h4>
      <ol>{dryRun.sequence.map((step) => <li key={step.order}><strong>{step.order}. {step.step}</strong> — {step.disposition}. {step.reason}</li>)}</ol>
      <p><strong>Transaction and rollback plan.</strong> {dryRun.transactionStrategy}</p>
      <div className="sa-table-wrap">
        <table className="sa-table">
          <thead><tr><th>Application institution</th><th>Rows and FK dependencies</th><th>User records</th><th>Audit retention</th><th>Storage review</th><th>Blockers</th></tr></thead>
          <tbody>{dryRun.institutions.map((institution) => <tr key={institution.id}>
            <td><strong>{institution.name ?? "Missing application institution"}</strong><br /><small>{institution.id}</small><br />{institution.registryStatus}</td>
            <td>{institution.dependentRows.length ? <ul>{institution.dependentRows.map((row) => <li key={`${row.table}:${row.constraint}`}><strong>{row.category}: {row.table}</strong> — {row.count} row(s), {row.disposition}, ON DELETE {row.onDelete} ({row.constraint}). {row.reason}</li>)}</ul> : "No direct FK rows reported."}{institution.unknownReferences.length > 0 && <ul><li><strong>Unknown institution-like references</strong>{institution.unknownReferences.map((row) => <div key={`${row.table}:${row.column}`}>{row.table}.{row.column}: {row.count} matching row(s), {row.status}. {row.reason}</div>)}</li></ul>}</td>
            <td>{institution.users.total} retained. Super Admin role rows: {institution.users.superAdmins}. Platform account matches by ID/email: {institution.users.platformAccountMatches}. {institution.users.reason}<p>{institution.userLinkedRecords.status}: {institution.userLinkedRecords.reason}</p><p>{institution.authentication.status}: {institution.authentication.reason}</p></td>
            <td>{institution.audit.count} retained. Snapshots with ID and name: {institution.audit.snapshotsWithIdentity}. Missing identity: {institution.audit.snapshotsMissingIdentity}. Institution ID nullable: {String(institution.audit.institutionIdNullable)}. Nullable JSONB snapshot: {String(institution.audit.snapshotColumnJsonbNullable)}. {institution.audit.reason}</td>
            <td>{institution.storage.status}; database object references: {institution.storage.databaseObjectReferences}; external ownership: {institution.storage.externalFileOwnership}. {institution.storage.tables.join(", ") || "No matching storage table in direct FK list."} {institution.storage.reason}</td>
            <td>{institution.blockers.length ? <ul>{institution.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul> : "No preview blockers found."}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>}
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

      <p className="sa-deletion-help">The reason and administrator identity are recorded. Historical records are retained when they can be safely detached.</p>
      <button className="sa-button sa-button-danger" type="button" disabled={!selected || Boolean(unavailableReason) || reason.trim().length < 20 || isPending} onClick={() => { setFeedback(null); setShowConfirmation(true); }}><Trash2 size={16} aria-hidden="true" />Delete Institution</button>

      {showConfirmation && selected && <div className="sa-deletion-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !isPending) setShowConfirmation(false); }}>
        <section className="sa-deletion-dialog" role="dialog" aria-modal="true" aria-labelledby="sa-deletion-confirm-title" aria-describedby="sa-deletion-confirm-description">
          <header className="sa-deletion-dialog-header">
            <div className="sa-deletion-dialog-icon" aria-hidden="true"><AlertTriangle size={20} /></div>
            <div><h3 id="sa-deletion-confirm-title">Confirm permanent deletion</h3><p>Review the institution identity before continuing.</p></div>
            <button className="sa-deletion-dialog-close" type="button" aria-label="Close confirmation" disabled={isPending} onClick={() => setShowConfirmation(false)}><X size={18} /></button>
          </header>
          <div className="sa-deletion-dialog-identity"><span>Institution</span><strong>{selected.name}</strong><span>ID: {selected.id}</span><span>Code: {selected.code || "Not assigned"}</span></div>
          <p id="sa-deletion-confirm-description" className="sa-deletion-dialog-warning">This permanently removes this institution’s registry records. Retained billing and audit history will be preserved. If a record cannot be safely detached, the transaction will stop without applying partial changes.</p>
          <label htmlFor="deletion-name-confirmation">Type <strong>{selected.name}</strong> exactly to confirm</label>
          <input id="deletion-name-confirmation" name="institutionName" value={typedName} onChange={(event) => setTypedName(event.target.value)} autoComplete="off" />
          <footer className="sa-deletion-dialog-actions">
            <button className="sa-button sa-button-secondary" type="button" disabled={isPending} onClick={() => setShowConfirmation(false)}>Cancel</button>
            <button className="sa-button sa-button-danger" type="submit" disabled={!canDelete || isPending}>{isPending ? "Deleting institution…" : <><Trash2 size={16} aria-hidden="true" />Confirm deletion</>}</button>
          </footer>
        </section>
      </div>}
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
  if (normalized.includes("can't reach database server") || normalized.includes("p2010") || normalized.includes("database server is unreachable")) return "Fresh cleanup preview unavailable: the configured Super Admin database cannot be reached. No cached counts are shown and no fallback database was used.";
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
