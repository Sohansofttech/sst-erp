"use client";

import { useFormStatus } from "react-dom";
import { ExternalLink, LoaderCircle } from "lucide-react";

export function OpenInstitutionPortalButton({ compact = false }: { compact?: boolean }) {
  const { pending } = useFormStatus();
  const className = compact ? "sa-institution-action" : "sa-button sa-button-primary";
  return (
    <button type="submit" className={className} disabled={pending} aria-live="polite">
      {pending ? <LoaderCircle size={14} className="sa-spinner" aria-hidden="true" /> : <ExternalLink size={14} aria-hidden="true" />}
      <span>{pending ? "Opening portal…" : "Open Institution Portal"}</span>
    </button>
  );
}
