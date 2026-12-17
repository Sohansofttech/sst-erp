"use client";

import { useActionState, useMemo, useState, type FormEvent } from "react";
import { Check, Search, X } from "lucide-react";
import { submitAnnouncement, type AnnouncementActionState } from "@/app/super-admin/(protected)/[section]/actions";

type InstitutionOption = { id: string; name: string; status: string };
const initialState: AnnouncementActionState = { error: null, success: null };

export function AnnouncementForm({ institutions }: { institutions: InstitutionOption[] }) {
  const [state, action, pending] = useActionState(submitAnnouncement, initialState);
  const [targetMode, setTargetMode] = useState<"all" | "selected">("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => institutions.filter(({ name }) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [institutions, search]);
  const selected = institutions.filter(({ id }) => selectedIds.includes(id));
  const toggle = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);

  return <form className="sa-card sa-form-card sa-announcement-form" action={action} onSubmit={(event: FormEvent<HTMLFormElement>) => {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value !== "publish") return;
    const audience = targetMode === "all" ? "all active, non-archived institutions" : `${selectedIds.length} selected institution(s)`;
    if (!window.confirm(`Publish “${(event.currentTarget.elements.namedItem("title") as HTMLInputElement)?.value.trim()}” to ${audience}? This creates in-app notifications and starts email delivery for eligible recipients.`)) event.preventDefault();
  }}>
    <header className="sa-announcement-heading"><div><span className="sa-eyebrow">PLATFORM COMMUNICATION</span><h3 className="sa-form-title">Create announcement</h3><p>Publish an in-platform notice for all institutions or a selected audience.</p></div></header>
    <div className="sa-announcement-fields">
      <label className="sa-announcement-title">Title<input name="title" required minLength={3} maxLength={160} placeholder="e.g. Scheduled maintenance" /></label>
      <label className="sa-announcement-message">Message<textarea name="body" required minLength={5} maxLength={5000} rows={5} placeholder="Write the announcement details" /></label>
      <label>Publish status<select name="publishStatus" defaultValue="draft"><option value="draft">Draft</option><option value="publish">Publish now</option></select></label>
      <label>Target audience<select name="targetMode" value={targetMode} onChange={(event) => { const mode = event.target.value as "all" | "selected"; setTargetMode(mode); if (mode === "all") setSelectedIds([]); }}><option value="all">All institutions</option><option value="selected">Selected institutions</option></select></label>
    </div>
    <fieldset className="sa-announcement-audience" disabled={targetMode === "all"}>
      <legend>Institutions {targetMode === "all" ? <span>Delivery includes active, non-archived institutions only</span> : <span>Select one or more</span>}</legend>
      <div className="sa-announcement-picker-tools"><label className="sa-announcement-search"><Search size={16} aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search institutions" aria-label="Search institutions" /></label><button type="button" className="sa-small-link" disabled={filtered.length === 0} onClick={() => setSelectedIds((current) => Array.from(new Set([...current, ...filtered.map(({ id }) => id)])))}>Select visible</button></div>
      <div className="sa-announcement-chips" aria-live="polite">{selected.length ? selected.map(({ id, name }) => <span className="sa-announcement-chip" key={id}>{name}<button type="button" aria-label={`Remove ${name}`} onClick={() => toggle(id)}><X size={14} /></button><input type="hidden" name="targetIds" value={id} /></span>) : <span className="sa-muted-copy">{targetMode === "all" ? "Institution selection is disabled for this audience." : "No institutions selected yet."}</span>}</div>
      {targetMode === "selected" && <div className="sa-announcement-options" role="group" aria-label="Select target institutions">{filtered.map(({ id, name, status }) => <label key={id}><input type="checkbox" checked={selectedIds.includes(id)} onChange={() => toggle(id)} />{name}<span className={`sa-announcement-institution-status is-${status.toLowerCase()}`}>{status.toLowerCase()}</span></label>)}{filtered.length === 0 && <p className="sa-muted-copy">No institutions match this search.</p>}</div>}
      {targetMode === "selected" && selectedIds.length === 0 && <p className="sa-form-message sa-form-error" role="alert">Select at least one institution before saving or publishing.</p>}
    </fieldset>
    <p className="sa-form-help">In-app notifications follow recipient preferences. Email attempts use the configured provider, and provider acceptance is reported separately from inbox delivery.</p>
    {state.error && <p className="sa-form-message sa-form-error" role="alert">{state.error}</p>}{state.success && <p className="sa-form-message sa-form-success" role="status"><Check size={16} />{state.success}</p>}
    <div className="sa-announcement-actions"><button className="sa-button sa-button-secondary" name="intent" value="draft" disabled={pending || (targetMode === "selected" && selectedIds.length === 0)}>{pending ? "Saving…" : "Save Draft"}</button><button className="sa-button sa-button-primary" name="intent" value="publish" disabled={pending || (targetMode === "selected" && selectedIds.length === 0)}>{pending ? "Publishing…" : "Publish Announcement"}</button></div>
  </form>;
}
