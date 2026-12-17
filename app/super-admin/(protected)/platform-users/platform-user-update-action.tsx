"use client";

import { useActionState } from "react";
import { updatePlatformUser, type PlatformUserUpdateState } from "../[section]/actions";

const initialState: PlatformUserUpdateState = { success: false, message: "" };

export function PlatformUserUpdateAction({
  userId,
  name,
  role,
  status,
}: {
  userId: string;
  name: string;
  role: string;
  status: string;
}) {
  const [state, action, pending] = useActionState(updatePlatformUser, initialState);

  return (
    <form className="sa-row-action-form" action={action}>
      <input type="hidden" name="id" value={userId} />
      <input name="name" defaultValue={name} required minLength={2} maxLength={160} aria-label="User name" />
      <select name="platformRole" defaultValue={role} aria-label="Platform role">
        <option value="NONE">No platform role</option>
        <option value="SUPER_ADMIN">Super Admin</option>
      </select>
      <select name="status" defaultValue={status} aria-label="Account status">
        <option value="ACTIVE">ACTIVE</option>
        <option value="INACTIVE">INACTIVE</option>
        <option value="LOCKED">LOCKED</option>
      </select>
      <button className="sa-small-link" disabled={pending} type="submit">{pending ? "Saving…" : "Save user"}</button>
      {state.message && <p className={`sa-add-admin-message sa-platform-user-action-message ${state.success ? "is-success" : "is-error"}`} role={state.success ? "status" : "alert"}>{state.message}</p>}
    </form>
  );
}
