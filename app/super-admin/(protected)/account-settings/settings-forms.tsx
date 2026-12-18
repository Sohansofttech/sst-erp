"use client";

import { useActionState, useState } from "react";
import { updateOwnProfile, type ProfileActionState } from "./actions";

const initialProfileState: ProfileActionState = { success: false, message: "" };

export function AccountSettingsForms({
  profile,
  passwordChangeAvailable,
}: {
  profile: { name: string; phone: string };
  passwordChangeAvailable: boolean;
}) {
  const [profileState, profileAction, profilePending] = useActionState(updateOwnProfile, initialProfileState);
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ success: boolean; text: string } | null>(null);

  async function changePassword(formData: FormData) {
    setPasswordPending(true);
    setPasswordMessage(null);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          currentPassword: formData.get("currentPassword"),
          newPassword: formData.get("newPassword"),
          confirmPassword: formData.get("confirmPassword"),
        }),
      });
      const result = await response.json() as { success?: boolean; message?: string; error?: string };
      if (!response.ok || !result.success) throw new Error(result.error || "Password could not be changed.");
      setPasswordMessage({ success: true, text: result.message || "Password changed successfully." });
      (document.getElementById("sa-password-change-form") as HTMLFormElement | null)?.reset();
    } catch (error) {
      setPasswordMessage({ success: false, text: error instanceof Error ? error.message : "Password could not be changed. Please try again." });
    } finally {
      setPasswordPending(false);
    }
  }

  return (
    <div className="sa-account-forms">
      <form className="sa-account-form" action={profileAction}>
        <h4>Edit personal details</h4>
        <div className="sa-account-form-grid">
          <label htmlFor="sa-profile-name">Name<input id="sa-profile-name" name="name" defaultValue={profile.name} maxLength={120} required /></label>
          <label htmlFor="sa-profile-phone">Phone number<input id="sa-profile-phone" name="phone" type="tel" defaultValue={profile.phone} maxLength={40} autoComplete="tel" /></label>
        </div>
        {profileState.message && <p className={`sa-account-feedback ${profileState.success ? "is-success" : "is-error"}`} role={profileState.success ? "status" : "alert"}>{profileState.message}</p>}
        <div className="sa-account-form-actions">
          <button className="sa-button sa-button-primary" type="submit" disabled={profilePending}>{profilePending ? "Saving…" : "Save Changes"}</button>
          <button className="sa-button sa-button-secondary" type="reset" disabled={profilePending}>Cancel</button>
        </div>
      </form>

      {passwordChangeAvailable && (
        <form id="sa-password-change-form" className="sa-account-form" onSubmit={(event) => { event.preventDefault(); void changePassword(new FormData(event.currentTarget)); }}>
          <h4>Change password</h4>
          <div className="sa-account-form-grid sa-account-password-form-grid">
            <label htmlFor="sa-current-password">Current password<input id="sa-current-password" name="currentPassword" type="password" autoComplete="current-password" required /></label>
            <label htmlFor="sa-new-password">New password<input id="sa-new-password" name="newPassword" type="password" autoComplete="new-password" minLength={12} required /></label>
            <label htmlFor="sa-confirm-password">Confirm new password<input id="sa-confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required /></label>
          </div>
          {passwordMessage && <p className={`sa-account-feedback ${passwordMessage.success ? "is-success" : "is-error"}`} role={passwordMessage.success ? "status" : "alert"}>{passwordMessage.text}</p>}
          <div className="sa-account-form-actions"><button className="sa-button sa-button-primary" type="submit" disabled={passwordPending}>{passwordPending ? "Updating…" : "Update Password"}</button></div>
        </form>
      )}
    </div>
  );
}
