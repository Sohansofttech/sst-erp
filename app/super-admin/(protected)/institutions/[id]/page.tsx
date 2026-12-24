import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  archiveInstitution,
  revokeInstitutionInvitation,
  setInstitutionFeatureOverride,
  setPrimaryInstitution,
  updateInstitutionStatus,
  createInstitutionDivision,
  updateInstitutionDivisionStatus,
  setDefaultInstitutionDivision,
  archiveInstitutionDivision,
  openInstitutionSupportPortal,
} from "../actions";
import { getInstitutionPortalUrl } from "@/lib/super-admin/institution-portal";
import { ProvisionAdminForm } from "@/components/super-admin/provision-admin-form";
import { EditInstitutionForm } from "@/components/super-admin/edit-institution-form";
import { DestructiveActionDialog } from "@/components/super-admin/destructive-action-dialog";
import { connection } from "next/server";
import {
  describeInstitutionType,
  DIVISION_TYPE_LABELS,
  getAllowedDivisionTypesForInstitution,
  getDefaultDivisionTypeForInstitution,
} from "@/lib/institution-type-config";
import { randomUUID } from "node:crypto";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";
import { OpenInstitutionPortalButton } from "@/components/super-admin/open-institution-portal-button";
import { z } from "zod";
import { ResendInstitutionInvitationButton } from "@/components/super-admin/resend-institution-invitation-button";
import { ArrowLeft } from "lucide-react";

export const instant = false;

