"use client";

import { useActionState } from "react";
import { reactivateApprovedComplimentaryTrial } from "@/app/super-admin/(protected)/[section]/actions";

const initialState = { success: false, message: "" };

export function ApprovedTrialReactivationAction({
  institutionId,
  subscriptionId,
}: {
  institutionId: string;
  subscriptionId: string;
}) {
  const [state, formAction, pending] = useActionState(reactivateApprovedComplimentaryTrial, initialState);

  return (
    <div className="sa-approved-trial-reactivation">
      <form
        action={formAction}
        onSubmit={(event) => {
          if (!window.confirm(
            "Reactivate the existing complimentary Trial for SCA (PR101) through 31 January 2027? The unpaid ₹2,999/month Test plan and all billing records will remain unchanged.",
          )) event.preventDefault();
        }}
      >
        <input type="hidden" name="institutionId" value={institutionId} />
        <input type="hidden" name="subscriptionId" value={subscriptionId} />
        <button className="sa-small-link" type="submit" disabled={pending}>
          {pending ? "Reactivating Trial…" : "Reactivate approved Trial"}
        </button>
      </form>
      {state.message && (
        <p className={state.success ? "sa-approved-trial-success" : "sa-approved-trial-error"} role="status" aria-live="polite">
          {state.message}
        </p>
      )}
    </div>
  );
}
