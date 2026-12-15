"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/ui/button";
import { ChangePasswordModal } from "@/components/shared/ChangePasswordModal";
import { applyStudentPreferencesToDocument } from "@/components/student/StudentPreferencesApplier";
import {
  DEFAULT_STUDENT_PREFERENCES,
  type StudentDateFormat,
  type StudentFontSize,
  type StudentNotificationCategories,
  type StudentPreferences,
  type StudentThemeMode,
  type StudentTimeFormat,
} from "@/lib/student/settings-shared";
import {
  Accessibility,
  Bell,
  CheckCircle2,
  HelpCircle,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  Mail,
  Palette,
  Phone,
  Shield,
  Ticket,
  User,
} from "lucide-react";

type SettingsTab =
  | "account"
  | "security"
  | "notifications"
  | "appearance"
  | "accessibility"
  | "support";

interface SecurityData {
  lastLoginAt: string | null;
  sessionTimeoutHours: number;
  twoFactor: {
    supported: boolean;
    enabled: boolean;
    note: string;
  };
  activeSessions: Array<{
    id: string;
    deviceLabel: string;
    ipAddress: string | null;
    createdAt: string;
    lastActiveAt: string;
    expiresAt: string;
    isCurrent: boolean;
  }>;
  loginHistory: Array<{
    id: string;
    action: string;
    deviceLabel: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
}

const NOTIFICATION_CATEGORY_OPTIONS: Array<{
  key: keyof StudentNotificationCategories;
  label: string;
  description: string;
}> = [
  { key: "attendanceUpdates", label: "Attendance Updates", description: "Daily attendance logs and leave approvals." },
  { key: "assignmentReminders", label: "Assignment & LMS Reminders", description: "New assignments, quizzes, and study materials." },
  { key: "examSchedules", label: "Examination Schedules", description: "Hall tickets, exam timetables, and seating updates." },
  { key: "examResults", label: "Exam Results & Assessments", description: "Published results, report cards, and internal marks." },
  { key: "feeReminders", label: "Fee Payment Reminders", description: "Upcoming fee invoices and payment receipts." },
  { key: "timetableChanges", label: "Timetable Changes", description: "Schedule updates and room or faculty changes." },
  { key: "announcements", label: "College Announcements", description: "Campus circulars, events, and general notices." },
];

const FAQ_ITEMS = [
  {
    q: "How do I update my registered email or mobile number?",
    a: "Go to My Profile and click Edit Profile to submit a Profile Correction Request. Student, Father, and Mother phone/email fields can each be changed once and require Institution Admin approval.",
  },
  {
    q: "Why can I not turn off System & Security alerts?",
    a: "Mandatory institutional alerts (password updates, security notices, and profile correction decisions) are required for account integrity and cannot be muted.",
  },
  {
    q: "How long does my login session stay active?",
    a: "Sessions automatically expire after 24 hours or immediately when you change your password or sign out from other devices.",
  },
];

export default function StudentSettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTab>("account");
  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [profile, setProfile] = useState<any>(null);
  const [prefs, setPrefs] = useState<StudentPreferences>(DEFAULT_STUDENT_PREFERENCES);
  const [mandatoryCategories, setMandatoryCategories] = useState<string[]>([]);
  const [security, setSecurity] = useState<SecurityData | null>(null);

  const [tickets, setTickets] = useState<any[]>([]);
  const [ticketForm, setTicketForm] = useState({
    category: "TECHNICAL",
    subject: "",
    description: "",
    priority: "NORMAL",
  });
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [showRequiredFieldsAlert, setShowRequiredFieldsAlert] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [profRes, prefRes, secRes, ticketRes] = await Promise.all([
        fetch("/api/student/profile", { credentials: "include", cache: "no-store" }).then((r) => r.json()),
        fetch("/api/student/settings/preferences", { credentials: "include", cache: "no-store" }).then((r) => r.json()),
        fetch("/api/student/settings/security", { credentials: "include", cache: "no-store" }).then((r) => r.json()),
        fetch("/api/student/queries", { credentials: "include", cache: "no-store" }).then((r) => r.json()),
      ]);