export default async function InstitutionDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  scheduleSuperAdminPageTiming(randomUUID(), "institution_detail", startSuperAdminTimer());
  await requireSuperAdmin();
  const rawId = (await params).id;
  const parsedId = z.uuid().safeParse(rawId);
  if (!parsedId.success) notFound();
  const id = parsedId.data;
  const institution = await prisma.platformInstitution.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      code: true,
      category: true,
      slug: true,
      type: true,
      status: true,
      email: true,
      phone: true,
      address: true,
      city: true,
      state: true,
      postalCode: true,
      country: true,
      website: true,
      provisioningStatus: true,
      primaryAdminUserId: true,
      archivedAt: true,
      createdAt: true,
      invitations: {
        take: 10,
        orderBy: { createdAt: "desc" },
        select: { id: true, email: true, status: true, expiresAt: true, sentAt: true, acceptedAt: true },
      },
      memberships: {
        take: 20,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          user: { select: { id: true, name: true, email: true, status: true, emailVerifiedAt: true } },
        },
      },
      subscriptions: {
        take: 10,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          startsAt: true,
          plan: { select: { name: true } },
        },
      },
      usageMetrics: {
        take: 10,
        orderBy: { measuredAt: "desc" },
        select: { id: true, metric: true, value: true, unit: true, measuredAt: true, source: true },
      },
      featureOverrides: {
        select: {
          featureId: true,
          enabled: true,
          reason: true,
          expiresAt: true,
          feature: { select: { name: true } },
        },
      },
      auditLogs: {
        take: 10,
        orderBy: { createdAt: "desc" },
        select: { id: true, action: true, createdAt: true, result: true },
      },
      domains: {
        where: { status: { not: "REMOVED" } },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, domain: true, status: true },
      },
      branding: {
        select: { displayName: true, logoUrl: true, primaryColor: true, secondaryColor: true },
      },
    },
  });
  if (!institution) notFound();
  const [featuresResult, primarySettingResult, divisionsResult] = await Promise.allSettled([
    prisma.platformFeature.findMany({ where: { isAvailable: true }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 200 }),
    prisma.platformSetting.findUnique({ where: { key: "primary_institution_id" } }),
    prisma.institutionDivision.findMany({
      where: { institutionId: id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
  ]);

  const secondaryWarnings: string[] = [];
  const features = featuresResult.status === "fulfilled" ? featuresResult.value : [];
  const primarySetting = primarySettingResult.status === "fulfilled" ? primarySettingResult.value : null;
  const divisions = divisionsResult.status === "fulfilled" ? divisionsResult.value : [];

  if (featuresResult.status === "rejected") {
    console.error(`[SuperAdmin] Failed to load institution ${id} feature options`, featuresResult.reason);
    secondaryWarnings.push("Feature options could not be loaded.");
  }
  if (primarySettingResult.status === "rejected") {
    console.error(`[SuperAdmin] Failed to load institution ${id} primary setting`, primarySettingResult.reason);
    secondaryWarnings.push("Default portal institution status could not be verified.");
  }
  if (divisionsResult.status === "rejected") {
    console.error(`[SuperAdmin] Failed to load institution ${id} divisions`, divisionsResult.reason);
    secondaryWarnings.push("Educational divisions could not be loaded.");
  }
  const isPrimary = primarySetting?.value === id;
  const activeDefaultDivision =
    divisions.find((d) => d.isDefault && d.status === "ACTIVE") ||
    divisions.find((d) => d.status === "ACTIVE") ||
    divisions[0];
  const allowedDivisionTypes = getAllowedDivisionTypesForInstitution(institution.type);
  const resolvedDefaultDivisionType =
    activeDefaultDivision && allowedDivisionTypes.includes(activeDefaultDivision.type)
      ? activeDefaultDivision.type
      : getDefaultDivisionTypeForInstitution(institution.type, institution.category);
  const editableInstitution = {
    id: institution.id,
    name: institution.name,
    code: institution.code,
    slug: institution.slug,
    type: institution.type,
    category: institution.category,
    defaultDivisionType: resolvedDefaultDivisionType,
    email: institution.email,
    phone: institution.phone,
    address: institution.address,
    city: institution.city,
    state: institution.state,
    postalCode: institution.postalCode,
    country: institution.country,
    website: institution.website,
  };
  const portalUrl = getInstitutionPortalUrl({
    id: institution.id,
    name: institution.name,
    code: institution.code,
    slug: institution.slug,
    type: institution.type,
  });
  const primaryAdmin = institution.memberships.find(({ user }) => user.id === institution.primaryAdminUserId);
  const activationComplete = institution.provisioningStatus === "ACTIVATED" || institution.invitations.some(({ status, acceptedAt }) => status === "ACCEPTED" || Boolean(acceptedAt)) || Boolean(primaryAdmin?.user.emailVerifiedAt);
  const invitationResendDisabledReason = activationComplete
    ? "The institution administrator is already activated."
    : institution.archivedAt
      ? "Archived institutions cannot receive administrator invitations."
      : institution.status === "SUSPENDED"
        ? "Reactivate this institution before resending its administrator invitation."
        : !primaryAdmin?.user.email
          ? "Configure a primary administrator with a valid email before resending."
          : undefined;
  return <div className="sa-module-page sa-institution-details-page">
    <Link href="/super-admin/institutions" className="sa-button sa-button-secondary sa-institution-back-link"><ArrowLeft size={15} aria-hidden="true" />Back to Institutions</Link>
    <header className="sa-card sa-institution-hero">
      <div className="sa-institution-hero-copy">
        <p className="sa-institution-eyebrow">Institution overview</p>
        <div className="sa-institution-title-row">
          <h2>{institution.name}</h2>
          <span className={`sa-status-badge sa-status-${institution.status.toLowerCase()}`}>{institution.status}</span>
        </div>
        {institution.category && <p className="sa-institution-category">{institution.category}</p>}
        <div className="sa-institution-meta">
          <span><strong>Institution code</strong>{institution.code ?? "Not configured"}</span>
          <span><strong>Type</strong>{describeInstitutionType(institution.type)}</span>
          <span><strong>Educational division</strong>{DIVISION_TYPE_LABELS[resolvedDefaultDivisionType]}</span>
          <span><strong>Registered</strong>{institution.createdAt.toLocaleDateString("en-IN")}</span>
        </div>
      </div>
      <div className="sa-institution-hero-actions">
        {isPrimary && <span className="sa-institution-default-badge" role="status">Default Portal Institution</span>}
        {!institution.archivedAt && <ResendInstitutionInvitationButton compact institutionId={institution.id} disabled={Boolean(invitationResendDisabledReason)} disabledReason={invitationResendDisabledReason} />}
        {!institution.archivedAt && (
          <>
            {!isPrimary && (
              <form action={setPrimaryInstitution}>
                <input type="hidden" name="id" value={id} />
                <button type="submit" className="sa-button sa-button-secondary">Set as Default Portal</button>
              </form>
            )}
            <form action={openInstitutionSupportPortal}>
              <input type="hidden" name="institutionId" value={institution.id} />
              <OpenInstitutionPortalButton />
            </form>
            <div className="sa-institution-lifecycle-actions">
              <DestructiveActionDialog
                action={updateInstitutionStatus}
                buttonText={institution.status === "ACTIVE" ? "Suspend Institution" : "Activate Institution"}
                buttonClass={`sa-button ${institution.status === "ACTIVE" ? "sa-button-warning" : "sa-button-secondary"}`}
                dialogTitle={institution.status === "ACTIVE" ? "Suspend Institution" : "Activate Institution"}
                dialogDescription={
                  institution.status === "ACTIVE"
                    ? `Are you sure you want to suspend "${institution.name}"? Users belonging to this institution will immediately lose access to their portals until it is reactivated.`
                    : `Are you sure you want to reactivate "${institution.name}"? This will restore portal access for users in this institution.`
                }
                confirmButtonText={institution.status === "ACTIVE" ? "Suspend Institution" : "Activate Institution"}
                isDestructive={institution.status === "ACTIVE"}
              >
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="status" value={institution.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"} />
              </DestructiveActionDialog>
              <DestructiveActionDialog
                action={archiveInstitution}
                buttonText="Archive Institution"
                buttonClass="sa-button sa-button-danger"
                dialogTitle="Archive Institution"
                dialogDescription={`Archiving "${institution.name}" is a critical operation. It will permanently disable portal access, suspend all subscriptions, and mark this tenant as archived.`}
                confirmButtonText="Archive Institution"
                confirmInputMatch={institution.name}
                confirmInputLabel={`Type the institution name "${institution.name}" to confirm archival:`}
                isDestructive={true}
              >
                <input type="hidden" name="id" value={id} />
              </DestructiveActionDialog>
            </div>
          </>
        )}
      </div>
    </header>
    {institution.archivedAt && <p className="sa-form-message sa-warning-box">Archived on {institution.archivedAt.toLocaleDateString("en-IN")}.</p>}
    {secondaryWarnings.length > 0 && (
      <div className="sa-form-message sa-warning-box" role="alert">
        <strong>Some secondary details could not be loaded.</strong>
        <div>{secondaryWarnings.join(" ")}</div>
      </div>
    )}
    <section className="sa-card sa-institution-portal-card" aria-labelledby="institution-portal-access-title">
      <div className="sa-institution-card-heading">
        <div>
          <h3 id="institution-portal-access-title">Institution Portal Access</h3>
          <p>Portal address and domain configuration for this institution.</p>
        </div>
      </div>
      <div className="sa-institution-portal-layout">
        <dl className="sa-institution-portal-details">
          <div><dt>Institution name</dt><dd>{institution.name}</dd></div>
          <div><dt>Institution code</dt><dd>{institution.code ?? "Not configured"}</dd></div>
          <div><dt>Institution type</dt><dd>{describeInstitutionType(institution.type)}</dd></div>
          <div className="sa-institution-domain-detail">
            <dt>Domain / subdomain status</dt>
            <dd>
              {institution.domains.length
                ? institution.domains.map((domain) => (
                  <span className="sa-institution-domain-status" key={domain.id}>
                    <strong>{domain.domain}</strong>
                    <span>{domain.status}</span>
                  </span>
                ))
                : <span className="sa-muted-copy">No domain configured</span>}
            </dd>
          </div>
        </dl>
        <div className="sa-institution-portal-actions">
          <div className="sa-institution-portal-url">
            <span>Current portal URL</span>
            <code>{portalUrl}</code>
          </div>
          <div className="sa-institution-portal-buttons">
            <form action={openInstitutionSupportPortal}>
              <input type="hidden" name="institutionId" value={institution.id} />
              <OpenInstitutionPortalButton />
            </form>
            <Link className="sa-button sa-button-secondary" href="/super-admin/domains">Manage Domain</Link>
          </div>
        </div>
      </div>
    </section>
    <section className="sa-card sa-module-panel" aria-labelledby="institution-branding-title">
      <h3 id="institution-branding-title">Institution branding</h3>
      {institution.branding ? (
        <div className="sa-detail-row">
          <strong>{institution.branding.displayName || institution.name}</strong>
          <span>
            {institution.branding.logoUrl ? `Logo configured · ` : "No logo configured · "}
            Primary {institution.branding.primaryColor} · Secondary {institution.branding.secondaryColor}
          </span>
        </div>
      ) : <p className="sa-muted-copy">No branding configuration is stored.</p>}
    </section>
    <section className="sa-institution-edit-section" aria-labelledby="institution-details-title">
      <div className="sa-institution-card-heading">
        <div>
          <h3 id="institution-details-title">Institution details</h3>
          <p>Update institution identity, contact details, address and configuration.</p>
        </div>
      </div>
      <EditInstitutionForm institution={editableInstitution} />
    </section>
    <div className="sa-module-grid">
      <section className="sa-card sa-module-panel" style={{ gridColumn: "1 / -1" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
          <div>
            <h3 style={{ margin: 0 }}>Educational Divisions ({divisions.length})</h3>
            <p className="sa-muted-copy" style={{ margin: "0.25rem 0 0" }}>
              Schools, Colleges, and Academies configured under this institution.
            </p>
          </div>
        </div>

        {divisions.length ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1rem" }}>
            {divisions.map((div) => (
              <div
                key={div.id}
                className="sa-detail-row"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.75rem",
                  background: "var(--sa-background, #f9fafb)",
                  borderRadius: "6px",
                  border: "1px solid var(--sa-border, #e5e7eb)",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <strong>{div.name}</strong>
                    <span style={{ fontSize: "0.75rem", padding: "0.1rem 0.4rem", borderRadius: "4px", background: "#e0e7ff", color: "#3730a3", fontWeight: 600 }}>
                      {div.code}
                    </span>
                    <span style={{ fontSize: "0.75rem", padding: "0.1rem 0.4rem", borderRadius: "4px", background: "#f3f4f6", color: "#4b5563" }}>
                      {div.type}
                    </span>
                    {div.isDefault && (
                      <span style={{ fontSize: "0.75rem", padding: "0.1rem 0.4rem", borderRadius: "4px", background: "#fef3c7", color: "#92400e", fontWeight: 600 }}>
                        ★ Default
                      </span>
                    )}
                    <span className={`sa-status-badge sa-status-${div.status.toLowerCase()}`}>
                      {div.status}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "0.25rem" }}>
                    /{div.slug}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "0.5rem" }}>
                  {!div.isDefault && div.status === "ACTIVE" && (
                    <form action={setDefaultInstitutionDivision}>
                      <input type="hidden" name="institutionId" value={institution.id} />
                      <input type="hidden" name="divisionId" value={div.id} />
                      <button type="submit" className="sa-button sa-button-secondary" style={{ padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}>
                        Set Default
                      </button>
                    </form>
                  )}
                  <DestructiveActionDialog
                    action={updateInstitutionDivisionStatus}
                    buttonText={div.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    buttonClass="sa-button sa-button-secondary"
                    buttonStyle={{ padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}
                    dialogTitle={div.status === "ACTIVE" ? "Deactivate Division" : "Activate Division"}
                    dialogDescription={
                      div.status === "ACTIVE"
                        ? `Are you sure you want to deactivate the "${div.name}" division? Students and staff linked to this division will not be able to access division-specific resources.`
                        : `Are you sure you want to activate the "${div.name}" division?`
                    }
                    confirmButtonText={div.status === "ACTIVE" ? "Deactivate Division" : "Activate Division"}
                    isDestructive={div.status === "ACTIVE"}
                  >
                    <input type="hidden" name="institutionId" value={institution.id} />
                    <input type="hidden" name="divisionId" value={div.id} />
                    <input type="hidden" name="status" value={div.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"} />
                  </DestructiveActionDialog>
                  {div.status !== "ARCHIVED" && (
                    <DestructiveActionDialog
                      action={archiveInstitutionDivision}
                      buttonText="Archive"
                      buttonClass="sa-button sa-button-danger"
                      buttonStyle={{ padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}
                      dialogTitle="Archive Educational Division"
                      dialogDescription={`Archiving division "${div.name}" will make it inactive and hide it from active selections. Associated class records will be retained.`}
                      confirmButtonText="Archive Division"
                      confirmInputMatch={div.name}
                      confirmInputLabel={`Type the division name "${div.name}" to confirm archival:`}
                      isDestructive={true}
                    >
                      <input type="hidden" name="institutionId" value={institution.id} />
                      <input type="hidden" name="divisionId" value={div.id} />
                    </DestructiveActionDialog>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="sa-muted-copy" style={{ marginBottom: "1rem" }}>
            No educational divisions registered. Add a division below.
          </p>
        )}

        <form
          className="sa-form-grid sa-compact-form"
          style={{ marginTop: "1rem", borderTop: "1px solid var(--sa-border, #e5e7eb)", paddingTop: "0.75rem" }}
          action={createInstitutionDivision}
        >
          <input type="hidden" name="institutionId" value={institution.id} />
          <label>
            Division Name
            <input name="name" placeholder="e.g. High School Wing, Engineering College" required />
          </label>
          <label>
            Division Code (optional)
            <input name="code" placeholder="e.g. SCH-01, ENG-01" />
          </label>
          <label>
            Division Type
            <select name="type" required defaultValue={resolvedDefaultDivisionType}>
              {allowedDivisionTypes.map((divType) => (
                <option key={divType} value={divType}>
                  {DIVISION_TYPE_LABELS[divType]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Brand Accent Color (Hex)
            <input name="brandColor" defaultValue="#2563eb" placeholder="#2563eb" />
          </label>
          <label>
            Description (optional)
            <input name="description" placeholder="Brief division overview" />
          </label>
          <label>
            Set as Default
            <select name="isDefault" defaultValue={divisions.length === 0 ? "true" : "false"}>
              <option value="false">No</option>
              <option value="true">Yes</option>
            </select>
          </label>
          <div style={{ gridColumn: "1 / -1", marginTop: "0.5rem" }}>
            <button className="sa-button sa-button-primary">Add Educational Division</button>
          </div>
        </form>
      </section>
      <section className="sa-card sa-module-panel sa-institution-admin-access">
        <h3>Institution administrators &amp; invitations</h3>
        <div className="sa-detail-row"><strong>Provisioning status</strong><span>{institution.provisioningStatus}</span></div>
        {institution.memberships.length
          ? institution.memberships.map((membership) => <div className="sa-detail-row" key={membership.id}><strong>{membership.user.name}</strong><span>{membership.user.email} · {membership.status}</span></div>)
          : <p className="sa-muted-copy">No members are associated with this institution.</p>}
        {institution.invitations.map((invitation) => <div className="sa-detail-row" key={invitation.id}><strong>{invitation.email}</strong><span>{invitation.status} · expires {invitation.expiresAt.toLocaleString("en-IN")} {invitation.sentAt ? `· sent ${invitation.sentAt.toLocaleString("en-IN")}` : ""}</span></div>)}
        <ProvisionAdminForm institutionId={institution.id} name={primaryAdmin?.user.name || `${institution.name} Administrator`} email={primaryAdmin?.user.email || institution.email || ""} />
        <form action={revokeInstitutionInvitation} className="sa-institution-revoke-invitation"><input type="hidden" name="institutionId" value={institution.id} /><button className="sa-button sa-button-danger">Revoke active invitation</button></form>
      </section>
    <section className="sa-card sa-module-panel"><h3>Subscriptions</h3>{institution.subscriptions.length ? institution.subscriptions.map((subscription) => <div className="sa-detail-row" key={subscription.id}><strong>{subscription.plan.name}</strong><span>{subscription.status} · started {subscription.startsAt.toLocaleDateString("en-IN")}</span></div>) : <p className="sa-muted-copy">No subscription records are available.</p>}</section>
    <section className="sa-card sa-module-panel"><h3>Recorded usage</h3>{institution.usageMetrics.length ? institution.usageMetrics.map((metric) => <div className="sa-detail-row" key={metric.id}><strong>{metric.metric}: {metric.value.toString()} {metric.unit}</strong><span>Measured {metric.measuredAt.toLocaleString("en-IN")} · {metric.source}</span></div>) : <p className="sa-muted-copy">No usage measurements have been recorded.</p>}</section>
    <section className="sa-card sa-module-panel"><h3>Institution activity</h3>{institution.auditLogs.length ? institution.auditLogs.map((entry) => <div className="sa-detail-row" key={entry.id}><strong>{entry.action}</strong><span>{entry.result ?? "Recorded"} · {entry.createdAt.toLocaleString("en-IN")}</span></div>) : <p className="sa-muted-copy">No activity has been recorded.</p>}</section>
    <section className="sa-card sa-module-panel"><h3>Institution feature overrides</h3>{institution.featureOverrides.length ? institution.featureOverrides.map((override) => <div className="sa-detail-row" key={override.featureId}><strong>{override.feature.name}: {override.enabled ? "Enabled" : "Disabled"}</strong><span>{override.reason} · {override.expiresAt ? `expires ${override.expiresAt.toLocaleDateString("en-IN")}` : "no expiry"}</span></div>) : <p className="sa-muted-copy">No institution-specific overrides are configured.</p>}<form className="sa-form-grid sa-compact-form" action={setInstitutionFeatureOverride}><input type="hidden" name="institutionId" value={institution.id} /><label>Feature<select name="featureId" required defaultValue=""><option value="" disabled>Select feature</option>{features.map((feature) => <option value={feature.id} key={feature.id}>{feature.name}</option>)}</select></label><label>Override<select name="enabled"><option value="true">Enable</option><option value="false">Disable</option></select></label><label>Expiry (optional)<input name="expiresAt" type="date" /></label><label>Reason<input name="reason" minLength={5} maxLength={500} required /></label><button className="sa-button sa-button-secondary">Save override</button></form></section></div></div>;
}
