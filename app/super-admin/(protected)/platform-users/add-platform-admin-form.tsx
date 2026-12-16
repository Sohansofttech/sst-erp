"use client";

import { useActionState } from "react";
import { UserPlus } from "lucide-react";
import { createPlatformAdmin, type AddPlatformAdminState } from "./actions";

const initialState: AddPlatformAdminState = { success: false, message: "" };

export function AddPlatformAdminForm() {
  const [state, action, pending] = useActionState(createPlatformAdmin, initialState);

  return (
    <details className="sa-add-admin">
      <summary className="sa-button sa-button-primary"><UserPlus size={16} /> Add Admin</summary>
      <div className="sa-card sa-add-admin-panel">
        <h3>Invite a platform administrator</h3>
        <p>They will receive an invitation link and set up access through the existing Super Admin sign-in flow.</p>
        <form action={action} className="sa-add-admin-form">
          <label>Full name<input name="fullName" autoComplete="name" required minLength={2} maxLength={160} /></label>
          <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
          <label>Platform role<select name="platformRole" defaultValue="SUPER_ADMIN"><option value="SUPER_ADMIN">Super Admin</option></select></label>
          <label>Account status<select name="status" defaultValue="ACTIVE"><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="LOCKED">Locked</option></select></label>
          <button type="submit" className="sa-button sa-button-primary" disabled={pending}>{pending ? "Sending invitation..." : "Send invitation"}</button>
        </form>
        {state.message && <p className={`sa-add-admin-message ${state.success ? "is-success" : "is-error"}`} role={state.success ? "status" : "alert"}>{state.message}</p>}
      </div>
    </details>
  );
}
