"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellOff, Eye, LoaderCircle, Pencil } from "lucide-react";
import { editAnnouncement, retryAnnouncementEmail, transitionAnnouncement, type AnnouncementRetryState, type AnnouncementTransitionState } from "@/app/super-admin/(protected)/[section]/actions";

export type AnnouncementDeliveryDetail = {
  platformInstitutionId: string;
  institutionName: string;
  status: string;
  skipReason?: string;
  targetRecipients: number;
  inAppRecipientCount: number;
  emailEligibleCount: number;
  emailAcceptedCount: number;
  emailFailedCount: number;
  emailPendingCount: number;
};

const transitionInitial: AnnouncementTransitionState = { success: false, message: "" };
const retryInitial: AnnouncementRetryState = { success: false, message: "" };

export function AnnouncementHistoryActions({
  id,
  title,
  body,
  status,
  deliveries,
}: {
  id: string;
  title: string;
  body: string;
  status: string;
  deliveries: AnnouncementDeliveryDetail[];
}) {
  const router = useRouter();
  const [transitionState, transitionAction, transitionPending] = useActionState(transitionAnnouncement, transitionInitial);
  const [retryState, retryAction, retryPending] = useActionState(retryAnnouncementEmail, retryInitial);

  useEffect(() => {
    if (!transitionState.message) return;
    if (transitionState.success) {
      toast.success("Announcement updated", { description: transitionState.message });
      router.refresh();
    } else {
      toast.error("Announcement update failed", { description: transitionState.message });
    }
  }, [router, transitionState.message, transitionState.success]);

  useEffect(() => {
    if (!retryState.message) return;
    if (retryState.success) toast.success("Email retry finished", { description: retryState.message });
    else toast.error("Email retry needs attention", { description: retryState.message });
    router.refresh();
  }, [retryState.message, retryState.success, router]);

  return <div className="sa-announcement-history-actions">
    <details className="sa-announcement-edit-details">
      <summary className="sa-announcement-action sa-announcement-action-secondary" title="Edit this announcement"><Pencil size={14} aria-hidden="true" />Edit notice</summary>
      <form className="sa-row-edit-form" action={editAnnouncement}>
        <input type="hidden" name="id" value={id} />
        <input name="title" defaultValue={title} required minLength={3} maxLength={160} aria-label="Announcement title" />
        <textarea name="body" defaultValue={body} required minLength={5} maxLength={5000} rows={3} aria-label="Announcement message" />
        <button className="sa-small-link">Save changes</button>
      </form>
    </details>
    <details className="sa-announcement-delivery-details">
      <summary className="sa-announcement-action sa-announcement-action-secondary" title="View recipient and email delivery results"><Eye size={14} aria-hidden="true" />View delivery details</summary>
      {deliveries.length === 0 ? <p className="sa-muted-copy">No delivery attempts have been recorded for this announcement.</p> : <div className="sa-announcement-delivery-list">
        {deliveries.map((delivery) => <article key={delivery.platformInstitutionId} className="sa-announcement-delivery-item">
          <div className="sa-announcement-delivery-heading"><strong>{delivery.institutionName}</strong><span className={`sa-announcement-status is-${delivery.status.toLowerCase()}`}>{delivery.status.toLowerCase()}</span></div>
          {delivery.skipReason && <p className="sa-form-message sa-form-error">{delivery.skipReason}</p>}
          <p>{delivery.targetRecipients} eligible user(s) · {delivery.inAppRecipientCount} in-app notification(s) · {delivery.emailEligibleCount} email recipient(s)</p>
          <p>Provider accepted: {delivery.emailAcceptedCount} · Failed: {delivery.emailFailedCount} · Pending: {delivery.emailPendingCount}</p>
          {delivery.emailFailedCount > 0 && status === "PUBLISHED" && <form action={retryAction}>
            <input type="hidden" name="announcementId" value={id} />
            <input type="hidden" name="institutionId" value={delivery.platformInstitutionId} />
            <button className="sa-small-link" disabled={retryPending}>{retryPending ? "Retrying…" : "Retry failed email"}</button>
          </form>}
        </article>)}
      </div>}
    </details>
    <form action={transitionAction} onSubmit={(event) => {
      const nextStatus = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      if (nextStatus?.value === "PUBLISHED" && !window.confirm(`Publish “${title}” to its saved audience? Existing in-app notifications will not be duplicated.`)) event.preventDefault();
      if (nextStatus?.value === "DEACTIVATED" && !window.confirm(`Deactivate “${title}”? Existing notification and delivery history will be preserved.`)) event.preventDefault();
    }}>
      <input type="hidden" name="id" value={id} />
      <button className={`sa-announcement-action ${status === "PUBLISHED" ? "sa-announcement-action-danger" : "sa-announcement-action-secondary"}`} name="status" value={status === "PUBLISHED" ? "DEACTIVATED" : "PUBLISHED"} disabled={transitionPending} title={status === "PUBLISHED" ? "Deactivate this announcement" : "Publish this announcement"} aria-busy={transitionPending}>
        {transitionPending ? <LoaderCircle className="sa-announcement-action-spinner" size={14} aria-hidden="true" /> : status === "PUBLISHED" ? <BellOff size={14} aria-hidden="true" /> : <Pencil size={14} aria-hidden="true" />}
        {transitionPending ? "Updating…" : status === "PUBLISHED" ? "Deactivate" : "Publish"}
      </button>
    </form>
  </div>;
}
