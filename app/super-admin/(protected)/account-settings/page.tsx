import Image from "next/image";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { prisma } from "@/lib/super-admin/prisma";
import db from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { AccountSettingsForms } from "./settings-forms";

export const metadata = { title: "Account Settings | Super Admin | SST-ERP" };

export default function SuperAdminAccountSettingsPage() {
  return (
    <Suspense fallback={
      <div className="sa-module-page sa-account-settings-page">
        <section className="sa-card sa-module-panel" role="status" aria-live="polite">Loading your account settings…</section>
      </div>
    }>
      <AccountSettingsContent />
    </Suspense>
  );
}

async function AccountSettingsContent() {
  // With Cache Components enabled, auth/JWT time checks and account queries
  // only run for an incoming request, never in the static shell.
  await connection();
  const actor = await requireSuperAdmin();
  if (!actor.id) throw new Error("The authenticated Super Admin account has no database identity.");

  const [platformUser, applicationUser, erpSession] = await Promise.all([
    prisma.platformUser.findUnique({
      where: { id: actor.id },
      select: { id: true, name: true, email: true, phone: true, status: true, platformRole: true, createdAt: true },
    }),
    db.user.findUnique({
      where: { id: actor.id },
      select: { id: true, email: true, role: true, platformRole: true, avatarUrl: true, lastLoginAt: true, createdAt: true },
    }),
    getSession(),
  ]);

  if (
    !platformUser || !applicationUser ||
    platformUser.email.trim().toLowerCase() !== actor.email?.trim().toLowerCase() ||
    applicationUser.email.trim().toLowerCase() !== actor.email?.trim().toLowerCase() ||
    platformUser.platformRole !== "SUPER_ADMIN" || platformUser.status !== "ACTIVE" ||
    (applicationUser.role !== "SUPER_ADMIN" && applicationUser.platformRole !== "SUPER_ADMIN")
  ) {
    throw new Error("The signed-in Super Admin profile could not be verified.");
  }

  const profileImage = applicationUser.avatarUrl && /^https:\/\//i.test(applicationUser.avatarUrl)
    ? applicationUser.avatarUrl
    : null;
  const initials = platformUser.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "SA";

  return (
    <div className="sa-module-page sa-account-settings-page">
      <header className="sa-page-intro">
        <div>
          <h2>Account Settings</h2>
          <p>Manage your own Super Admin profile and sign-in security.</p>
        </div>
      </header>

      <section className="sa-card sa-module-panel sa-account-profile-card" aria-labelledby="sa-personal-profile-title">
        <div className="sa-account-section-heading">
          <div className="sa-account-avatar" aria-hidden="true">
            {profileImage ? <Image src={profileImage} alt="" width={58} height={58} unoptimized /> : initials}
          </div>
          <div><h3 id="sa-personal-profile-title">Personal Profile</h3><p>These details belong to your signed-in account.</p></div>
        </div>
        <dl className="sa-account-readonly-grid">
          <div><dt>Email address</dt><dd>{platformUser.email}</dd><small>Email changes are managed through the account identity provider.</small></div>
          <div><dt>Profile image</dt><dd>{profileImage ? "Current profile image" : "No profile image set"}</dd><small>Profile image editing is not configured for platform accounts.</small></div>
        </dl>
        <AccountSettingsForms
          profile={{ name: platformUser.name, phone: platformUser.phone ?? "" }}
          passwordChangeAvailable={Boolean(erpSession)}
        />
      </section>

      <div className="sa-account-settings-grid">
        <section className="sa-card sa-module-panel" aria-labelledby="sa-account-security-title">
          <h3 id="sa-account-security-title">Account Security</h3>
          {erpSession ? (
            <p className="sa-account-note">Password changes verify your current password, apply the platform password policy, and revoke other active sessions.</p>
          ) : (
            <p className="sa-account-note">This account uses the connected identity provider for sign-in. Password changes are not available through the ERP password workflow for this session.</p>
          )}
          <p className="sa-account-note">Active session listing is not configured. Existing security controls revoke sessions after a password change.</p>
        </section>

        <section className="sa-card sa-module-panel" aria-labelledby="sa-notification-preferences-title">
          <h3 id="sa-notification-preferences-title">Notification Preferences</h3>
          <p className="sa-account-note">Per-account platform notification preferences are not currently configured. Existing platform notifications continue to follow platform delivery settings.</p>
        </section>

        <section className="sa-card sa-module-panel" aria-labelledby="sa-appearance-preferences-title">
          <h3 id="sa-appearance-preferences-title">Appearance Preferences</h3>
          <p className="sa-account-note">Per-account theme and display preferences are not currently configured.</p>
        </section>

        <section className="sa-card sa-module-panel" aria-labelledby="sa-account-information-title">
          <h3 id="sa-account-information-title">Account Information</h3>
          <dl className="sa-account-info-list">
            <div><dt>Role</dt><dd>{platformUser.platformRole.replaceAll("_", " ")}</dd></div>
            <div><dt>Status</dt><dd>{platformUser.status}</dd></div>
            <div><dt>Account created</dt><dd>{platformUser.createdAt.toLocaleDateString("en-IN", { dateStyle: "medium" })}</dd></div>
            <div><dt>Last login</dt><dd>{applicationUser.lastLoginAt ? applicationUser.lastLoginAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Not recorded"}</dd></div>
          </dl>
        </section>
      </div>
    </div>
  );
}
