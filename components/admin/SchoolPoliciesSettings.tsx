"use client";

import React, { useEffect, useState } from "react";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Check, RefreshCw, Sliders } from "lucide-react";
import { ALL_DIVISIONS_ID, useDivision } from "@/lib/division-store";

const ALL_WEEKDAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;

interface SchoolPolicyForm {
  attendanceMode: "DAILY" | "PERIOD_WISE" | "HYBRID";
  workingDays: string[];
  lateArrivalGraceMinutes: number;
  halfDayCutoffTime: string;
  autoNotifyLowAttendance: boolean;
  gradingPattern: "CBSE_A1_E" | "PERCENTAGE_GRADE" | "GPA_10" | "MARKS_ONLY";
  showRankOnReportCard: boolean;
  minPassPercentage: number;
  iaWeightage: number;
  examWeightage: number;
  feeGraceDays: number;
  lateFeePerDay: number;
  allowPartialFeePayment: boolean;
  promotionMinAttendance: number;
  promotionMinPassPct: number;
  autoPromoteWithGrace: boolean;
  notifyOnAbsence: boolean;
  notifyOnFeeDue: boolean;
  notifyOnResultPublish: boolean;
  enableEmailNotifications: boolean;
  enableSmsNotifications: boolean;
  enableWhatsappNotifications: boolean;
}

const DEFAULT_POLICY: SchoolPolicyForm = {
  attendanceMode: "DAILY",
  workingDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"],
  lateArrivalGraceMinutes: 10,
  halfDayCutoffTime: "11:30",
  autoNotifyLowAttendance: true,
  gradingPattern: "PERCENTAGE_GRADE",
  showRankOnReportCard: false,
  minPassPercentage: 33,
  iaWeightage: 20,
  examWeightage: 80,
  feeGraceDays: 7,
  lateFeePerDay: 0,
  allowPartialFeePayment: true,
  promotionMinAttendance: 75,
  promotionMinPassPct: 33,
  autoPromoteWithGrace: false,
  notifyOnAbsence: true,
  notifyOnFeeDue: true,
  notifyOnResultPublish: true,
  enableEmailNotifications: true,
  enableSmsNotifications: false,
  enableWhatsappNotifications: false,
};

