"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  getInstitutionHistory,
  manageInstitutionSubscription,
  migrateLegacyFreeTrialToTrial,
  reconcileLegacyInstitution,
  saveSubscriptionPlan,
} from "@/app/subscriptions/actions";
import { setPlanActive } from "@/app/super-admin/(protected)/[section]/actions";
import type { ManagedPlan, PlanCatalogue } from "@/lib/subscriptions/management-types";
import type { PortalInstitutionRecord } from "@/lib/subscriptions/portal-data";
import { getInstitutionSubscriptionActionAvailability } from "@/lib/subscriptions/institution-subscription-actions";
import { describeInstitutionType, isPlanCompatible } from "@/lib/institution-type-config";
import { DEFAULT_TRIAL_DURATION_DAYS, isTrialPlanCode } from "@/lib/billing/plan-catalog";
import { getSubscriptionEnd, getTrialEnd } from "@/lib/billing/subscription-period";
import {
  formatPlanCategoryLabel,
  normalizePlanDisplayName,
  normalizeSubscriptionLifecycleStatus,
  type PlanCategory,
} from "@/lib/billing/plan-catalog";

function money(amount: number, currency: string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount);
}

function addCalendarDays(value: string | null, days: number) {
  const base = value ? new Date(`${value.slice(0, 10)}T00:00:00.000Z`) : new Date();
  if (Number.isNaN(base.getTime())) return "";
  if (!value) base.setUTCHours(0, 0, 0, 0);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function calendarDaysBetween(start: string | null, end: string) {
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  const startDate = new Date(`${start.slice(0, 10)}T00:00:00.000Z`);
  const endDate = new Date(`${end}T00:00:00.000Z`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return null;
  return Math.round((endDate.getTime() - startDate.getTime()) / 86400000);
}

function expectedPlanEnd(plan: ManagedPlan, startsAt: string) {
  const start = new Date(`${startsAt}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) return null;
  try {
    return (isTrialPlanCode(plan.code) || plan.planCategory === "TRIAL"
      ? getTrialEnd(start, plan.trialDurationDays ?? plan.customCycleDays ?? DEFAULT_TRIAL_DURATION_DAYS)
      : getSubscriptionEnd(start, { billingCycle: plan.billingCycle, customCycleDays: plan.customCycleDays }))
      .toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

function Dialog({ title, children, close }: { title: string; children: React.ReactNode; close: () => void }) {
  return (
    <div className="sc-modal-backdrop" onMouseDown={close}>
      <section className="sc-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="sc-modal-header">
          <h3>{title}</h3>
          <button type="button" className="sc-modal-close" aria-label="Close" onClick={close}>
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

export function PlanManagement({ catalogue, readOnly = false }: { catalogue: PlanCatalogue; readOnly?: boolean }) {
  const [editing, setEditing] = useState<ManagedPlan | "new" | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<PlanCategory | "ALL">("ALL");
  const [draftCategory, setDraftCategory] = useState<PlanCategory>("STANDARD");
  const [message, setMessage] = useState("");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const hasLegacyFreeTrial = catalogue.plans.some((p) => p.isLegacyFreeTrial);

  function openEditor(target: ManagedPlan | "new") {
    setMessage("");
    setEditing(target);
    setDraftCategory(target === "new" ? "STANDARD" : target.planCategory);
  }

  async function save(form: FormData) {
    const numberOrNull = (key: string) => (form.get(key) ? Number(form.get(key)) : null);
    const previousFeatures = editing && editing !== "new" ? editing.features : [];
    const selectedFeatures = catalogue.features
      .filter((feature) => form.has(`feature-${feature.id}`) || previousFeatures.some((entry) => entry.featureId === feature.id))
      .map((feature) => ({
        featureId: feature.id,
        enabled: form.has(`feature-${feature.id}`),
        limitValue: numberOrNull(`limit-${feature.id}`),
      }));

    const selectedCategory = String(form.get("planCategory") || draftCategory) as PlanCategory;
    const result = await saveSubscriptionPlan({
      ...(editing && editing !== "new" ? { id: editing.id } : {}),
      code: String(form.get("code")),
      name: String(form.get("name")),
      description: String(form.get("description")),
      price: Number(form.get("price")),
      currency: String(form.get("currency")),
      billingCycle: String(form.get("billingCycle")),
      customCycleDays: numberOrNull("customCycleDays"),
      studentLimit: numberOrNull("studentLimit"),
      storageLimitMb: numberOrNull("storageLimitMb"),
      institutionCapacity: numberOrNull("institutionCapacity"),
      planCategory: selectedCategory,
      trialDurationDays: selectedCategory === "TRIAL" ? numberOrNull("trialDurationDays") ?? 14 : null,
      renewalConfig: {
        autoRenew: form.has("autoRenew"),
        gracePeriodDays: numberOrNull("gracePeriodDays") ?? 7,
        reminderDaysBeforeExpiry: numberOrNull("reminderDaysBeforeExpiry") ?? 7,
      },
      isActive: form.has("isActive"),
      features: selectedFeatures,
      institutionTypes: ["COLLEGE", "SCHOOL", "ACADEMY"].filter((type) =>
        form.has(`institutionType-${type}`)
      ) as Array<"COLLEGE" | "SCHOOL" | "ACADEMY">,
    });
    setMessage(result.message);
    if (result.success) {
      setEditing(null);
      router.refresh();
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(async () => {
      await save(data);
    });
  }

  function runLegacyMigration() {
    setMessage("");
    startTransition(async () => {
      const res = await migrateLegacyFreeTrialToTrial();
      setMessage(res.message);
      if (res.success) router.refresh();
    });
  }

  function toggleAvailability(item: ManagedPlan) {
    if (item.isActive && !window.confirm(`Disable ${item.name} for new assignments? Existing subscriptions will remain unchanged.`)) return;
    setMessage("");
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", item.id);
      formData.set("active", String(!item.isActive));
      try {
        await setPlanActive(formData);
        setMessage(`${item.name} ${item.isActive ? "disabled" : "enabled"}.`);
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Plan availability could not be changed.");
      }
    });
  }

  const plan = editing && editing !== "new" ? editing : null;
  const visiblePlans = catalogue.plans.filter(
    (item) => categoryFilter === "ALL" || item.planCategory === categoryFilter
  );

  return (
    <div className="sc-page">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">Plan catalogue · Standard · Premium · Trial</div>
          <h2>{readOnly ? "Available plans" : "Subscription plans"}</h2>
          <p>
            {readOnly
              ? "Review the available Standard, Premium, and Trial subscription plans."
              : "Manage Standard, Premium, and Trial plans, feature quotas, capacities, and renewal settings."}
          </p>
        </div>
        {!readOnly && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {hasLegacyFreeTrial && (
              <button className="sc-button" disabled={pending} onClick={runLegacyMigration} type="button">
                Map legacy Free Trial → Trial
              </button>
            )}
            <button className="sc-button sc-button-primary" onClick={() => openEditor("new")} type="button">
              Create plan
            </button>
          </div>
        )}
      </div>

      <div className="sc-plan-filters" role="group" aria-label="Filter plans by type">
        {(
          [
            ["ALL", "All plans"],
            ["STANDARD", "Standard"],
            ["PREMIUM", "Premium"],
            ["TRIAL", "Trial"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            className={`sc-button sc-plan-filter ${categoryFilter === val ? "sc-button-primary" : ""}`}
            onClick={() => setCategoryFilter(val)}
          >
            {label}
          </button>
        ))}
      </div>

      {!catalogue.studentLimitAvailable && (
        <p className="sc-data-notice">Student limits are unavailable until the existing student capacity migration is applied.</p>
      )}
      {message && (
        <p role="status" className="sc-data-notice">
          {message}
        </p>
      )}

      {visiblePlans.length ? (
        <div className="sc-plan-grid">
          {visiblePlans.map((item) => (
            <article className="sc-plan-card" key={item.id}>
              <div className="sc-plan-heading">
                <div>
                  <span className="sc-eyebrow" style={{ display: "block", marginBottom: 4 }}>
                    {formatPlanCategoryLabel(item.planCategory)} Plan
                  </span>
                  <h3>{item.name}</h3>
                  <p>
                    {item.code} · {item.billingCycle === "CUSTOM" ? `${item.customCycleDays} days` : item.billingCycle.toLowerCase()}
                  </p>
                </div>
                <span className={`sc-plan-status ${item.isActive ? "is-enabled" : "is-disabled"}`}>{item.isActive ? "Enabled" : "Disabled"}</span>
              </div>
              <p className="sc-plan-description">{item.description || "No description"}</p>
              <div className="sc-plan-price"><strong>{money(item.price, item.currency)}</strong><span>/ {item.billingCycle === "CUSTOM" ? `${item.customCycleDays ?? "Custom"} days` : item.billingCycle.toLowerCase()}</span></div>
              <div className="sc-plan-limit">
                <span>Student capacity</span>
                <strong>{catalogue.studentLimitAvailable ? item.studentLimit ?? "Unlimited" : "Unavailable"}</strong>
              </div>
              <div className="sc-plan-limit">
                <span>Institution capacity</span>
                <strong>{item.institutionCapacity ?? "Unlimited"}</strong>
              </div>
              <div className="sc-plan-limit">
                  <span>Storage quota</span>
                  <strong>{item.storageLimitMb === null ? "Unlimited" : `${item.storageLimitMb.toLocaleString("en-IN")} MB`}</strong>
              </div>
              {item.planCategory === "TRIAL" && (
                <div className="sc-plan-limit">
                  <span>Trial duration</span>
                  <strong>{item.trialDurationDays ?? 14} days</strong>
                </div>
              )}
              <div className="sc-plan-limit">
                <span>Renewal</span>
                <strong>
                  {item.renewalConfig.autoRenew ? "Auto-renew" : "Manual renewal"} · {item.renewalConfig.gracePeriodDays}d grace · reminder {item.renewalConfig.reminderDaysBeforeExpiry}d before
                </strong>
              </div>
              <ul className="sc-feature-list">
                {item.features
                  .filter((feature) => feature.enabled)
                  .map((feature) => (
                    <li key={feature.featureId}>
                      {catalogue.features.find((entry) => entry.id === feature.featureId)?.name ?? "Unknown feature"}
                      {feature.limitValue !== null ? ` (${feature.limitValue})` : ""}
                    </li>
                  ))}
              </ul>
              {!readOnly && (
                <div className="sc-plan-actions">
                  <button className="sc-button" disabled={pending} type="button" onClick={() => openEditor(item)}>
                    Edit
                  </button>
                  <button className="sc-button" disabled={pending} type="button" onClick={() => toggleAvailability(item)}>
                    {pending ? "Saving…" : item.isActive ? "Disable" : "Enable"}
                  </button>
                  <a className="sc-button sc-button-primary" href={`/subscriptions/institutions?assignPlan=${encodeURIComponent(item.id)}`}>
                    Assign to institution
                  </a>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <section className="sc-card">No subscription plans match this category.</section>
      )}

      {editing && (
        <Dialog title={plan ? "Edit subscription plan" : "Create subscription plan"} close={() => setEditing(null)}>
          <form onSubmit={submit}>
            <div className="sc-modal-body">
              <div className="sc-form-grid">
                <label className="sc-form-field">
                  Plan category
                  <select
                    className="sc-select"
                    name="planCategory"
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value as PlanCategory)}
                  >
                    <option value="STANDARD">Standard</option>
                    <option value="PREMIUM">Premium</option>
                    <option value="TRIAL">Trial</option>
                  </select>
                </label>
                <label className="sc-form-field">
                  Code
                  <input className="sc-input" name="code" required pattern="[A-Za-z0-9_-]{2,40}" defaultValue={plan?.code} />
                </label>
                <label className="sc-form-field">
                  Name
                  <input className="sc-input" name="name" required minLength={2} maxLength={120} defaultValue={plan?.name} />
                </label>
                <label className="sc-form-field sc-form-field-full">
                  Description
                  <textarea className="sc-input" name="description" maxLength={500} defaultValue={plan?.description ?? ""} />
                </label>
                <label className="sc-form-field">
                  Price
                  <input className="sc-input" name="price" type="number" min="0" max="100000000" step="0.01" required defaultValue={plan?.price ?? 0} />
                </label>
                <label className="sc-form-field">
                  Currency
                  <input className="sc-input" name="currency" required pattern="[A-Za-z]{3}" defaultValue={plan?.currency ?? "INR"} />
                </label>
                <label className="sc-form-field">
                  Billing interval
                  <select className="sc-select" name="billingCycle" defaultValue={plan?.billingCycle ?? (draftCategory === "TRIAL" ? "CUSTOM" : "MONTHLY")}>
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly</option>
                    <option value="YEARLY">Yearly</option>
                    <option value="CUSTOM">Custom</option>
                  </select>
                </label>
                <label className="sc-form-field">
                  Billing duration (days, if Custom)
                  <input className="sc-input" name="customCycleDays" type="number" min="1" max="3650" defaultValue={plan?.customCycleDays ?? (draftCategory === "TRIAL" ? 14 : "")} />
                </label>
                {draftCategory === "TRIAL" && (
                  <label className="sc-form-field">
                    Trial duration (days)
                    <input className="sc-input" name="trialDurationDays" type="number" min="1" max="365" defaultValue={plan?.trialDurationDays ?? 14} />
                  </label>
                )}
                <label className="sc-form-field">
                  Student capacity
                  <input className="sc-input" name="studentLimit" type="number" min="1" max="100000000" disabled={!catalogue.studentLimitAvailable} defaultValue={plan?.studentLimit ?? ""} />
                </label>
                <label className="sc-form-field">
                  Institution capacity
                  <input className="sc-input" name="institutionCapacity" type="number" min="1" max="100000000" defaultValue={plan?.institutionCapacity ?? ""} />
                </label>
                <label className="sc-form-field">
                  Storage limit (MB)
                  <input className="sc-input" name="storageLimitMb" type="number" min="1" max="100000000" defaultValue={plan?.storageLimitMb ?? ""} />
                </label>
                <label className="sc-form-field">
                  Grace period (days)
                  <input className="sc-input" name="gracePeriodDays" type="number" min="0" max="90" defaultValue={plan?.renewalConfig?.gracePeriodDays ?? 7} />
                </label>
                <label className="sc-form-field">
                  Renewal reminder (days before expiry)
                  <input className="sc-input" name="reminderDaysBeforeExpiry" type="number" min="1" max="60" defaultValue={plan?.renewalConfig?.reminderDaysBeforeExpiry ?? 7} />
                </label>
                <fieldset className="sc-form-field sc-form-field-full">
                  <legend>Compatible institution types</legend>
                  <p className="sc-form-help">No selection applies to all institution types.</p>
                  {["COLLEGE", "SCHOOL", "ACADEMY"].map((type) => (
                    <label className="sc-check-row" key={type}>
                      <input
                        name={`institutionType-${type}`}
                        type="checkbox"
                        defaultChecked={plan?.institutionTypes.includes(type as "COLLEGE" | "SCHOOL" | "ACADEMY") ?? false}
                      />
                      {type === "SCHOOL" ? "School / Montessori" : type === "ACADEMY" ? "Academy" : "College"}
                    </label>
                  ))}
                </fieldset>
                <label className="sc-check-row">
                  <input name="isActive" type="checkbox" defaultChecked={plan?.isActive ?? true} /> Enabled (published to institutions)
                </label>
                <label className="sc-check-row">
                  <input name="autoRenew" type="checkbox" defaultChecked={plan?.renewalConfig?.autoRenew ?? false} /> Auto-renew eligible
                </label>
                <fieldset className="sc-form-field sc-form-field-full">
                  <legend>Platform features and optional limits</legend>
                  {catalogue.features.length ? (
                    catalogue.features.map((feature) => {
                      const selected = plan?.features.find((entry) => entry.featureId === feature.id);
                      return (
                        <div className="sc-settings-row" key={feature.id}>
                          <label>
                            <input name={`feature-${feature.id}`} type="checkbox" defaultChecked={selected?.enabled ?? false} /> {feature.name} ({feature.code})
                            {!feature.isAvailable && " · unavailable"}
                          </label>
                          <input
                            aria-label={`${feature.name} limit`}
                            className="sc-input"
                            name={`limit-${feature.id}`}
                            type="number"
                            min="0"
                            max="100000000"
                            placeholder="Unlimited"
                            defaultValue={selected?.limitValue ?? ""}
                          />
                        </div>
                      );
                    })
                  ) : (
                    <p>No platform features configured.</p>
                  )}
                </fieldset>
              </div>
              {plan && plan.subscriptionCount > 0 && (
                <p className="sc-data-notice">Existing subscriptions retain their terms. Create a new plan to change price, duration or limits.</p>
              )}
              {message && <p role="alert">{message}</p>}
            </div>
            <footer className="sc-modal-footer">
              <button className="sc-button" type="button" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="sc-button sc-button-primary" disabled={pending} type="submit">
                {pending ? "Saving…" : "Save plan"}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </div>
  );
}

export function InstitutionActions({ institution, catalogue, onView }: { institution: PortalInstitutionRecord; catalogue: PlanCatalogue; onView?: () => void }) {
  const [mode, setMode] = useState<"assign" | "change" | "extend" | "history" | null>(null);
  const [changeKind, setChangeKind] = useState<"upgrade" | "downgrade" | "convert_trial">("upgrade");
  const [planId, setPlanId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<Awaited<ReturnType<typeof getInstitutionHistory>> | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function run(
    action: "assign" | "upgrade" | "downgrade" | "convert_trial" | "renew" | "extend" | "activate" | "suspend" | "expire" | "cancel",
    subscriptionId = institution.subscriptionId
  ) {
    if (["cancel", "suspend", "renew", "expire"].includes(action) && !window.confirm(`${action[0].toUpperCase() + action.slice(1)} the subscription for ${institution.institution}?`)) {
      return;
    }
    if (
      ["assign", "upgrade", "downgrade", "convert_trial"].includes(action) &&
      institution.subscriptionId &&
      catalogue.plans.find((plan) => plan.id === planId)?.price === 0 &&
      !window.confirm("Activating this zero-price/trial plan cancels the institution's existing current subscription immediately. Continue?")
    ) {
      return;
    }
    setMessage("");
    startTransition(async () => {
      const result = await manageInstitutionSubscription({
        institutionId: institution.id,
        subscriptionId,
        action,
        ...(action === "assign" || action === "upgrade" || action === "downgrade" || action === "convert_trial"
          ? { planId, startsAt: startsAt || null, endsAt: endsAt || null }
          : {}),
        ...(action === "extend" ? { endsAt: endsAt || null } : {}),
      });
      setMessage(result.message);
      if (result.success) {
        setMode(null);
        router.refresh();
      }
    });
  }

  function showHistory() {
    setMode("history");
    setHistory(null);
    setMessage("");
    startTransition(async () => {
      try {
        setHistory(await getInstitutionHistory(institution.id));
      } catch (error) {
        console.error("Could not load subscription history", error);
        setMessage("Could not load history. Please try again.");
      }
    });
  }

  const selected = catalogue.plans.find((plan) => plan.id === planId);
  const {
    canAssign, canChangePlan, canConvertTrial, canRenew, canExtend,
    canActivate, canSuspend, canExpire, canCancel,
  } = getInstitutionSubscriptionActionAvailability(institution);

  return (
    <div className="sc-row-action-wrap">
      <details className="sc-row-actions">
        <summary className="sc-button" aria-label={`Manage subscription for ${institution.institution}`}>Actions</summary>
        <div className="sc-row-actions-menu">
          {onView && <button disabled={pending} type="button" onClick={onView}>View</button>}
          {canAssign && <button disabled={pending || institution.archived} type="button" onClick={() => { setMessage(""); setPlanId(""); setStartsAt(new Date().toISOString().slice(0, 10)); setEndsAt(""); setMode("assign"); }}>Assign plan</button>}
          {canConvertTrial && <button disabled={pending} type="button" onClick={() => { setMessage(""); setPlanId(""); setStartsAt(new Date().toISOString().slice(0, 10)); setEndsAt(""); setChangeKind("convert_trial"); setMode("change"); }}>Convert trial</button>}
          {canChangePlan && <><button disabled={pending} type="button" onClick={() => { setMessage(""); setPlanId(""); setStartsAt(new Date().toISOString().slice(0, 10)); setEndsAt(""); setChangeKind("upgrade"); setMode("change"); }}>Upgrade plan</button><button disabled={pending} type="button" onClick={() => { setMessage(""); setPlanId(""); setStartsAt(new Date().toISOString().slice(0, 10)); setEndsAt(""); setChangeKind("downgrade"); setMode("change"); }}>Downgrade plan</button></>}
          {canRenew && <button disabled={pending} type="button" onClick={() => run("renew")}>Renew</button>}
          {canExtend && <button disabled={pending} type="button" onClick={() => { setMessage(""); setEndsAt(addCalendarDays(institution.expiresAt, 30)); setMode("extend"); }}>Extend</button>}
          {canActivate && <button disabled={pending} type="button" onClick={() => run("activate")}>Activate</button>}
          {canSuspend && <button disabled={pending} type="button" onClick={() => run("suspend")}>Suspend</button>}
          {canExpire && <button disabled={pending} type="button" onClick={() => run("expire")}>Mark expired</button>}
          {canCancel && <button className="is-danger" disabled={pending} type="button" onClick={() => run("cancel")}>Cancel subscription</button>}
          <button disabled={pending} type="button" onClick={showHistory}>Subscription, payments &amp; invoices</button>
        </div>
      </details>
      {message && !mode && (
        <p role="status" className="sc-data-notice">
          {message}
        </p>
      )}
      {(mode === "assign" || mode === "change") && (
        <Dialog
          title={
            mode === "assign"
              ? `Assign plan · ${institution.institution} (${institution.code})`
              : changeKind === "convert_trial"
                ? `Convert Trial · ${institution.institution} (${institution.code})`
                : changeKind === "upgrade"
                  ? `Upgrade plan · ${institution.institution} (${institution.code})`
                  : `Downgrade plan · ${institution.institution} (${institution.code})`
          }
          close={() => setMode(null)}
        >
          <div className="sc-modal-body">
            <label className="sc-form-field">
              Available plans
              <select className="sc-select" value={planId} onChange={(event) => setPlanId(event.target.value)}>
                <option value="">Select a plan</option>
                {catalogue.plans
                  .filter(
                    (plan) =>
                      plan.isActive &&
                      isPlanCompatible(plan.institutionTypes, institution.institutionType) &&
                      (mode === "assign" || changeKind !== "convert_trial" || plan.planCategory !== "TRIAL")
                  )
                  .map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      [{formatPlanCategoryLabel(plan.planCategory)}] {plan.name} · {money(plan.price, plan.currency)} ·{" "}
                      {plan.billingCycle === "CUSTOM" ? `${plan.customCycleDays} days` : plan.billingCycle.toLowerCase()}
                    </option>
                  ))}
              </select>
            </label>
            <div className="sc-form-grid">
              <label className="sc-form-field">
                Start date
                <input className="sc-input" type="date" value={startsAt} min={new Date().toISOString().slice(0, 10)} onChange={(event) => setStartsAt(event.target.value)} />
              </label>
              <label className="sc-form-field">
                Expiry date (optional)
                <input className="sc-input" type="date" value={endsAt} min={startsAt || new Date().toISOString().slice(0, 10)} onChange={(event) => setEndsAt(event.target.value)} />
              </label>
            </div>
            {selected && (
              <p>
                Category: <strong>{formatPlanCategoryLabel(selected.planCategory)}</strong> · {selected.description || "No description"}
                <br />
                Features:{" "}
                {selected.features
                  .filter((feature) => feature.enabled)
                  .map(
                    (feature) =>
                      `${catalogue.features.find((item) => item.id === feature.featureId)?.name ?? "Unknown feature"}${
                        feature.limitValue === null ? "" : ` (${feature.limitValue})`
                      }`
                  )
                  .join(", ") || "None configured"}
                <br />
                Students: {catalogue.studentLimitAvailable ? selected.studentLimit ?? "Unlimited" : "Unavailable"} · Storage (MB):{" "}
                {selected.storageLimitMb ?? "Unlimited"}
                {startsAt && <><br />Calculated period: {startsAt} to {endsAt || expectedPlanEnd(selected, startsAt) || "Set an expiry date"} · {calendarDaysBetween(startsAt, endsAt || expectedPlanEnd(selected, startsAt) || "") ?? "Set a valid expiry"} calendar day(s)</>}
              </p>
            )}
            <p className="sc-data-notice">
              Existing subscription and payment history are always preserved. Paid plans remain pending until Razorpay payment verification succeeds.
            </p>
            {message && <p role="alert">{message}</p>}
          </div>
          <footer className="sc-modal-footer">
            <button
              className="sc-button sc-button-primary"
              disabled={pending || !planId}
              onClick={() => run(mode === "assign" ? "assign" : changeKind)}
              type="button"
            >
              {mode === "assign" ? "Assign plan" : changeKind === "convert_trial" ? "Convert trial" : changeKind === "upgrade" ? "Confirm upgrade" : "Confirm downgrade"}
            </button>
          </footer>
        </Dialog>
      )}
      {mode === "extend" && (
        <Dialog title={`Extend subscription · ${institution.institution} (${institution.code})`} close={() => setMode(null)}>
          <div className="sc-modal-body">
            <p>Current plan: <strong>{institution.plan}</strong> · Current status: <strong>{institution.subscriptionStatus}</strong></p>
            <p>Current expiry: <strong>{institution.expiresAt?.slice(0, 10) ?? "No expiry recorded"}</strong></p>
            <label className="sc-form-field">
              New expiry date (complimentary extension)
              <input className="sc-input" type="date" min={addCalendarDays(institution.expiresAt, 1)} value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
            </label>
            <p>Extension duration: <strong>{calendarDaysBetween(institution.expiresAt, endsAt) ?? "Choose a valid date"} {endsAt ? "calendar day(s)" : ""}</strong></p>
            <p>No payment is created by this action.</p>
            {message && <p role="alert">{message}</p>}
          </div>
          <footer className="sc-modal-footer">
            <button className="sc-button sc-button-primary" disabled={pending || !endsAt || (calendarDaysBetween(institution.expiresAt, endsAt) ?? 0) <= 0} onClick={() => run("extend")} type="button">
              Extend validity
            </button>
          </footer>
        </Dialog>
      )}
      {mode === "history" && (
        <Dialog title={`History · ${institution.institution}`} close={() => setMode(null)}>
          <div className="sc-modal-body">
            {message && <p role="alert">{message}</p>}
            {pending && <p>Loading…</p>}
            {history && (
              <>
                <h3>Subscription history</h3>
                {history.subscriptions.length ? (
                  history.subscriptions.map((sub) => (
                    <div key={sub.id} style={{ borderBottom: "1px solid #e2e8f0", paddingBottom: 8, marginBottom: 8 }}>
                      <p>
                        <strong>{normalizePlanDisplayName(sub.plan.name, sub.plan.code)}</strong> ·{" "}
                        <span>{normalizeSubscriptionLifecycleStatus(sub.status)} ({sub.status})</span> · {sub.startsAt.slice(0, 10)} to{" "}
                        {sub.endsAt?.slice(0, 10) ?? "No expiry"}
                      </p>
                      {sub.status === "PAST_DUE" && (
                        <button className="sc-button" type="button" disabled={pending} onClick={() => run("cancel", sub.id)}>
                          Cancel pending assignment
                        </button>
                      )}
                      {sub.events.map((event) => (
                        <p key={event.id} style={{ fontSize: 12, color: "#64748b" }}>
                          {event.createdAt.slice(0, 10)} · {event.action}
                        </p>
                      ))}
                    </div>
                  ))
                ) : (
                  <p>No subscription records.</p>
                )}
                <h3>Invoices and payment history</h3>
                {!history.documentsAvailable && <p>Printable invoices require the existing billing migration.</p>}
                {history.invoices.length ? (
                  history.invoices.map((invoice) => (
                    <div key={invoice.id}>
                      <p>
                        <strong>
                          {history.documentsAvailable ? <Link href={`/super-admin/invoices/${invoice.id}`}>{invoice.invoiceNumber}</Link> : invoice.invoiceNumber}
                        </strong>{" "}
                        · {invoice.status} · {money(invoice.total, invoice.currency)}
                      </p>
                      {invoice.payments.map((payment) => (
                        <p key={payment.id}>
                          {payment.status} · {money(payment.amount, payment.currency)} · {payment.paidAt?.slice(0, 10) ?? payment.createdAt.slice(0, 10)} ·{" "}
                          {payment.providerReference ?? "No receipt reference"}
                        </p>
                      ))}
                    </div>
                  ))
                ) : (
                  <p>No invoices or payment records.</p>
                )}
              </>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function InstitutionAssignment({
  institutions,
  catalogue,
  initialPlanId = "",
}: {
  institutions: PortalInstitutionRecord[];
  catalogue: PlanCatalogue;
  initialPlanId?: string;
}) {
  const [open, setOpen] = useState(Boolean(initialPlanId));
  const [institutionId, setInstitutionId] = useState("");
  const [planId, setPlanId] = useState(initialPlanId);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const institution = institutions.find((item) => item.id === institutionId);
  const plan = catalogue.plans.find((item) => item.id === planId);

  function assign() {
    setMessage("");
    startTransition(async () => {
      const result = await manageInstitutionSubscription({
        institutionId,
        subscriptionId: institution?.subscriptionId ?? null,
        action: "assign",
        planId,
        startsAt: startsAt || null,
        endsAt: endsAt || null,
      });
      setMessage(result.message);
      if (result.success) {
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <>
      <button className="sc-button sc-button-primary" disabled={!institutions.length} onClick={() => { setMessage(""); setOpen(true); }} type="button">
        Assign to Institution
      </button>
      {open && (
        <Dialog title="Assign subscription to institution" close={() => setOpen(false)}>
          <div className="sc-modal-body">
            <div className="sc-form-grid">
              <label className="sc-form-field">
                Institution
                <select
                  className="sc-select"
                  value={institutionId}
                  onChange={(event) => {
                    const next = institutions.find((item) => item.id === event.target.value);
                    const chosen = catalogue.plans.find((item) => item.id === planId);
                    setInstitutionId(event.target.value);
                    if (chosen && next && !isPlanCompatible(chosen.institutionTypes, next.institutionType)) setPlanId("");
                  }}
                >
                  <option value="">Select institution</option>
                  {institutions.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.institution} · {item.code} · {describeInstitutionType(item.institutionType)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-form-field">
                Enabled plan
                <select className="sc-select" value={planId} onChange={(event) => setPlanId(event.target.value)}>
                  <option value="">Select plan</option>
                  {catalogue.plans
                    .filter((item) => item.isActive && (!institution || isPlanCompatible(item.institutionTypes, institution.institutionType)))
                    .map((item) => (
                      <option value={item.id} key={item.id}>
                        [{formatPlanCategoryLabel(item.planCategory)}] {item.name} · {money(item.price, item.currency)}
                      </option>
                    ))}
                </select>
              </label>
              <label className="sc-form-field">
                Start date
                <input className="sc-input" type="date" min={new Date().toISOString().slice(0, 10)} value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
              </label>
              <label className="sc-form-field">
                Expiry date (optional)
                <input className="sc-input" type="date" min={startsAt || new Date().toISOString().slice(0, 10)} value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
              </label>
            </div>
            {institution && plan && (
              <div className="sc-card">
                <h4>Assignment summary</h4>
                <dl className="sc-detail-grid">
                  <div><dt>Institution</dt><dd>{institution.institution} ({describeInstitutionType(institution.institutionType)})</dd></div>
                  <div><dt>Plan type</dt><dd>{formatPlanCategoryLabel(plan.planCategory)}</dd></div>
                  <div><dt>Plan</dt><dd>{plan.name}</dd></div>
                  <div><dt>Price</dt><dd>{money(plan.price, plan.currency)}</dd></div>
                  <div><dt>Duration</dt><dd>{plan.billingCycle === "CUSTOM" ? `${plan.customCycleDays} days` : plan.billingCycle.toLowerCase()}</dd></div>
                  <div><dt>Students</dt><dd>{catalogue.studentLimitAvailable ? plan.studentLimit ?? "Unlimited" : "Unavailable"}</dd></div>
                  <div><dt>Storage</dt><dd>{plan.storageLimitMb === null ? "Unlimited" : `${plan.storageLimitMb} MB`}</dd></div>
                  <div><dt>Status after save</dt><dd>{plan.planCategory === "TRIAL" ? "Active (Trial)" : plan.price === 0 ? "Active" : "Pending verified payment"}</dd></div>
                </dl>
              </div>
            )}
            <p className="sc-data-notice">
              Paid plans remain pending until Razorpay payment verification succeeds. The institution administrator receives a database-backed notification in the same transaction.
            </p>
            {message && <p role="alert">{message}</p>}
          </div>
          <footer className="sc-modal-footer">
            <button className="sc-button" onClick={() => setOpen(false)} type="button">Cancel</button>
            <button className="sc-button sc-button-primary" disabled={pending || !institutionId || !planId} onClick={assign} type="button">
              {pending ? "Assigning…" : "Assign plan"}
            </button>
          </footer>
        </Dialog>
      )}
    </>
  );
}

export function LegacyReconciliationAction({ institution }: { institution: PortalInstitutionRecord }) {
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  function reconcile() {
    if (!window.confirm(`Link "${institution.institution}" to platform billing using its existing ERP institution ID?`)) return;
    startTransition(async () => {
      const result = await reconcileLegacyInstitution({ institutionId: institution.id });
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }
  return (
    <div>
      <button className="sc-button" disabled={pending} onClick={reconcile} type="button">
        {pending ? "Linking…" : "Link billing record"}
      </button>
      {message && <small role={message.includes("linked") ? "status" : "alert"}>{message}</small>}
    </div>
  );
}
