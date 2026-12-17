"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Lock,
  MonitorSmartphone,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sliders,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { SuperAdminKpiCard } from "@/components/super-admin/kpi-card";
import type { SecurityPasswordPolicy } from "@/lib/security/password-policy";
import type { ListedSecuritySession } from "@/lib/security/session-registry";
import type { LoginHistoryEntry, SuspiciousAlertItem } from "@/lib/security/security-centre.service";

type MonitoredInstitution = {
  id: string;
  name: string;
  code: string | null;
  status: string;
};

type SecurityOverviewData = {
  institutions: MonitoredInstitution[];
  appliedFilter: {
    institutionId: string | null;
    range: string;
    fromStr: string;
    toStr: string;
  };
  kpis: {
    activeSessions: number;
    successfulLogins: number;
    failedLogins: number;
    suspiciousAlerts: number;
    activeLockouts: number;
    mfaEnrolledAdmins: number;
    mfaPendingAdmins: number;
    mfaNotEnrolledAdmins: number;
  };
  trend: Array<{ label: string; success: number; failed: number }>;
  alertsCountTotal: number;
};

type MfaStatusData = {
  statusAvailable: boolean;
  isEnrolled: boolean;
  enrolledAt: string | null;
  remainingBackupCodes: number;
  totalBackupCodes: number;
};

type AuditLogEntry = {
  id: string;
  createdAt: string;
  actor: string;
  institutionId: string | null;
  institutionName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  result: string;
  ipAddress: string | null;
  requestId: string | null;
  reason: string | null;
};

type SecurityTab = "overview" | "history" | "sessions" | "mfa" | "policy" | "audit";

