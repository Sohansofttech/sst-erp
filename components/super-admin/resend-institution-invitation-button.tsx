"use client";

import { useActionState } from "react";
import { Mail } from "lucide-react";
import {
  resendInstitutionInvitationAction,
  type ResendInstitutionInvitationState,
} from "@/app/super-admin/(protected)/institutions/actions";

const initialState: ResendInstitutionInvitationState = { success: false, message: "" };

export function ResendInstitutionInvitationButton({
  institutionId,
  compact = false,
  disabled = false,
  disabledReason,
}: {
  institutionId: string;
  compact?: boolean;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const [state, action, pending] = useActionState(resendInstitutionInvitationAction, initialState);

  return <div className={`sa-invitation-resend${compact ? " sa-invitation-resend-compact" : ""}`}>
    <form action={action}>
      <input type="hidden" name="institutionId" value={institutionId} />
      <button className="sa-button sa-button-secondary" disabled={disabled || pending} type="submit">
        <Mail size={15} aria-hidden="true" />
        {pending ? "Sending invitation…" : "Resend Invitation"}
      </button>
    </form>
    {disabledReason && <p className="sa-form-help">{disabledReason}</p>}
    {state.message && <p className={`sa-form-message ${state.success ? "sa-form-success" : "sa-form-error"}`} role={state.success ? "status" : "alert"}>{state.message}</p>}
  </div>;
}
