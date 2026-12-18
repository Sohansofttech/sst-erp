"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { CalendarDays, Plus, Trash2 } from "lucide-react";

interface HolidayItem {
  id: string;
  academicYearId: string;
  title: string;
  date: string;
  endDate?: string | null;
  holidayType: string;
  description?: string | null;
}

interface AcademicYearOption {
  id: string;
  name: string;
  isActive: boolean;
}

export function AcademicHolidaysPanel({ academicYears }: { academicYears: AcademicYearOption[] }) {
  const [selectedYearId, setSelectedYearId] = useState<string>("");
  const effectiveYearId =
    (selectedYearId && academicYears.some((y) => y.id === selectedYearId)
      ? selectedYearId
      : (academicYears.find((y) => y.isActive) || academicYears[0])?.id) || "";
  const [holidays, setHolidays] = useState<HolidayItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [holidayType, setHolidayType] = useState("PUBLIC_HOLIDAY");

  const loadHolidays = useCallback(async (yearId: string) => {
    if (!yearId) return;
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(
        `/api/admin/academics/holidays?academicYearId=${encodeURIComponent(yearId)}`,
        { credentials: "include", cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load holidays.");
      }
      setHolidays(Array.isArray(json.data) ? json.data : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load academic holidays.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!effectiveYearId) return;
    void loadHolidays(effectiveYearId);
  }, [effectiveYearId, loadHolidays]);

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!effectiveYearId || !trimmedTitle || !date) {
      setError("Academic year, holiday title, and start date are required.");
      return;
    }
    if (endDate && endDate < date) {
      setError("Holiday end date must be on or after start date.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch("/api/admin/academics/holidays", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          academicYearId: effectiveYearId,
          title: trimmedTitle,
          date,
          endDate: endDate || undefined,
          holidayType,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to add holiday.");
      }
      setTitle("");
      setDate("");
      setEndDate("");
      setSuccessMessage(json.message || `Holiday "${trimmedTitle}" added to academic calendar.`);
      await loadHolidays(effectiveYearId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add holiday.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch(`/api/admin/academics/holidays?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to remove holiday.");
      }
      setSuccessMessage(json.message || "Holiday removed from calendar.");
      await loadHolidays(effectiveYearId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to remove holiday.");
    }
  };

  if (academicYears.length === 0) return null;

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#F5A000]" />
            School Holidays &amp; Calendar Exceptions
          </CardTitle>
          <p className="text-xs text-slate-500 mt-0.5">
            Persisted holidays and vacations scoped per academic year.
          </p>
        </div>
        <select
          aria-label="Filter holidays by academic year"
          value={effectiveYearId}
          onChange={(e) => {
            setSelectedYearId(e.target.value);
            setSuccessMessage(null);
          }}
          className="h-9 text-xs font-medium bg-white border border-slate-300 rounded-md px-3 py-1.5"
        >
          {academicYears.map((ay) => (
            <option key={ay.id} value={ay.id}>
              {ay.name} {ay.isActive ? "(Active)" : ""}
            </option>
          ))}
        </select>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="error" title="Holiday Update Failed">{error}</Alert>}
        {successMessage && (
          <Alert variant="success" title="Holiday Calendar Updated">
            <div className="flex items-center justify-between gap-3">
              <span>{successMessage}</span>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="text-xs font-semibold underline-offset-2 hover:underline"
              >
                Dismiss
              </button>
            </div>
          </Alert>
        )}

        <form onSubmit={handleAddHoliday} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <Input
              label="Holiday Title"
              placeholder="e.g. Republic Day / Winter Break"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="md:col-span-2">
            <Input
              label="Start Date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          <div className="md:col-span-2">
            <Input
              label="End Date (Optional)"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
          <div className="md:col-span-3 space-y-1.5">
            <label
              htmlFor="holiday-type-select"
              className="block text-[13px] font-medium text-foreground"
            >
              Type
            </label>
            <select
              id="holiday-type-select"
              value={holidayType}
              onChange={(e) => setHolidayType(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-[6px] shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]"
            >
              <option value="PUBLIC_HOLIDAY">Public Holiday</option>
              <option value="VACATION">Vacation</option>
              <option value="SCHOOL_EVENT">School Event</option>
              <option value="EXAM_PREP">Exam Prep Break</option>
              <option value="WEEKEND_OVERRIDE">Weekend Override</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="h-10 w-full rounded-[6px]"
              leftIcon={<Plus className="w-4 h-4" />}
            >
              {submitting ? "Adding..." : "Add Holiday"}
            </Button>
          </div>
        </form>

        {loading ? (
          <p className="text-xs text-slate-500 py-4">Loading holidays...</p>
        ) : holidays.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">
            No holidays configured for this academic year yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {holidays.map((h) => (
              <div key={h.id} className="flex items-center justify-between px-3 py-2.5 text-xs">
                <div className="flex items-center gap-3">
                  <Badge variant="navy" size="sm">
                    {h.holidayType.replace(/_/g, " ")}
                  </Badge>
                  <span className="font-semibold text-slate-800">{h.title}</span>
                  <span className="font-mono text-slate-500">
                    {String(h.date).slice(0, 10)}
                    {h.endDate ? ` -> ${String(h.endDate).slice(0, 10)}` : ""}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteHoliday(h.id)}
                  className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                  aria-label={`Delete ${h.title}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
