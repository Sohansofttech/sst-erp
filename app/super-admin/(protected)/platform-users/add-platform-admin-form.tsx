"use client";

import { useActionState, useState } from "react";
import { UserPlus } from "lucide-react";
import { assignExistingPlatformAdminRole, createPlatformAdmin, type AddPlatformAdminState, type AssignPlatformAdminState } from "./actions";

const initialState: AddPlatformAdminState = { success: false, message: "" };
const initialRoleState: AssignPlatformAdminState = { success: false, message: "" };

export function AddPlatformAdminForm({ title, description }: { title: string; description: string }) {
  const [state, action, pending] = useActionState(createPlatformAdmin, initialState);
  const [roleState, roleAction, rolePending] = useActionState(assignExistingPlatformAdminRole, initialRoleState);
  const [isOpen, setIsOpen] = useState(false);
  const [lookupDirty, setLookupDirty] = useState(false);
  const [roleFeedbackDirty, setRoleFeedbackDirty] = useState(false);

  return (
    <section className="sa-platform-user-header">
      <div className="sa-page-intro sa-platform-user-heading">
        <div><h2>{title}</h2><p>{description}</p></div>
        <button
          type="button"
          className="sa-button sa-button-primary"
          aria-expanded={isOpen}
          aria-controls="platform-admin-invitation"
          onClick={() => setIsOpen((open) => !open)}
        ><UserPlus size={16} /> Add Admin</button>
      </div>
      {isOpen && <div className="sa-card sa-add-admin-panel" id="platform-admin-invitation">
        <h3>Invite a platform administrator</h3>
        <p>They will receive an invitation link and set up access through the existing Super Admin sign-in flow.</p>
        <form action={action} className="sa-add-admin-form" onSubmit={() => setLookupDirty(false)}>
          <label>Full name<input name="fullName" autoComplete="name" required minLength={2} maxLength={160} /></label>
          <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} onChange={() => { setLookupDirty(true); setRoleFeedbackDirty(true); }} /></label>
          <label>Platform role<select name="platformRole" defaultValue="SUPER_ADMIN"><option value="SUPER_ADMIN">Super Admin</option></select></label>
          <label>Account status<select name="status" defaultValue="ACTIVE"><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="LOCKED">Locked</option></select></label>
          <button type="submit" className="sa-button sa-button-primary" disabled={pending}>{pending ? "Sending invitation..." : "Send invitation"}</button>
        </form>
        {!pending && !lookupDirty && state.message && <p className={`sa-add-admin-message ${state.success ? "is-success" : state.existingAccount ? "is-neutral" : "is-error"}`} role={state.success ? "status" : state.existingAccount ? "status" : "alert"}>{state.message}</p>}
        {!pending && !lookupDirty && state.existingAccount && <aside className="sa-platform-existing-account" aria-live="polite">
          <h4>{state.existingAccount.kind.replaceAll("_", " ")}</h4>
          <dl>
            <div><dt>Name</dt><dd>{state.existingAccount.name}</dd></div>
            <div><dt>Email</dt><dd>{state.existingAccount.email}</dd></div>
            <div><dt>Role</dt><dd>{state.existingAccount.role}</dd></div>
            <div><dt>Account status</dt><dd>{state.existingAccount.status}</dd></div>
          </dl>
          <p>{state.existingAccount.message}</p>
          {state.existingAccount.canAssignPlatformRole && state.existingAccount.id && <form action={roleAction} onSubmit={() => setRoleFeedbackDirty(false)}>
            <input type="hidden" name="id" value={state.existingAccount.id} />
            <input type="hidden" name="email" value={state.existingAccount.email} />
            <button type="submit" className="sa-button sa-button-secondary" disabled={rolePending}>{rolePending ? "Updating role…" : "Assign Super Admin role to this account"}</button>
            {!roleFeedbackDirty && !rolePending && roleState.message && <p className={`sa-add-admin-message ${roleState.success ? roleState.notificationSent === false ? "is-warning" : "is-success" : "is-error"}`} role={roleState.success ? "status" : "alert"}>{roleState.message}</p>}
          </form>}
        </aside>}
      </div>}
    </section>
  );
}