const RANGE_PRESETS = [
  { key: "7d", label: "7 Days" },
  { key: "30d", label: "30 Days" },
  { key: "90d", label: "90 Days" },
  { key: "12m", label: "12 Months" },
] as const;

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function SecurityControlCentre({
  actorEmail,
  initialOverview,
  initialPolicy,
  initialMfa,
}: {
  actorEmail: string;
  initialOverview: SecurityOverviewData;
  initialPolicy: SecurityPasswordPolicy;
  initialMfa: MfaStatusData;
}) {
  const [activeTab, setActiveTab] = useState<SecurityTab>("overview");
  const [institutionId, setInstitutionId] = useState<string>(initialOverview.appliedFilter.institutionId ?? "");
  const [range, setRange] = useState<string>(initialOverview.appliedFilter.range || "30d");

  const [overview, setOverview] = useState<SecurityOverviewData>(initialOverview);
  const [overviewAvailable, setOverviewAvailable] = useState(true);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);

  const [alerts, setAlerts] = useState<SuspiciousAlertItem[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  const [historyEntries, setHistoryEntries] = useState<LoginHistoryEntry[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyStatus, setHistoryStatus] = useState<"ALL" | "SUCCESS" | "FAILED">("ALL");
  const [historySearch, setHistorySearch] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<ListedSecuritySession[]>([]);
  const [sessionsTotal, setSessionsTotal] = useState(0);
  const [sessionsPage, setSessionsPage] = useState(1);
  const [sessionsSearch, setSessionsSearch] = useState("");
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);

  const [mfaStatus, setMfaStatus] = useState<MfaStatusData>(initialMfa);
  const [mfaSetupPayload, setMfaSetupPayload] = useState<{
    qrCodeDataUrl: string;
    secretBase32: string;
    backupCodes: string[];
  } | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState("");
  const [mfaRegenerateInput, setMfaRegenerateInput] = useState("");
  const [mfaDisableInput, setMfaDisableInput] = useState("");
  const [mfaDisableMode, setMfaDisableMode] = useState<"totp" | "backup">("totp");
  const [regeneratedCodes, setRegeneratedCodes] = useState<string[] | null>(null);
  const [enrollmentBackupCodes, setEnrollmentBackupCodes] = useState<string[] | null>(null);
  const [disableConfirmationOpen, setDisableConfirmationOpen] = useState(false);
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaMessage, setMfaMessage] = useState<string | null>(null);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const [policy, setPolicy] = useState<SecurityPasswordPolicy>(initialPolicy);
  const [policyLoading, setPolicyLoading] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyMessage, setPolicyMessage] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditCategory, setAuditCategory] = useState<"SECURITY" | "ALL">("SECURITY");
  const [auditSearch, setAuditSearch] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const initialAlertsRequestStartedRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const policyBaselineRef = useRef(initialPolicy);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const buildFilterQuery = useCallback(
    (extra: Record<string, string | number | undefined>) => {
      const qs = new URLSearchParams();
      if (institutionId) qs.set("institutionId", institutionId);
      if (range) qs.set("range", range);
      for (const [key, val] of Object.entries(extra)) {
        if (val !== undefined && String(val).trim() !== "") {
          qs.set(key, String(val));
        }
      }
      return qs.toString();
    },
    [institutionId, range]
  );

  const loadOverviewAndAlerts = useCallback(async () => {
    setOverviewLoading(true);
    setAlertsLoading(true);
    setOverviewError(null);
    setAlertsError(null);
    try {
      const query = buildFilterQuery({});
      const [ovRes, alRes] = await Promise.all([
        fetch(`/api/super-admin/security/overview?${query}`, { cache: "no-store" }),
        fetch(`/api/super-admin/security/alerts?${query}`, { cache: "no-store" }),
      ]);
      const [ovJson, alJson] = await Promise.all([ovRes.json(), alRes.json()]);
      if (!mountedRef.current) return;

      if (!ovRes.ok || !ovJson.success) {
        setOverviewAvailable(false);
        setOverviewError(ovJson.error || "Failed to load security overview.");
      } else {
        setOverviewAvailable(true);
        setOverview(ovJson.data);
        setLastRefreshedAt(new Date().toISOString());
      }

      if (!alRes.ok || !alJson.success) {
        setAlertsError(alJson.error || "Failed to load suspicious login alerts.");
      } else {
        setAlerts(alJson.data?.alerts ?? []);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : "Network failure loading security overview.";
      setOverviewAvailable(false);
      setOverviewError(msg);
      setAlertsError(msg);
    } finally {
      if (mountedRef.current) {
        setOverviewLoading(false);
        setAlertsLoading(false);
      }
    }
  }, [buildFilterQuery]);

  const loadAlertsOnly = useCallback(async () => {
    setAlertsLoading(true);
    setAlertsError(null);
    try {
      const query = buildFilterQuery({});
      const response = await fetch(`/api/super-admin/security/alerts?${query}`, { cache: "no-store" });
      const json = await response.json();
      if (!mountedRef.current) return;
      if (!response.ok || !json.success) {
        setAlertsError(json.error || "Failed to load suspicious login alerts.");
      } else {
        setAlerts(json.data?.alerts ?? []);
      }
    } catch (err) {
      if (mountedRef.current) {
        setAlertsError(err instanceof Error ? err.message : "Network failure loading suspicious alerts.");
      }
    } finally {
      if (mountedRef.current) setAlertsLoading(false);
    }
  }, [buildFilterQuery]);

  const loadLoginHistory = useCallback(
    async (pageNum = historyPage) => {
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const query = buildFilterQuery({
          status: historyStatus,
          search: historySearch.trim(),
          page: pageNum,
          pageSize: 15,
        });
        const res = await fetch(`/api/super-admin/security/login-history?${query}`, { cache: "no-store" });
        const json = await res.json();
        if (!mountedRef.current) return;
        if (!res.ok || !json.success) {
          setHistoryError(json.error || "Failed to load login history.");
        } else {
          setHistoryEntries(json.data.entries ?? []);
          setHistoryTotal(json.data.total ?? 0);
        }
      } catch (err) {
        if (mountedRef.current) {
          setHistoryError(err instanceof Error ? err.message : "Network failure loading login history.");
        }
      } finally {
        if (mountedRef.current) setHistoryLoading(false);
      }
    },
    [buildFilterQuery, historyPage, historySearch, historyStatus]
  );

  const loadSessions = useCallback(
    async (pageNum = sessionsPage) => {
      setSessionsLoading(true);
      setSessionsError(null);
      try {
        const qs = new URLSearchParams();
        if (institutionId) qs.set("institutionId", institutionId);
        if (sessionsSearch.trim()) qs.set("search", sessionsSearch.trim());
        qs.set("page", String(pageNum));
        qs.set("pageSize", "15");

        const res = await fetch(`/api/super-admin/security/sessions?${qs.toString()}`, { cache: "no-store" });
        const json = await res.json();
        if (!mountedRef.current) return;
        if (!res.ok || !json.success) {
          setSessionsError(json.error || "Failed to load active sessions.");
        } else {
          setSessions(json.data.sessions ?? []);
          setSessionsTotal(json.data.total ?? 0);
        }
      } catch (err) {
        if (mountedRef.current) {
          setSessionsError(err instanceof Error ? err.message : "Network failure loading active sessions.");
        }
      } finally {
        if (mountedRef.current) setSessionsLoading(false);
      }
    },
    [institutionId, sessionsPage, sessionsSearch]
  );

  const loadAuditReports = useCallback(
    async (pageNum = auditPage) => {
      setAuditLoading(true);
      setAuditError(null);
      try {
        const query = buildFilterQuery({
          category: auditCategory,
          search: auditSearch.trim(),
          page: pageNum,
          pageSize: 20,
        });
        const res = await fetch(`/api/super-admin/security/audit-reports?${query}`, { cache: "no-store" });
        const json = await res.json();
        if (!mountedRef.current) return;
        if (!res.ok || !json.success) {
          setAuditError(json.error || "Failed to load security audit reports.");
        } else {
          setAuditEntries(json.data.entries ?? []);
          setAuditTotal(json.data.total ?? 0);
        }
      } catch (err) {
        if (mountedRef.current) {
          setAuditError(err instanceof Error ? err.message : "Network failure loading security audit reports.");
        }
      } finally {
        if (mountedRef.current) setAuditLoading(false);
      }
    },
    [auditCategory, auditPage, auditSearch, buildFilterQuery]
  );

  const loadMfaStatus = useCallback(async () => {
    setMfaBusy(true);
    setMfaError(null);
    try {
      const response = await fetch("/api/super-admin/security/mfa", { cache: "no-store" });
      const json = await response.json();
      if (!mountedRef.current) return false;
      if (!response.ok || !json.success || !json.data?.statusAvailable) {
        setMfaStatus((status) => ({ ...status, statusAvailable: false }));
        setMfaError(json.error || "MFA enrollment status is unavailable.");
        return false;
      }
      setMfaStatus(json.data);
      return true;
    } catch (error) {
      if (mountedRef.current) {
        setMfaStatus((status) => ({ ...status, statusAvailable: false }));
        setMfaError(error instanceof Error ? error.message : "Network failure loading MFA status.");
      }
      return false;
    } finally {
      if (mountedRef.current) setMfaBusy(false);
    }
  }, []);

  const loadPasswordPolicy = useCallback(async () => {
    setPolicyLoading(true);
    setPolicyError(null);
    try {
      const response = await fetch("/api/super-admin/security/password-policy", { cache: "no-store" });
      const json = await response.json();
      if (!mountedRef.current) return false;
      if (!response.ok || !json.success) {
        setPolicyError(json.error || "Failed to load password policy.");
        return false;
      }
      setPolicy(json.data);
      policyBaselineRef.current = json.data;
      return true;
    } catch (error) {
      if (mountedRef.current) {
        setPolicyError(error instanceof Error ? error.message : "Network failure loading password policy.");
      }
      return false;
    } finally {
      if (mountedRef.current) setPolicyLoading(false);
    }
  }, []);

  // Sync overview & alerts whenever scope (institution/range) changes
  useEffect(() => {
    const initialOverviewMatchesScope =
      overview.appliedFilter.institutionId === (institutionId || null) &&
      overview.appliedFilter.range === range;
    if (initialOverviewMatchesScope) {
      if (!initialAlertsRequestStartedRef.current) {
        initialAlertsRequestStartedRef.current = true;
        void loadAlertsOnly();
      }
      return;
    }
    // This request already includes alerts. Prevent a second alerts-only fetch
    // when the matching overview state causes this effect to run again.
    initialAlertsRequestStartedRef.current = true;
    void loadOverviewAndAlerts();
  }, [institutionId, range, overview.appliedFilter.institutionId, overview.appliedFilter.range, loadAlertsOnly, loadOverviewAndAlerts]);

  // Lazy-fetch tab data when activated or scope/page changes
  useEffect(() => {
    if (activeTab === "history") void loadLoginHistory(historyPage);
    if (activeTab === "sessions") void loadSessions(sessionsPage);
    if (activeTab === "audit") void loadAuditReports(auditPage);
  }, [activeTab, historyPage, sessionsPage, auditPage, loadLoginHistory, loadSessions, loadAuditReports]);

  const handleRefresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setRefreshing(true);
    try {
      const requests: Promise<unknown>[] = [loadOverviewAndAlerts()];
      if (activeTab === "history") requests.push(loadLoginHistory(historyPage));
      if (activeTab === "sessions") requests.push(loadSessions(sessionsPage));
      if (activeTab === "mfa") requests.push(loadMfaStatus());
      if (activeTab === "policy") {
        if (JSON.stringify(policy) === JSON.stringify(policyBaselineRef.current)) {
          requests.push(loadPasswordPolicy());
        } else {
          setPolicyMessage("Unsaved policy changes were preserved; save them before reloading this section.");
        }
      }
      if (activeTab === "audit") requests.push(loadAuditReports(auditPage));
      await Promise.all(requests);
    } finally {
      refreshInFlightRef.current = false;
      if (mountedRef.current) setRefreshing(false);
    }
  }, [
    activeTab,
    auditPage,
    historyPage,
    loadAuditReports,
    loadLoginHistory,
    loadMfaStatus,
    loadOverviewAndAlerts,
    loadPasswordPolicy,
    loadSessions,
    policy,
    sessionsPage,
  ]);

  const handleAcknowledgeAlert = async (alertId: string) => {
    setAcknowledgingId(alertId);
    try {
      const res = await fetch("/api/super-admin/security/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setBannerMessage("Security alert acknowledged and recorded in the audit trail.");
        await loadOverviewAndAlerts();
      } else {
        setAlertsError(json.error || "Failed to acknowledge alert.");
      }
    } catch {
      setAlertsError("Network error while acknowledging alert.");
    } finally {
      setAcknowledgingId(null);
    }
  };

  const handleRevokeSession = async (session: ListedSecuritySession) => {
    setRevokingKey(session.id);
    setSessionsError(null);
    try {
      const res = await fetch("/api/super-admin/security/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke",
          sessionId: session.id,
          targetUserId: session.userId,
          source: session.source,
          reason: "Revoked via Security Control Centre",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSessionsError(json.error || "Failed to revoke session.");
      } else {
        setBannerMessage(`Session for ${session.email} revoked.`);
        await Promise.all([loadSessions(sessionsPage), loadOverviewAndAlerts()]);
      }
    } catch {
      setSessionsError("Network error revoking session.");
    } finally {
      setRevokingKey(null);
    }
  };

  const handleRevokeAllUserSessions = async (targetUserId: string, email: string) => {
    setRevokingKey(`all:${targetUserId}`);
    setSessionsError(null);
    try {
      const res = await fetch("/api/super-admin/security/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke_all",
          targetUserId,
          reason: "All sessions revoked via Security Control Centre",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSessionsError(json.error || "Failed to revoke account sessions.");
      } else {
        setBannerMessage(json.message || `All active sessions revoked for ${email}.`);
        await Promise.all([loadSessions(sessionsPage), loadOverviewAndAlerts()]);
      }
    } catch {
      setSessionsError("Network error revoking account sessions.");
    } finally {
      setRevokingKey(null);
    }
  };

  const handleMfaInitiateSetup = async () => {
    setMfaBusy(true);
    setMfaError(null);
    setMfaMessage(null);
    try {
      const res = await fetch("/api/super-admin/security/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup" }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setMfaError(json.error || "Unable to initiate 2FA setup.");
      } else {
        setMfaSetupPayload(json.data);
        setEnrollmentBackupCodes(null);
        setRegeneratedCodes(null);
      }
    } catch {
      setMfaError("Network error initiating 2FA setup.");
    } finally {
      setMfaBusy(false);
    }
  };

  const handleMfaConfirmEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    setMfaError(null);
    setMfaMessage(null);
    try {
      const res = await fetch("/api/super-admin/security/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enroll", totpCode: mfaCodeInput.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setMfaError(json.error || "Invalid or expired authenticator code. Enter a current code or restart setup.");
        setMfaCodeInput("");
      } else {
        const codes = mfaSetupPayload?.backupCodes ?? [];
        setMfaStatus(
          json.data?.statusAvailable
            ? json.data
            : {
                statusAvailable: false,
                isEnrolled: true,
                enrolledAt: null,
                remainingBackupCodes: codes.length,
                totalBackupCodes: codes.length,
              }
        );
        setEnrollmentBackupCodes(codes);
        setMfaSetupPayload(null);
        setMfaCodeInput("");
        setMfaMessage(json.message || "2FA enabled.");
        await loadOverviewAndAlerts();
      }
    } catch {
      setMfaError("Network error confirming 2FA enrollment.");
    } finally {
      setMfaBusy(false);
    }
  };

  const handleMfaRegenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    setMfaError(null);
    setMfaMessage(null);
    try {
      const res = await fetch("/api/super-admin/security/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "regenerate_codes", totpCode: mfaRegenerateInput.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setMfaError(json.error || "Could not regenerate backup codes.");
        setMfaRegenerateInput("");
      } else {
        setRegeneratedCodes(json.data.backupCodes);
        setMfaStatus(json.data.status);
        setMfaRegenerateInput("");
        setMfaMessage(json.message || "Backup recovery codes regenerated.");
      }
    } catch {
      setMfaError("Network error regenerating recovery codes.");
    } finally {
      setMfaBusy(false);
    }
  };

  const handleMfaDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    setMfaError(null);
    setMfaMessage(null);
    try {
      const payload =
        mfaDisableMode === "totp"
          ? { action: "disable", totpCode: mfaDisableInput.trim() }
          : { action: "disable", backupCode: mfaDisableInput.trim() };
      const res = await fetch("/api/super-admin/security/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setMfaError(json.error || "Verification failed.");
        setMfaDisableInput("");
      } else {
        setMfaStatus(json.data);
        setRegeneratedCodes(null);
        setEnrollmentBackupCodes(null);
        setMfaRegenerateInput("");
        setMfaDisableInput("");
        setDisableConfirmationOpen(false);
        setMfaMessage(json.message || "Two-factor authentication disabled.");
        await loadOverviewAndAlerts();
      }
    } catch {
      setMfaError("Network error disabling 2FA.");
    } finally {
      setMfaBusy(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPolicySaving(true);
    setPolicyError(null);
    setPolicyMessage(null);
    try {
      const res = await fetch("/api/super-admin/security/password-policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(policy),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setPolicyError(json.error || "Failed to update password policy.");
      } else {
        setPolicy(json.data);
        policyBaselineRef.current = json.data;
        setPolicyMessage(json.message || "Password policy updated.");
      }
    } catch {
      setPolicyError("Network error saving password policy.");
    } finally {
      setPolicySaving(false);
    }
  };

  const handleCopyRecoveryCodes = async (codes: string[]) => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopiedCodes(true);
      window.setTimeout(() => setCopiedCodes(false), 2500);
    } catch {
      setMfaError("Could not copy recovery codes. Select and copy them manually.");
    }
  };

  const selectedInstitutionName = institutionId
    ? overview.institutions.find((inst) => inst.id === institutionId)?.name ?? "Selected Institution"
    : "All Institutions (Platform-wide)";

  const maxTrendValue = Math.max(
    1,
    ...overview.trend.map((b) => Math.max(b.success, b.failed))
  );

  const historyTotalPages = Math.max(1, Math.ceil(historyTotal / 15));
  const sessionsTotalPages = Math.max(1, Math.ceil(sessionsTotal / 15));
  const auditTotalPages = Math.max(1, Math.ceil(auditTotal / 20));
  const visibleRecoveryCodes = enrollmentBackupCodes ?? regeneratedCodes;
  const activeTabLoading =
    activeTab === "overview"
      ? alertsLoading
      : activeTab === "history"
        ? historyLoading
        : activeTab === "sessions"
          ? sessionsLoading
          : activeTab === "mfa"
            ? mfaBusy
            : activeTab === "policy"
              ? policyLoading
              : auditLoading;
  const exportCsvUrl = `/api/super-admin/security/audit-reports?${buildFilterQuery({
    category: auditCategory,
    search: auditSearch.trim(),
    format: "csv",
  })}`;

  return (
    <div className="sa-dashboard sa-security-page">
      {/* Header & Institution / Window Scope Controls */}
      <section className="sa-welcome">
        <div>
          <span className="sa-eyebrow">Security Control Centre · {actorEmail}</span>
          <h1>Platform & Institution Security Operations</h1>
          <p>
            Scope: <strong>{selectedInstitutionName}</strong> ({overview.appliedFilter.fromStr} to{" "}
            {overview.appliedFilter.toStr})
          </p>
        </div>
      </section>

      <div className="sa-card sa-security-toolbar">
        <div className="sa-sec-toolbar">
          <label>
            Institution Scope
            <select
              aria-label="Filter security monitoring by institution"
              value={institutionId}
              disabled={overviewLoading || refreshing}
              onChange={(e) => {
                setInstitutionId(e.target.value);
                setHistoryPage(1);
                setSessionsPage(1);
                setAuditPage(1);
              }}
              className="sa-security-institution-select"
            >
              <option value="">All Institutions (Platform-wide)</option>
              {overview.institutions.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name} {inst.code ? `(${inst.code})` : ""}
                </option>
              ))}
            </select>
          </label>

          <div className="sa-filter-presets" role="group" aria-label="Monitoring window presets">
            {RANGE_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className={range === preset.key ? "is-active" : undefined}
                aria-pressed={range === preset.key}
                onClick={() => setRange(preset.key)}
                disabled={overviewLoading || refreshing}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="sa-security-toolbar-end">
            {lastRefreshedAt && (
              <span className="sa-security-refreshed-at">
                Last refreshed {formatDateTime(lastRefreshedAt)}
              </span>
            )}
            <button
              type="button"
              className="sa-secondary-button sa-refresh-button sa-security-refresh-button"
              onClick={() => void handleRefresh()}
              disabled={refreshing || overviewLoading || activeTabLoading || policySaving}
              aria-busy={refreshing}
            >
              <RefreshCw size={15} className={refreshing ? "sa-security-refreshing" : undefined} />
              <span>{refreshing ? "Refreshing…" : "Refresh"}</span>
            </button>
          </div>
        </div>
      </div>

      {bannerMessage && (
        <div
          className="sa-card sa-security-banner"
          role="status"
          style={{
            marginBottom: 16,
            borderColor: "#86efac",
            background: "#f0fdf4",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span style={{ color: "#166534", fontSize: 13, fontWeight: 600 }}>{bannerMessage}</span>
          <button
            type="button"
            className="sa-secondary-button"
            onClick={() => setBannerMessage(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {overviewError && (
        <div className="sa-data-error" role="alert" style={{ marginBottom: 16 }}>
          <AlertTriangle size={18} />
          <div>
            <strong>Could not load security metrics</strong>
            <div style={{ fontSize: 12 }}>{overviewError}</div>
          </div>
        </div>
      )}

      {/* Standardized KPI Row */}
      <section className="sa-stats sa-dashboard-stats sa-security-kpi-grid" aria-label="Security metrics summary">
        <SuperAdminKpiCard
          className="sa-security-kpi"
          label="Active Sessions"
          value={overview.kpis.activeSessions}
          note="Across ERP, Teacher & Support"
          icon={MonitorSmartphone}
          tone="blue"
          loading={overviewLoading}
          empty={!overviewAvailable}
          emptyText="Unavailable"
          onClick={() => setActiveTab("sessions")}
        />
        <SuperAdminKpiCard
          className="sa-security-kpi"
          label="Successful Logins"
          value={overview.kpis.successfulLogins}
          note={`Window: ${range.toUpperCase()}`}
          icon={UserCheck}
          tone="green"
          loading={overviewLoading}
          empty={!overviewAvailable}
          emptyText="Unavailable"
          onClick={() => {
            setHistoryStatus("SUCCESS");
            setHistoryPage(1);
            setActiveTab("history");
          }}
        />
        <SuperAdminKpiCard
          className="sa-security-kpi"
          label="Failed Logins"
          value={overview.kpis.failedLogins}
          note="Invalid credential & MFA attempts"
          icon={XCircle}
          tone="orange"
          loading={overviewLoading}
          empty={!overviewAvailable}
          emptyText="Unavailable"
          onClick={() => {
            setHistoryStatus("FAILED");
            setHistoryPage(1);
            setActiveTab("history");
          }}
        />
        <SuperAdminKpiCard
          className="sa-security-kpi"
          label="Suspicious Alerts"
          value={overview.kpis.suspiciousAlerts}
          note={`${overview.alertsCountTotal} total detected`}
          icon={ShieldAlert}
          tone="red"
          loading={overviewLoading}
          empty={!overviewAvailable}
          emptyText="Unavailable"
          onClick={() => setActiveTab("overview")}
        />
        <SuperAdminKpiCard
          className="sa-security-kpi"
          label="Active Lockouts"
          value={overview.kpis.activeLockouts}
          note={institutionId ? "Institution account lockouts; IP limits are platform-wide" : "Active account and IP lockouts"}
          icon={Lock}
          tone="violet"
          loading={overviewLoading}
          empty={!overviewAvailable}
          emptyText="Unavailable"
          onClick={!institutionId ? () => setActiveTab("overview") : undefined}
        />
        <SuperAdminKpiCard
          className="sa-security-kpi"
          label="MFA Enrolled Admins"
          value={overview.kpis.mfaEnrolledAdmins}
          note={`${overview.kpis.mfaPendingAdmins} pending · ${overview.kpis.mfaNotEnrolledAdmins} not enrolled`}
          icon={ShieldCheck}
          tone="teal"
          loading={overviewLoading}
          empty={!overviewAvailable}
          emptyText="Unavailable"
          onClick={() => setActiveTab("mfa")}
        />
      </section>

      {/* Module Navigation Tabs */}
      <div className="sa-card sa-security-tab-panel">
        <div className="sa-sec-tabs" role="tablist" aria-label="Security Control Centre sections">
          {(
            [
              { id: "overview", label: "Overview & Alerts", icon: ShieldAlert },
              { id: "history", label: "Login History", icon: Activity },
              { id: "sessions", label: "Active Sessions", icon: Users },
              { id: "mfa", label: "Two-Factor Auth", icon: KeyRound },
              { id: "policy", label: "Password Policy", icon: Sliders },
              { id: "audit", label: "Audit Reports", icon: Shield },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`sa-sec-tab ${active ? "is-active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={15} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Overview & Suspicious Login Alerts */}
        {activeTab === "overview" && (
          <div style={{ marginTop: 18, display: "grid", gap: 20 }}>
            <div>
              <h2 style={{ margin: "0 0 6px", fontSize: 16 }}>Authentication & Failed Login Trend</h2>
              <p className="sa-muted-copy" style={{ margin: "0 0 14px", fontSize: 12 }}>
                Tracks verified authentication successes vs. failed attempts across {selectedInstitutionName}.
              </p>
              {overview.trend.length === 0 ? (
                <div className="sa-chart-empty">No authentication trend data in this period.</div>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {overview.trend.slice(-12).map((point) => (
                    <div key={point.label} className="sa-horizontal-bar">
                      <div>
                        <span>{point.label}</span>
                        <strong>
                          {point.success} ok · {point.failed} failed
                        </strong>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        <div className="sa-horizontal-track" title={`Successful: ${point.success}`}>
                          <span
                            style={{
                              width: `${Math.max(point.success > 0 ? 4 : 0, (point.success / maxTrendValue) * 100)}%`,
                              background: "#16a34a",
                            }}
                          />
                        </div>
                        <div className="sa-horizontal-track" title={`Failed: ${point.failed}`}>
                          <span
                            style={{
                              width: `${Math.max(point.failed > 0 ? 4 : 0, (point.failed / maxTrendValue) * 100)}%`,
                              background: "#dc2626",
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ borderTop: "1px solid var(--sa-border)", paddingTop: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16 }}>Suspicious Activity & Anomaly Alerts</h2>
                  <p className="sa-muted-copy" style={{ margin: "4px 0 0", fontSize: 12 }}>
                    Generated strictly from observed failed bursts, active lockouts, MFA failures, and multi-device sign-ins.
                  </p>
                </div>
              </div>

              {alertsError && (
                <div className="sa-data-error" role="alert" style={{ marginBottom: 12 }}>
                  <AlertTriangle size={16} />
                  <span>{alertsError}</span>
                </div>
              )}

              {alertsLoading ? (
                <div className="sa-dashboard-loading">
                  <span className="sa-loading-spinner" />
                  <span>Analyzing security events…</span>
                </div>
              ) : alerts.length === 0 ? (
                <div className="sa-chart-empty">No suspicious authentication alerts detected in this period.</div>
              ) : (
                <div className="sa-table-wrap">
                  <table className="sa-table sa-security-table">
                    <thead>
                      <tr>
                        <th>Severity</th>
                        <th>Alert</th>
                        <th>Account</th>
                        <th>Institution</th>
                        <th>IP</th>
                        <th>Detected</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {alerts.map((alert) => (
                        <tr key={alert.id}>
                          <td>
                            <span
                              className={`sa-sec-badge ${
                                alert.severity === "HIGH"
                                  ? "sa-sec-badge-danger"
                                  : alert.severity === "MEDIUM"
                                    ? "sa-sec-badge-warn"
                                    : "sa-sec-badge-neutral"
                              }`}
                            >
                              {alert.severity}
                            </span>
                          </td>
                          <td>
                            <strong>{alert.title}</strong>
                            <div style={{ fontSize: 11, color: "var(--sa-muted)" }}>{alert.description}</div>
                          </td>
                          <td>{alert.account}</td>
                          <td>{alert.institutionName ?? "Platform"}</td>
                          <td style={{ fontFamily: "monospace", fontSize: 12 }}>{alert.ipAddress ?? "—"}</td>
                          <td>{formatDateTime(alert.detectedAt)}</td>
                          <td>
                            {alert.acknowledged ? (
                              <span className="sa-sec-badge sa-sec-badge-ok">Acknowledged</span>
                            ) : (
                              <span className="sa-sec-badge sa-sec-badge-warn">Open</span>
                            )}
                          </td>
                          <td>
                            {!alert.acknowledged ? (
                              <button
                                type="button"
                                className="sa-secondary-button"
                                disabled={acknowledgingId === alert.id}
                                onClick={() => handleAcknowledgeAlert(alert.id)}
                              >
                                {acknowledgingId === alert.id ? "Saving…" : "Acknowledge"}
                              </button>
                            ) : (
                              <span style={{ fontSize: 11, color: "var(--sa-muted)" }}>
                                By {alert.acknowledgedBy ?? "Admin"}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Login History & Failed Login Attempts */}
        {activeTab === "history" && (
          <div style={{ marginTop: 18 }}>
            <div className="sa-sec-toolbar">
              <label style={{ flex: "1 1 240px" }}>
                Search Email, IP or Action
                <input
                  type="search"
                  placeholder="Search user@domain.com, IP, reason…"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                />
              </label>
              <label>
                Attempt Outcome
                <select
                  value={historyStatus}
                  onChange={(e) => {
                    setHistoryStatus(e.target.value as "ALL" | "SUCCESS" | "FAILED");
                    setHistoryPage(1);
                  }}
                >
                  <option value="ALL">All Attempts</option>
                  <option value="SUCCESS">Successful Logins</option>
                  <option value="FAILED">Failed Attempts Only</option>
                </select>
              </label>
              <button
                type="button"
                className="sa-primary-button"
                onClick={() => {
                  setHistoryPage(1);
                  void loadLoginHistory(1);
                }}
                disabled={historyLoading}
              >
                <Search size={14} />
                <span>Filter</span>
              </button>
            </div>

            {historyError && (
              <div className="sa-data-error" role="alert" style={{ marginBottom: 12 }}>
                <AlertTriangle size={16} />
                <span>{historyError}</span>
              </div>
            )}

            {historyLoading ? (
              <div className="sa-dashboard-loading">
                <span className="sa-loading-spinner" />
                <span>Loading login history…</span>
              </div>
            ) : historyEntries.length === 0 ? (
              <div className="sa-chart-empty">No login history records match the active filters.</div>
            ) : (
              <>
                <div className="sa-table-wrap">
                  <table className="sa-table sa-security-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Account</th>
                        <th>Institution</th>
                        <th>Outcome</th>
                        <th>IP Address</th>
                        <th>Device / User Agent</th>
                        <th>Session ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyEntries.map((entry) => (
                        <tr key={entry.id}>
                          <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(entry.timestamp)}</td>
                          <td>
                            <strong>{entry.email}</strong>
                            <div style={{ fontSize: 11, color: "var(--sa-muted)" }}>
                              {entry.role ?? "USER"} · {entry.action}
                            </div>
                          </td>
                          <td>{entry.institutionName ?? "Platform"}</td>
                          <td>
                            <span
                              className={`sa-sec-badge ${
                                entry.result === "SUCCESS" ? "sa-sec-badge-ok" : "sa-sec-badge-danger"
                              }`}
                            >
                              {entry.result}
                            </span>
                            {entry.reason && (
                              <div style={{ fontSize: 11, color: "var(--sa-muted)", marginTop: 3 }}>
                                {entry.reason}
                              </div>
                            )}
                          </td>
                          <td style={{ fontFamily: "monospace", fontSize: 12 }}>{entry.ipAddress ?? "—"}</td>
                          <td>
                            <div>{entry.deviceLabel}</div>
                          </td>
                          <td style={{ fontFamily: "monospace", fontSize: 11 }}>
                            {entry.sessionId ? entry.sessionId.slice(0, 12) + "…" : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="sa-pagination" style={{ marginTop: 14 }}>
                  <span style={{ fontSize: 12, color: "var(--sa-muted)" }}>
                    Showing page {historyPage} of {historyTotalPages} ({historyTotal} events)
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="sa-secondary-button"
                      disabled={historyPage <= 1 || historyLoading}
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="sa-secondary-button"
                      disabled={historyPage >= historyTotalPages || historyLoading}
                      onClick={() => setHistoryPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: Active Sessions & Server-Side Revocation */}
        {activeTab === "sessions" && (
          <div style={{ marginTop: 18 }}>
            <div className="sa-sec-toolbar">
              <label style={{ flex: "1 1 260px" }}>
                Search Active Sessions
                <input
                  type="search"
                  placeholder="Search user email, role, device, institution…"
                  value={sessionsSearch}
                  onChange={(e) => setSessionsSearch(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="sa-primary-button"
                onClick={() => {
                  setSessionsPage(1);
                  void loadSessions(1);
                }}
                disabled={sessionsLoading}
              >
                <Search size={14} />
                <span>Search</span>
              </button>
            </div>

            {sessionsError && (
              <div className="sa-data-error" role="alert" style={{ marginBottom: 12 }}>
                <AlertTriangle size={16} />
                <span>{sessionsError}</span>
              </div>
            )}

            {sessionsLoading ? (
              <div className="sa-dashboard-loading">
                <span className="sa-loading-spinner" />
                <span>Loading active sessions…</span>
              </div>
            ) : sessions.length === 0 ? (
              <div className="sa-chart-empty">No active sessions found for the selected scope.</div>
            ) : (
              <>
                <div className="sa-table-wrap">
                  <table className="sa-table sa-security-table">
                    <thead>
                      <tr>
                        <th>User</th>
                        <th>Institution</th>
                        <th>Device & IP</th>
                        <th>Last Activity</th>
                        <th>Expires</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessions.map((session) => (
                        <tr key={`${session.source}:${session.id}`}>
                          <td>
                            <strong>{session.email}</strong>
                            <div style={{ fontSize: 11, color: "var(--sa-muted)" }}>
                              {session.role} · {session.source}
                            </div>
                          </td>
                          <td>{session.institutionName ?? "Platform"}</td>
                          <td>
                            <div>{session.deviceLabel}</div>
                            <div style={{ fontFamily: "monospace", fontSize: 11, color: "var(--sa-muted)" }}>
                              {session.ipAddress ?? "No IP recorded"}
                            </div>
                          </td>
                          <td>{formatDateTime(session.lastActiveAt)}</td>
                          <td>{formatDateTime(session.expiresAt)}</td>
                          <td>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="sa-secondary-button"
                                disabled={revokingKey === session.id}
                                onClick={() => handleRevokeSession(session)}
                              >
                                {revokingKey === session.id ? "Revoking…" : "Revoke Session"}
                              </button>
                              <button
                                type="button"
                                className="sa-secondary-button"
                                style={{ color: "#b91c1c", borderColor: "#fecaca" }}
                                disabled={revokingKey === `all:${session.userId}`}
                                onClick={() => handleRevokeAllUserSessions(session.userId, session.email)}
                              >
                                Revoke All
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="sa-pagination" style={{ marginTop: 14 }}>
                  <span style={{ fontSize: 12, color: "var(--sa-muted)" }}>
                    Page {sessionsPage} of {sessionsTotalPages} ({sessionsTotal} active session(s))
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="sa-secondary-button"
                      disabled={sessionsPage <= 1 || sessionsLoading}
                      onClick={() => setSessionsPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="sa-secondary-button"
                      disabled={sessionsPage >= sessionsTotalPages || sessionsLoading}
                      onClick={() => setSessionsPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: Two-Factor Authentication (TOTP + QR + Recovery Codes) */}
        {activeTab === "mfa" && (
          <div className="sa-security-tab-content">
            <section className="sa-security-mfa-status">
              <div>
                <span className="sa-eyebrow">Account security</span>
                <h2>Super Admin two-factor authentication</h2>
                <p className="sa-muted-copy">
                  Account: <strong>{actorEmail}</strong>
                </p>
                <p className="sa-muted-copy">
                  {!mfaStatus.statusAvailable
                    ? "Enrollment status could not be verified. No changes are available until status can be confirmed."
                    : mfaStatus.isEnrolled
                      ? `Enrolled ${formatDateTime(mfaStatus.enrolledAt)} · ${mfaStatus.remainingBackupCodes}/${mfaStatus.totalBackupCodes} recovery codes remaining`
                      : "Two-factor authentication is not currently enrolled."}
                </p>
              </div>
              <span
                className={`sa-sec-badge ${
                  !mfaStatus.statusAvailable
                    ? "sa-sec-badge-danger"
                    : mfaStatus.isEnrolled
                      ? "sa-sec-badge-ok"
                      : "sa-sec-badge-warn"
                }`}
                aria-live="polite"
              >
                {!mfaStatus.statusAvailable ? (
                  <AlertTriangle size={13} />
                ) : mfaStatus.isEnrolled ? (
                  <CheckCircle2 size={13} />
                ) : (
                  <ShieldOff size={13} />
                )}
                {!mfaStatus.statusAvailable
                  ? "Status Unavailable"
                  : mfaStatus.isEnrolled
                    ? "2FA Enabled"
                    : "Not Enrolled"}
              </span>
            </section>

            {mfaError && (
              <div className="sa-data-error" role="alert">
                <AlertTriangle size={16} />
                <span>{mfaError}</span>
              </div>
            )}

            {mfaMessage && (
              <div className="sa-security-success-message" role="status">
                {mfaMessage}
              </div>
            )}

            {mfaStatus.isEnrolled && visibleRecoveryCodes && (
              <section className="sa-security-recovery-codes">
                <div className="sa-security-recovery-heading">
                  <div>
                    <strong>Save your recovery codes now</strong>
                    <p>These one-time codes are shown only after enrollment or regeneration. Store them securely.</p>
                  </div>
                  <button
                    type="button"
                    className="sa-secondary-button"
                    onClick={() => void handleCopyRecoveryCodes(visibleRecoveryCodes)}
                  >
                    {copiedCodes ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedCodes ? "Copied" : "Copy codes"}</span>
                  </button>
                </div>
                <div className="sa-sec-codes-grid">
                  {visibleRecoveryCodes.map((code) => (
                    <div key={code} className="sa-sec-code-pill">
                      {code}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {!mfaStatus.statusAvailable && (
              <div className="sa-security-mfa-actions">
                <button
                  type="button"
                  className="sa-secondary-button"
                  disabled={mfaBusy}
                  onClick={() => void loadMfaStatus()}
                >
                  <RefreshCw size={14} className={mfaBusy ? "sa-security-refreshing" : undefined} />
                  <span>{mfaBusy ? "Checking status…" : "Retry status check"}</span>
                </button>
              </div>
            )}

            {mfaStatus.statusAvailable && !mfaStatus.isEnrolled && !mfaSetupPayload && (
              <section className="sa-security-mfa-cta">
                <div>
                  <h3>Protect your administrator account</h3>
                  <p>Use an authenticator app to add a time-based verification step to Super Admin sign-in.</p>
                </div>
                <button
                  type="button"
                  className="sa-primary-button"
                  disabled={mfaBusy}
                  onClick={handleMfaInitiateSetup}
                >
                  <KeyRound size={16} aria-hidden="true" />
                  <span>{mfaBusy ? "Generating QR code…" : "Begin 2FA Enrollment"}</span>
                </button>
              </section>
            )}

            {mfaStatus.statusAvailable && !mfaStatus.isEnrolled && mfaSetupPayload && (
              <div className="sa-security-mfa-enrollment">
                <section className="sa-security-mfa-step">
                  <div>
                    <span className="sa-security-step-number">1</span>
                    <h3>Connect your authenticator app</h3>
                    <p>Scan this QR code using your authenticator app. Keep this page private while the code is visible.</p>
                  </div>
                  <div className="sa-security-mfa-qr">
                    <img
                      src={mfaSetupPayload.qrCodeDataUrl}
                      alt="TOTP enrollment QR code for the Super Admin account"
                    />
                    <details>
                      <summary>Can’t scan? Enter setup key manually</summary>
                      <code>{mfaSetupPayload.secretBase32}</code>
                    </details>
                  </div>
                </section>

                <section className="sa-security-mfa-step">
                  <div>
                    <span className="sa-security-step-number">2</span>
                    <h3>Verify and activate</h3>
                    <p>Enter the current 6-digit code from the authenticator app. Recovery codes appear only after verification succeeds.</p>
                  </div>
                  <form onSubmit={handleMfaConfirmEnroll} className="sa-security-mfa-form">
                    <label>
                      Verification code
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoComplete="one-time-code"
                        required
                        placeholder="123456"
                        value={mfaCodeInput}
                        onChange={(e) => setMfaCodeInput(e.target.value.replace(/\D/g, ""))}
                      />
                    </label>
                    <div className="sa-security-mfa-actions">
                      <button
                        type="submit"
                        className="sa-primary-button"
                        disabled={mfaBusy || mfaCodeInput.length !== 6}
                      >
                        {mfaBusy ? "Verifying…" : "Confirm and activate"}
                      </button>
                      <button
                        type="button"
                        className="sa-secondary-button"
                        disabled={mfaBusy}
                        onClick={handleMfaInitiateSetup}
                      >
                        <RefreshCw size={14} />
                        <span>Restart setup</span>
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}

            {mfaStatus.statusAvailable && mfaStatus.isEnrolled && (
              <div className="sa-security-mfa-enrolled">
                <form onSubmit={handleMfaRegenerateCodes} className="sa-security-mfa-form">
                  <label>
                    Current authenticator code
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoComplete="one-time-code"
                      placeholder="123456"
                      value={mfaRegenerateInput}
                      onChange={(e) => setMfaRegenerateInput(e.target.value.replace(/\D/g, ""))}
                    />
                  </label>
                  <button
                    type="submit"
                    className="sa-secondary-button"
                    disabled={mfaBusy || mfaRegenerateInput.trim().length !== 6}
                  >
                    <RefreshCw size={14} />
                    <span>Regenerate recovery codes</span>
                  </button>
                </form>

                <form onSubmit={handleMfaDisable} className="sa-security-mfa-disable">
                  <label>
                    Verification method
                    <select
                      value={mfaDisableMode}
                      onChange={(e) => {
                        setMfaDisableMode(e.target.value as "totp" | "backup");
                        setMfaDisableInput("");
                        setDisableConfirmationOpen(false);
                      }}
                    >
                      <option value="totp">Use 6-Digit Authenticator Code</option>
                      <option value="backup">Use Emergency Backup Code</option>
                    </select>
                  </label>
                  <label>
                    {mfaDisableMode === "totp" ? "Current authenticator code" : "Unused recovery code"}
                    <input
                      type="text"
                      inputMode={mfaDisableMode === "totp" ? "numeric" : undefined}
                      maxLength={mfaDisableMode === "totp" ? 6 : 12}
                      required
                      autoComplete="one-time-code"
                      value={mfaDisableInput}
                      onChange={(e) =>
                        setMfaDisableInput(
                          mfaDisableMode === "totp" ? e.target.value.replace(/\D/g, "") : e.target.value
                        )
                      }
                    />
                  </label>
                  {!disableConfirmationOpen ? (
                    <button
                      type="button"
                      className="sa-security-danger-button"
                      disabled={mfaBusy || mfaDisableInput.trim().length < 6}
                      onClick={() => setDisableConfirmationOpen(true)}
                    >
                      <ShieldOff size={14} />
                      <span>Disable 2FA</span>
                    </button>
                  ) : (
                    <div className="sa-security-disable-confirmation" role="group" aria-label="Confirm disabling two-factor authentication">
                      <p>Disabling 2FA reduces account protection. Confirm only if you intend to continue.</p>
                      <button
                        type="submit"
                        className="sa-security-danger-button"
                        disabled={mfaBusy || mfaDisableInput.trim().length < 6}
                      >
                        {mfaBusy ? "Verifying…" : "Confirm and disable"}
                      </button>
                      <button
                        type="button"
                        className="sa-secondary-button"
                        disabled={mfaBusy}
                        onClick={() => setDisableConfirmationOpen(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </form>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: Password & Lockout Policy */}
        {activeTab === "policy" && (
          <form
            onSubmit={handleSavePolicy}
            className="sa-security-policy-form"
            style={{ marginTop: 18, maxWidth: 740, display: "grid", gap: 16 }}
            aria-busy={policyLoading || policySaving}
          >
            {policyLoading && (
              <div className="sa-security-inline-loading" role="status">
                <span className="sa-loading-spinner" />
                <span>Refreshing password policy…</span>
              </div>
            )}
            <p className="sa-muted-copy" style={{ margin: 0, fontSize: 12 }}>
              Changes take effect immediately across password change, password reset, setup flows, and brute-force rate limiting.
            </p>

            {policyError && (
              <div className="sa-data-error" role="alert">
                <AlertTriangle size={16} />
                <span>{policyError}</span>
              </div>
            )}
            {policyMessage && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: "1px solid #86efac",
                  background: "#f0fdf4",
                  color: "#166534",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {policyMessage}
              </div>
            )}

            <div className="sa-form-grid">
              <label>
                Minimum Length (8–32)
                <input
                  type="number"
                  min={8}
                  max={32}
                  value={policy.minLength}
                  onChange={(e) => setPolicy((p) => ({ ...p, minLength: Number(e.target.value) || 8 }))}
                />
              </label>
              <label>
                Password Reuse History (0–10)
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={policy.preventPasswordReuseCount}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, preventPasswordReuseCount: Number(e.target.value) || 0 }))
                  }
                />
              </label>
              <label>
                Password Expiry Days (0 = off)
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={policy.passwordExpiryDays}
                  onChange={(e) => setPolicy((p) => ({ ...p, passwordExpiryDays: Number(e.target.value) || 0 }))}
                />
              </label>
              <label>
                Max Failed Logins (3–20)
                <input
                  type="number"
                  min={3}
                  max={20}
                  value={policy.maxFailedLoginAttempts}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, maxFailedLoginAttempts: Number(e.target.value) || 5 }))
                  }
                />
              </label>
              <label>
                Lockout Duration Minutes (5–120)
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={policy.lockoutDurationMinutes}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, lockoutDurationMinutes: Number(e.target.value) || 15 }))
                  }
                />
              </label>
              <label>
                IP Burst Limit (10–100)
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={policy.ipRateLimitMaxAttempts}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, ipRateLimitMaxAttempts: Number(e.target.value) || 20 }))
                  }
                />
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
              {(
                [
                  { key: "requireUppercase", label: "Require uppercase letter (A-Z)" },
                  { key: "requireLowercase", label: "Require lowercase letter (a-z)" },
                  { key: "requireNumbers", label: "Require numeric digit (0-9)" },
                  { key: "requireSpecialChars", label: "Require special symbol (!@#…)" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--sa-border)",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={policy[item.key]}
                    onChange={(e) => setPolicy((p) => ({ ...p, [item.key]: e.target.checked }))}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <div>
              <button type="submit" className="sa-primary-button" disabled={policySaving || policyLoading}>
                <ShieldCheck size={15} />
                <span>{policySaving ? "Saving Policy…" : "Save Password & Lockout Policy"}</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 6: Security Audit Reports & CSV Export */}
        {activeTab === "audit" && (
          <div style={{ marginTop: 18 }}>
            <div className="sa-sec-toolbar">
              <label style={{ flex: "1 1 240px" }}>
                Search Audit Trail
                <input
                  type="search"
                  placeholder="Search action, actor, entity ID, IP, request ID…"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                />
              </label>
              <label>
                Event Scope
                <select
                  value={auditCategory}
                  onChange={(e) => {
                    setAuditCategory(e.target.value as "SECURITY" | "ALL");
                    setAuditPage(1);
                  }}
                >
                  <option value="SECURITY">Security & Auth Events</option>
                  <option value="ALL">All Platform Audit Events</option>
                </select>
              </label>
              <button
                type="button"
                className="sa-primary-button"
                onClick={() => {
                  setAuditPage(1);
                  void loadAuditReports(1);
                }}
                disabled={auditLoading}
              >
                <Search size={14} />
                <span>Filter</span>
              </button>
              <a href={exportCsvUrl} className="sa-secondary-button" download>
                <Download size={14} />
                <span>Export CSV</span>
              </a>
            </div>

            {auditError && (
              <div className="sa-data-error" role="alert" style={{ marginBottom: 12 }}>
                <AlertTriangle size={16} />
                <span>{auditError}</span>
              </div>
            )}

            {auditLoading ? (
              <div className="sa-dashboard-loading">
                <span className="sa-loading-spinner" />
                <span>Loading audit reports…</span>
              </div>
            ) : auditEntries.length === 0 ? (
              <div className="sa-chart-empty">No audit records match the active filters.</div>
            ) : (
              <>
                <div className="sa-table-wrap">
                  <table className="sa-table sa-security-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Actor</th>
                        <th>Institution</th>
                        <th>Action</th>
                        <th>Entity</th>
                        <th>Result</th>
                        <th>IP</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditEntries.map((row) => (
                        <tr key={row.id}>
                          <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(row.createdAt)}</td>
                          <td>{row.actor}</td>
                          <td>{row.institutionName ?? "Platform"}</td>
                          <td>
                            <strong>{row.action}</strong>
                            {row.reason && (
                              <div style={{ fontSize: 11, color: "var(--sa-muted)" }}>{row.reason}</div>
                            )}
                          </td>
                          <td>
                            {row.entity}
                            {row.entityId ? ` (${row.entityId.slice(0, 10)})` : ""}
                          </td>
                          <td>
                            <span
                              className={`sa-sec-badge ${
                                row.result === "FAILED" ? "sa-sec-badge-danger" : "sa-sec-badge-ok"
                              }`}
                            >
                              {row.result}
                            </span>
                          </td>
                          <td style={{ fontFamily: "monospace", fontSize: 12 }}>{row.ipAddress ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="sa-pagination" style={{ marginTop: 14 }}>
                  <span style={{ fontSize: 12, color: "var(--sa-muted)" }}>
                    Page {auditPage} of {auditTotalPages} ({auditTotal} audit entries)
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="sa-secondary-button"
                      disabled={auditPage <= 1 || auditLoading}
                      onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="sa-secondary-button"
                      disabled={auditPage >= auditTotalPages || auditLoading}
                      onClick={() => setAuditPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
