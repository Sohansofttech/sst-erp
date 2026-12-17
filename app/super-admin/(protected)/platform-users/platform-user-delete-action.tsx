"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deletePlatformAdminAccount, type DeletePlatformAdminState } from "./actions";

const initialState: DeletePlatformAdminState = { success: false, message: "" };

export function PlatformUserDeleteAction({ userId, name, email }: { userId: string; name: string; email: string }) {
  const [state, action, pending] = useActionState(deletePlatformAdminAccount, initialState);
  const router = useRouter();

  useEffect(() => {
    if (!state.message) return;
    if (state.success) {
      toast.success("Platform administrator access removed", { description: state.message });
      router.refresh();
      return;
    }
    toast.error("Could not remove platform administrator access", { description: state.message });
  }, [router, state.message, state.success]);

  return <div className="sa-platform-user-delete">
    <form action={action} onSubmit={(event) => {
      if (!window.confirm(`Remove platform administrator access for ${name} (${email})?\n\nIf this account has related records, its identity and history will be retained and only platform access will be removed.`)) {
        event.preventDefault();
      }
    }}>
      <input name="id" type="hidden" value={userId} />
      <input name="email" type="hidden" value={email} />
      <button className="sa-small-link sa-danger-link" disabled={pending} type="submit">{pending ? "Removing…" : "Delete"}</button>
    </form>
    {state.message && <span className={`sa-add-admin-message ${state.success ? "is-success" : "is-error"}`} role={state.success ? "status" : "alert"}>{state.message}</span>}
  </div>;
}
