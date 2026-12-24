"use client";

import { useActionState } from "react";
import { renewSubscriptionWithFeedback } from "@/app/super-admin/(protected)/[section]/actions";

const initialState = { success: false, message: "" };

export function SubscriptionRenewalAction({ subscriptionId }: { subscriptionId: string }) {
  const [state, formAction, pending] = useActionState(renewSubscriptionWithFeedback, initialState);

  return (
    <div className="sa-subscription-renewal-action">
      <form
        action={formAction}
        onSubmit={(event) => {
          if (!window.confirm("Renew this eligible zero-price subscription?")) event.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={subscriptionId} />
        <button className="sa-small-link" type="submit" disabled={pending}>
          {pending ? "Renewing…" : "Renew"}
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