      if (profRes?.success) setProfile(profRes.data);
      if (prefRes?.success && prefRes?.data) {
        setPrefs(prefRes.data);
        setMandatoryCategories(prefRes.mandatoryCategories || []);
        applyStudentPreferencesToDocument(prefRes.data);
      }
      if (secRes?.success) setSecurity(secRes.data);
      if (ticketRes?.success) setTickets(ticketRes.data || []);
    } catch {
      setBanner({ type: "error", text: "Unable to load some settings data. Please refresh." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const savePreferences = async (nextPrefs: StudentPreferences, successMsg: string) => {
    setSavingPrefs(true);
    setBanner(null);
    try {
      const res = await fetch("/api/student/settings/preferences", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextPrefs),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setBanner({ type: "error", text: json?.error || "Failed to save preferences." });
        return;
      }
      setPrefs(json.data);
      applyStudentPreferencesToDocument(json.data);
      window.dispatchEvent(new CustomEvent("studentPreferencesUpdated", { detail: json.data }));
      setBanner({ type: "success", text: successMsg });
    } catch {
      setBanner({ type: "error", text: "Network error while saving preferences." });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingSessions(true);
    setBanner(null);
    try {
      const res = await fetch("/api/student/settings/security", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REVOKE_OTHER_SESSIONS" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setBanner({ type: "error", text: json?.error || "Failed to sign out other devices." });
        return;
      }
      setConfirmRevokeOthers(false);
      setBanner({ type: "success", text: json.message });
      const secRes = await fetch("/api/student/settings/security", {
        credentials: "include",
        cache: "no-store",
      }).then((r) => r.json());
      if (secRes?.success) setSecurity(secRes.data);
    } catch {
      setBanner({ type: "error", text: "Failed to sign out other sessions." });
    } finally {
      setRevokingSessions(false);
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketForm.subject.trim() || !ticketForm.description.trim()) {
      setShowRequiredFieldsAlert(true);
      return;
    }
    setShowRequiredFieldsAlert(false);
    setSubmittingTicket(true);
    setBanner(null);
    try {
      const res = await fetch("/api/student/queries", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ticketForm),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setBanner({ type: "error", text: json?.error || "Failed to submit support ticket." });
        return;
      }
      setTicketForm({ category: "TECHNICAL", subject: "", description: "", priority: "NORMAL" });
      setBanner({ type: "success", text: "Support ticket submitted to campus administration." });
      const refreshed = await fetch("/api/student/queries", {
        credentials: "include",
        cache: "no-store",
      }).then((r) => r.json());
      if (refreshed?.success) setTickets(refreshed.data || []);
    } catch {
      setBanner({ type: "error", text: "Failed to submit support ticket." });
    } finally {
      setSubmittingTicket(false);
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "account", label: "Account", icon: User },
    { id: "security", label: "Security", icon: Shield },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "appearance", label: "Language & Appearance", icon: Palette },
    { id: "accessibility", label: "Accessibility", icon: Accessibility },
    { id: "support", label: "Help & Support", icon: HelpCircle },
  ];

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Student Settings">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--portal-primary-text,#1E293B)]">
              Account, Security & Portal Preferences
            </h2>
            <p className="text-xs text-[var(--portal-secondary-text,#64748B)]">
              Manage your security sessions, notification channels, appearance, accessibility, and support tickets.
            </p>
          </div>
          <Link href="/student/profile">
            <Button variant="outline" size="sm">
              <User className="w-3.5 h-3.5" /> Back to My Profile
            </Button>
          </Link>
        </div>

        {banner && (
          <div
            role={banner.type === "error" ? "alert" : "status"}
            className={`rounded-2xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-2 ${
              banner.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-[11px] font-semibold underline px-2 py-0.5"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <Button
                key={tab.id}
                type="button"
                variant={active ? "navy" : "outline"}
                size="sm"
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </Button>
            );
          })}
        </div>

        {loading ? (
          <Card>
            <div className="py-12 text-center text-xs text-[#64748B]">Loading settings...</div>
          </Card>
        ) : activeTab === "account" ? (
          <Card title="Account Settings" subtitle="Read-only institutional identity and verified contact controls">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                  Student Account Identity
                </p>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Student Account ID</span>
                  <span className="font-mono font-semibold text-[#1E293B]">
                    {profile?.studentCode || profile?.admissionNumber || profile?.id || "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Institution</span>
                  <span className="font-semibold text-[#1E293B]">
                    {profile?.institution?.name || "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Account Status</span>
                  <Badge variant={profile?.status === "ACTIVE" ? "success" : "warning"}>
                    {profile?.status || "ACTIVE"}
                  </Badge>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                  Registered Contact & Photo
                </p>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Registered Email</span>
                  <span className="font-semibold text-[#1E293B] truncate max-w-[210px]">
                    {profile?.email || profile?.user?.email || "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Registered Mobile</span>
                  <span className="font-semibold text-[#1E293B]">
                    {profile?.phone || profile?.user?.phone || "—"}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] pt-1">
                  Email, mobile number, and official profile fields require Institution Admin approval (subject to one-time change limits).
                </p>
                <div className="pt-2 flex flex-wrap gap-2">
                  <Link href="/student/profile">
                    <Button variant="primary" size="xs">
                      Manage Photo & Request Correction
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          </Card>
        ) : activeTab === "security" ? (
          <div className="space-y-5">
            <Card title="Password & Authentication" subtitle="Manage your password, session timeout, and 2FA status">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#1E293B] flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#F5A000]" /> Password
                    </span>
                    <Badge variant="success">Active</Badge>
                  </div>
                  <p className="text-[11px] text-[#64748B]">
                    Requires current password, strength checks, and invalidates older sessions upon change.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    size="xs"
                    onClick={() => setIsPasswordModalOpen(true)}
                  >
                    Change Password
                  </Button>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#1E293B] flex items-center gap-1.5">
                      <Lock className="w-4 h-4 text-[#64748B]" /> Two-Factor Auth
                    </span>
                    <Badge variant="warning">Unavailable</Badge>
                  </div>
                  <p className="text-[11px] text-[#64748B]">
                    {security?.twoFactor?.note ||
                      "Two-factor authentication is not currently supported for student accounts."}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#1E293B] flex items-center gap-1.5">
                      <Laptop className="w-4 h-4 text-[#14B8A6]" /> Session Timeout
                    </span>
                    <Badge variant="info">{security?.sessionTimeoutHours ?? 24}h</Badge>
                  </div>
                  <p className="text-[11px] text-[#64748B]">
                    Last login:{" "}
                    <span className="font-semibold text-[#1E293B]">
                      {security?.lastLoginAt
                        ? new Date(security.lastLoginAt).toLocaleString("en-IN")
                        : "Not recorded"}
                    </span>
                  </p>
                </div>
              </div>
            </Card>

            <Card
              title="Active Sessions"
              subtitle="Devices currently signed in to your student account"
              action={
                !confirmRevokeOthers ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="xs"
                    disabled={(security?.activeSessions?.filter((s) => !s.isCurrent).length || 0) === 0}
                    onClick={() => setConfirmRevokeOthers(true)}
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out Other Devices
                  </Button>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={revokingSessions}
                      onClick={() => setConfirmRevokeOthers(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="xs"
                      isLoading={revokingSessions}
                      onClick={() => void handleRevokeOtherSessions()}
                    >
                      Confirm Sign Out
                    </Button>
                  </div>
                )
              }
            >
              {!security?.activeSessions?.length ? (
                <p className="text-xs text-[#64748B]">No active session records found.</p>
              ) : (
                <div className="space-y-2">
                  {security.activeSessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#1E293B] flex items-center gap-2">
                          <span>{s.deviceLabel}</span>
                          {s.isCurrent && <Badge variant="success">Current Session</Badge>}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Last active: {new Date(s.lastActiveAt).toLocaleString("en-IN")}
                          {s.ipAddress ? ` • IP: ${s.ipAddress}` : ""}
                        </p>
                      </div>
                      <span className="text-[11px] text-[#64748B]">
                        Expires: {new Date(s.expiresAt).toLocaleDateString("en-IN")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Recent Login History" subtitle="Recorded authentication activity for your account">
              {!security?.loginHistory?.length ? (
                <p className="text-xs text-[#64748B]">No recent login history entries found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-slate-200 text-[#64748B]">
                      <tr>
                        <th className="py-2 pr-3 font-semibold">Date & Time</th>
                        <th className="py-2 pr-3 font-semibold">Event</th>
                        <th className="py-2 pr-3 font-semibold">Device</th>
                        <th className="py-2 font-semibold">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {security.loginHistory.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 pr-3 text-[#1E293B]">
                            {new Date(log.createdAt).toLocaleString("en-IN")}
                          </td>
                          <td className="py-2 pr-3 font-semibold text-[#123B5A]">{log.action}</td>
                          <td className="py-2 pr-3 text-[#475569]">{log.deviceLabel}</td>
                          <td className="py-2 text-[#64748B]">{log.ipAddress || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        ) : activeTab === "notifications" ? (
          <Card
            title="Notification Preferences"
            subtitle="Choose which non-mandatory academic and campus notifications you receive"
          >
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 cursor-pointer">
                  <div>
                    <p className="font-semibold text-[#1E293B]">In-App Notifications</p>
                    <p className="text-[11px] text-[#64748B]">Bell & portal feed</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.notifications.channels.inApp}
                    onChange={(e) =>
                      setPrefs((prev) => ({
                        ...prev,
                        notifications: {
                          ...prev.notifications,
                          channels: { ...prev.notifications.channels, inApp: e.target.checked },
                        },
                      }))
                    }
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 cursor-pointer">
                  <div>
                    <p className="font-semibold text-[#1E293B]">Email Notifications</p>
                    <p className="text-[11px] text-[#64748B]">To registered email</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.notifications.channels.email}
                    onChange={(e) =>
                      setPrefs((prev) => ({
                        ...prev,
                        notifications: {
                          ...prev.notifications,
                          channels: { ...prev.notifications.channels, email: e.target.checked },
                        },
                      }))
                    }
                  />
                </label>

                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div>
                    <p className="font-semibold text-[#64748B]">Push Notifications</p>
                    <p className="text-[11px] text-[#64748B]">Not supported yet</p>
                  </div>
                  <Badge variant="neutral">Unavailable</Badge>
                </div>
              </div>

              <div className="space-y-2">
                {NOTIFICATION_CATEGORY_OPTIONS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-xs cursor-pointer"
                  >
                    <div>
                      <p className="font-semibold text-[#1E293B]">{item.label}</p>
                      <p className="text-[11px] text-[#64748B]">{item.description}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.notifications.categories[item.key]}
                      onChange={(e) =>
                        setPrefs((prev) => ({
                          ...prev,
                          notifications: {
                            ...prev.notifications,
                            categories: {
                              ...prev.notifications.categories,
                              [item.key]: e.target.checked,
                            },
                          },
                        }))
                      }
                    />
                  </label>
                ))}
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs space-y-1">
                <p className="font-semibold text-amber-900 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> Mandatory Institutional Alerts (Always Enabled)
                </p>
                <p className="text-[11px] text-amber-800">
                  {mandatoryCategories.join(" • ") ||
                    "System & Security Alerts • Password & Account Notifications • Profile Correction Decisions"}
                </p>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={savingPrefs}
                  onClick={() => void savePreferences(prefs, "Notification preferences saved.")}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Save Notification Settings
                </Button>
              </div>
            </div>
          </Card>
        ) : activeTab === "appearance" ? (
          <Card
            title="Language & Appearance"
            subtitle="Customize theme mode and date/time display preferences"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-semibold text-[#1E293B]" htmlFor="pref-language">
                  Language
                </label>
                <select
                  id="pref-language"
                  value={prefs.appearance.language}
                  disabled
                  className="w-full h-9 rounded-xl border border-slate-200 bg-slate-100 px-3 text-xs text-[#475569]"
                >
                  <option value="en">English (Default)</option>
                </select>
                <p className="text-[11px] text-[#64748B]">
                  English is currently the only supported portal language.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-[#1E293B]" htmlFor="pref-theme">
                  Theme Mode
                </label>
                <select
                  id="pref-theme"
                  value={prefs.appearance.theme}
                  onChange={(e) =>
                    setPrefs((prev) => ({
                      ...prev,
                      appearance: {
                        ...prev.appearance,
                        theme: e.target.value as StudentThemeMode,
                      },
                    }))
                  }
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-[#1E293B]"
                >
                  <option value="system">System Default</option>
                  <option value="light">Light Mode</option>
                  <option value="dark">Dark Mode</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-[#1E293B]" htmlFor="pref-date-format">
                  Date Format
                </label>
                <select
                  id="pref-date-format"
                  value={prefs.appearance.dateFormat}
                  onChange={(e) =>
                    setPrefs((prev) => ({
                      ...prev,
                      appearance: {
                        ...prev.appearance,
                        dateFormat: e.target.value as StudentDateFormat,
                      },
                    }))
                  }
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-[#1E293B]"
                >
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-[#1E293B]" htmlFor="pref-time-format">
                  Time Format
                </label>
                <select
                  id="pref-time-format"
                  value={prefs.appearance.timeFormat}
                  onChange={(e) =>
                    setPrefs((prev) => ({
                      ...prev,
                      appearance: {
                        ...prev.appearance,
                        timeFormat: e.target.value as StudentTimeFormat,
                      },
                    }))
                  }
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-[#1E293B]"
                >
                  <option value="12h">12-hour (AM/PM)</option>
                  <option value="24h">24-hour</option>
                </select>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={savingPrefs}
                onClick={() => void savePreferences(prefs, "Appearance preferences saved.")}
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Save Appearance
              </Button>
            </div>
          </Card>
        ) : activeTab === "accessibility" ? (
          <Card
            title="Accessibility Preferences"
            subtitle="Adjust readability, contrast, motion, and assistive navigation support"
          >
            <div className="space-y-4 text-xs">
              <div className="space-y-1.5 max-w-xs">
                <label className="font-semibold text-[#1E293B]" htmlFor="pref-font-size">
                  Text Size
                </label>
                <select
                  id="pref-font-size"
                  value={prefs.accessibility.fontSize}
                  onChange={(e) =>
                    setPrefs((prev) => ({
                      ...prev,
                      accessibility: {
                        ...prev.accessibility,
                        fontSize: e.target.value as StudentFontSize,
                      },
                    }))
                  }
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-[#1E293B]"
                >
                  <option value="small">Compact (14px)</option>
                  <option value="medium">Standard (16px)</option>
                  <option value="large">Large (18px)</option>
                </select>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-[#1E293B]">High Contrast Mode</p>
                  <p className="text-[11px] text-[#64748B]">
                    Increases visual contrast and strengthens keyboard focus outlines.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.accessibility.highContrast}
                  onChange={(e) =>
                    setPrefs((prev) => ({
                      ...prev,
                      accessibility: {
                        ...prev.accessibility,
                        highContrast: e.target.checked,
                      },
                    }))
                  }
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-[#1E293B]">Reduced Motion</p>
                  <p className="text-[11px] text-[#64748B]">
                    Minimizes animations and transitions across the Student Portal.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.accessibility.reducedMotion}
                  onChange={(e) =>
                    setPrefs((prev) => ({
                      ...prev,
                      accessibility: {
                        ...prev.accessibility,
                        reducedMotion: e.target.checked,
                      },
                    }))
                  }
                />
              </label>

              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={savingPrefs}
                  onClick={() => void savePreferences(prefs, "Accessibility preferences saved.")}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Save Accessibility
                </Button>
              </div>
            </div>
          </Card>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card title="Contact College Administration" subtitle="Official institution helpdesk details">
                <div className="space-y-2 text-xs">
                  <p className="font-semibold text-[#1E293B]">
                    {profile?.institution?.name || "Your Institution"}
                  </p>
                  <p className="text-[#475569] flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#0EA5E9]" />
                    <span>{profile?.institution?.email || "Not configured"}</span>
                  </p>
                  <p className="text-[#475569] flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#14B8A6]" />
                    <span>{profile?.institution?.phone || "Not configured"}</span>
                  </p>
                </div>
              </Card>

              <Card title="Frequently Asked Questions" subtitle="Common student account & portal questions">
                <div className="space-y-2.5 text-xs">
                  {FAQ_ITEMS.map((faq) => (
                    <details key={faq.q} className="rounded-xl border border-slate-200 px-3 py-2">
                      <summary className="font-semibold text-[#1E293B] cursor-pointer">
                        {faq.q}
                      </summary>
                      <p className="mt-1.5 text-[11px] text-[#64748B]">{faq.a}</p>
                    </details>
                  ))}
                </div>
              </Card>
            </div>

            <Card title="Raise Support Ticket / Technical Issue" subtitle="Submitted directly to your institution administration">
              <form onSubmit={handleSubmitTicket} className="space-y-3 text-xs">
                {showRequiredFieldsAlert && (
                  <div className="rounded-2xl border border-[#FDE68A] border-l-4 border-l-[#F5A000] bg-[#FFFBEB] text-[#92400E] px-4 py-3 text-xs font-medium">
                    Please fill out all required fields before submitting.
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#1E293B] block mb-1">Category</label>
                    <select
                      value={ticketForm.category}
                      onChange={(e) => setTicketForm((p) => ({ ...p, category: e.target.value }))}
                      className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs"
                    >
                      <option value="TECHNICAL">Technical Issue</option>
                      <option value="ACADEMIC">Academic Support</option>
                      <option value="FEE">Fee / Receipt Help</option>
                      <option value="GENERAL">General Support</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-[#1E293B] block mb-1">Priority</label>
                    <select
                      value={ticketForm.priority}
                      onChange={(e) => setTicketForm((p) => ({ ...p, priority: e.target.value }))}
                      className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs"
                    >
                      <option value="LOW">Low</option>
                      <option value="NORMAL">Normal</option>
                      <option value="HIGH">High</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-[#1E293B] block mb-1">Subject</label>
                  <input
                    type="text"
                    value={ticketForm.subject}
                    onChange={(e) => { setTicketForm((p) => ({ ...p, subject: e.target.value })); setShowRequiredFieldsAlert(false); }}
                    placeholder="Brief summary of the issue"
                    className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#1E293B] block mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={ticketForm.description}
                    onChange={(e) => { setTicketForm((p) => ({ ...p, description: e.target.value })); setShowRequiredFieldsAlert(false); }}
                    placeholder="Describe what happened and any steps to reproduce..."
                    className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" variant="primary" size="sm" isLoading={submittingTicket}>
                    <Ticket className="w-3.5 h-3.5" /> Submit Support Ticket
                  </Button>
                </div>
              </form>
            </Card>

            <Card title="My Support Tickets" subtitle="Only your own submitted tickets and admin responses">
              {tickets.length === 0 ? (
                <p className="text-xs text-[#64748B]">No support tickets submitted yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {tickets.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-xl border border-slate-200 p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#1E293B]">{t.subject}</span>
                        <Badge
                          variant={
                            t.status === "RESOLVED"
                              ? "success"
                              : t.status === "REJECTED"
                                ? "error"
                                : "warning"
                          }
                        >
                          {t.status}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-[#64748B]">
                        {t.category} • {new Date(t.createdAt).toLocaleString("en-IN")}
                      </p>
                      <p className="text-[#334155]">{t.description}</p>
                      {t.adminRemarks && (
                        <p className="text-[11px] text-[#123B5A] bg-slate-50 rounded-lg p-2">
                          <span className="font-semibold">Response:</span> {t.adminRemarks}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}
      </div>

      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
    </PortalLayout>
  );
}