export function SchoolPoliciesSettings() {
  const { activeDivisionId } = useDivision();
  const effectiveDivisionId =
    activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID ? activeDivisionId : undefined;
  const [policy, setPolicy] = useState<SchoolPolicyForm>(DEFAULT_POLICY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const query = effectiveDivisionId ? `?divisionId=${encodeURIComponent(effectiveDivisionId)}` : "";
        const res = await fetch(`/api/admin/settings/policies${query}`, { cache: "no-store" });
        const json = await res.json();
        if (active && res.ok && json.success && json.data) {
          setPolicy({ ...DEFAULT_POLICY, ...json.data });
        }
      } catch (err: any) {
        if (active) setError(err?.message || "Failed to load school policies.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [effectiveDivisionId]);

  const toggleDay = (day: string) => {
    setPolicy((prev) => {
      const exists = prev.workingDays.includes(day);
      const next = exists
        ? prev.workingDays.filter((d) => d !== day)
        : [...prev.workingDays, day];
      return { ...prev, workingDays: next };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    if (policy.workingDays.length === 0) {
      setError("Select at least one school working day.");
      return;
    }
    if (Number(policy.iaWeightage) + Number(policy.examWeightage) !== 100) {
      setError("Internal / Periodic Weightage + Final Exam Weightage must equal 100%.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings/policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...policy,
          ...(effectiveDivisionId ? { divisionId: effectiveDivisionId } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save school policies.");
      }
      if (json.data) {
        setPolicy({ ...DEFAULT_POLICY, ...json.data });
      }
      setSavedMsg("School policies saved to database.");
    } catch (err: any) {
      setError(err?.message || "Failed to save school policies.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-slate-500">
          Loading school operational policies...
        </CardContent>
      </Card>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {savedMsg && (
        <Alert variant="success">
          <Check className="w-4 h-4 mr-2" />
          {savedMsg}
        </Alert>
      )}
      {error && <Alert variant="error">{error}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sliders className="w-4 h-4 text-[#F5A000]" />
            Attendance, Late Arrival &amp; Working Days
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Attendance Mode
              </label>
              <select
                value={policy.attendanceMode}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    attendanceMode: e.target.value as SchoolPolicyForm["attendanceMode"],
                  })
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="DAILY">Daily Attendance (Morning Roll)</option>
                <option value="PERIOD_WISE">Period-Wise Attendance</option>
                <option value="HYBRID">Hybrid (Daily + Period)</option>
              </select>
            </div>
            <Input
              label="Late Arrival Grace (Minutes)"
              type="number"
              min={0}
              max={180}
              value={policy.lateArrivalGraceMinutes}
              onChange={(e) =>
                setPolicy({ ...policy, lateArrivalGraceMinutes: Number(e.target.value) })
              }
            />
            <Input
              label="Half-Day Cutoff Time"
              type="time"
              value={policy.halfDayCutoffTime}
              onChange={(e) => setPolicy({ ...policy, halfDayCutoffTime: e.target.value })}
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">
              School Working Days
            </span>
            <div className="flex flex-wrap gap-2">
              {ALL_WEEKDAYS.map((day) => {
                const active = policy.workingDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? "bg-[#123B5A] text-white border-[#123B5A]"
                        : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {day.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={policy.autoNotifyLowAttendance}
              onChange={(e) =>
                setPolicy({ ...policy, autoNotifyLowAttendance: e.target.checked })
              }
            />
            <span>Trigger low-attendance alerts when students fall below threshold</span>
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Grading, Report Card, Fee &amp; Promotion Rules</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Grading Pattern
              </label>
              <select
                value={policy.gradingPattern}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    gradingPattern: e.target.value as SchoolPolicyForm["gradingPattern"],
                  })
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="CBSE_A1_E">CBSE A1–E Scale</option>
                <option value="PERCENTAGE_GRADE">Percentage + Letter Grade</option>
                <option value="GPA_10">10-Point GPA Scale</option>
                <option value="MARKS_ONLY">Marks Only</option>
              </select>
            </div>
            <Input
              label="Minimum Pass Percentage (%)"
              type="number"
              min={0}
              max={100}
              value={policy.minPassPercentage}
              onChange={(e) =>
                setPolicy({ ...policy, minPassPercentage: Number(e.target.value) })
              }
            />
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.showRankOnReportCard}
                  onChange={(e) =>
                    setPolicy({ ...policy, showRankOnReportCard: e.target.checked })
                  }
                />
                <span>Show class rank on report cards</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Input
              label="Periodic / IA Weightage (%)"
              type="number"
              min={0}
              max={100}
              value={policy.iaWeightage}
              onChange={(e) => setPolicy({ ...policy, iaWeightage: Number(e.target.value) })}
            />
            <Input
              label="Term / Final Exam Weightage (%)"
              type="number"
              min={0}
              max={100}
              value={policy.examWeightage}
              onChange={(e) => setPolicy({ ...policy, examWeightage: Number(e.target.value) })}
            />
            <Input
              label="Fee Due Grace Days"
              type="number"
              min={0}
              max={365}
              value={policy.feeGraceDays}
              onChange={(e) => setPolicy({ ...policy, feeGraceDays: Number(e.target.value) })}
            />
            <Input
              label="Late Fee Per Day (₹)"
              type="number"
              min={0}
              step="0.01"
              value={policy.lateFeePerDay}
              onChange={(e) => setPolicy({ ...policy, lateFeePerDay: Number(e.target.value) })}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Input
              label="Promotion Min Attendance (%)"
              type="number"
              min={0}
              max={100}
              value={policy.promotionMinAttendance}
              onChange={(e) =>
                setPolicy({ ...policy, promotionMinAttendance: Number(e.target.value) })
              }
            />
            <Input
              label="Promotion Min Pass (%)"
              type="number"
              min={0}
              max={100}
              value={policy.promotionMinPassPct}
              onChange={(e) =>
                setPolicy({ ...policy, promotionMinPassPct: Number(e.target.value) })
              }
            />
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.allowPartialFeePayment}
                  onChange={(e) =>
                    setPolicy({ ...policy, allowPartialFeePayment: e.target.checked })
                  }
                />
                <span>Allow partial fee payments</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.autoPromoteWithGrace}
                  onChange={(e) =>
                    setPolicy({ ...policy, autoPromoteWithGrace: e.target.checked })
                  }
                />
                <span>Allow conditional promotion with grace</span>
              </label>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Notification Preferences</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs text-slate-700">
          {[
            { key: "notifyOnAbsence", label: "Notify parents on student absence" },
            { key: "notifyOnFeeDue", label: "Notify parents on upcoming/overdue fees" },
            { key: "notifyOnResultPublish", label: "Notify parents/students when results publish" },
            { key: "enableEmailNotifications", label: "Enable Email channel" },
            { key: "enableSmsNotifications", label: "Enable SMS channel (when configured)" },
            { key: "enableWhatsappNotifications", label: "Enable WhatsApp channel (when configured)" },
          ].map((item) => (
            <label key={item.key} className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean((policy as any)[item.key])}
                onChange={(e) => setPolicy({ ...policy, [item.key]: e.target.checked })}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </CardContent>
        <CardFooter className="pt-4 border-t border-[#E2E8F0]">
          <Button
            type="submit"
            variant="primary"
            disabled={saving}
            leftIcon={saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
          >
            {saving ? "Saving Policies..." : "Save School Policies"}
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
