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
    selectedYearId || (academicYears.find((y) => y.isActive) || academicYears[0])?.id || "";
  const [holidays, setHolidays] = useState<HolidayItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        { cache: "no-store" }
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
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/admin/academics/holidays?academicYearId=${encodeURIComponent(effectiveYearId)}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (active && res.ok && json.success) {
          setHolidays(Array.isArray(json.data) ? json.data : []);
          setError(null);
        } else if (active && !res.ok) {
          setError(json.error || "Failed to load academic holidays.");
        }
      } catch (err: unknown) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load academic holidays.");
      }
    })();
    return () => {
      active = false;
    };
  }, [effectiveYearId]);

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveYearId || !title.trim() || !date) {
      setError("Academic year, holiday title, and start date are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/academics/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          academicYearId: effectiveYearId,
          title: title.trim(),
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
      await loadHolidays(effectiveYearId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add holiday.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/academics/holidays?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to remove holiday.");
      }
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
          value={effectiveYearId}
          onChange={(e) => setSelectedYearId(e.target.value)}
          className="text-xs font-medium bg-white border border-slate-300 rounded-md px-3 py-1.5"
        >
          {academicYears.map((ay) => (
            <option key={ay.id} value={ay.id}>
              {ay.name} {ay.isActive ? "(Active)" : ""}
            </option>
          ))}
        </select>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}

        <form onSubmit={handleAddHoliday} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <Input
            label="Holiday Title"
            placeholder="e.g. Republic Day / Winter Break"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Input
            label="Start Date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
          <Input
            label="End Date (Optional)"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
            <select
              value={holidayType}
              onChange={(e) => setHolidayType(e.target.value)}
              className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="PUBLIC_HOLIDAY">Public Holiday</option>
              <option value="VACATION">Vacation</option>
              <option value="SCHOOL_EVENT">School Event</option>
              <option value="EXAM_PREP">Exam Prep Break</option>
              <option value="WEEKEND_OVERRIDE">Weekend Override</option>
            </select>
          </div>
          <Button
            type="submit"
            variant="primary"
            disabled={submitting}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            {submitting ? "Adding..." : "Add Holiday"}
          </Button>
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
