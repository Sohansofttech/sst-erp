"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { CalendarDays, Clock, MapPin } from "lucide-react";

export default function ParentExaminationsPage() {
  const [selectedChildId, setSelectedChildId] = useState("");
  const [schedules, setSchedules] = useState<any[]>([]);
  const [admitCard, setAdmitCard] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("erp_active_child_id");
      if (stored) setSelectedChildId(stored);
    }
    const handleChildChanged = (e: any) => {
      if (e.detail?.childId) setSelectedChildId(e.detail.childId);
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => window.removeEventListener("activeChildChanged", handleChildChanged);
  }, []);

  const fetchExamSchedule = async (childId: string) => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/student/examinations?studentId=${encodeURIComponent(childId)}`);
      const json = await res.json();
      if (json.success && json.data) {
        setSchedules(json.data.schedules || json.data.examSchedules || []);
        setAdmitCard(json.data.admitCard || null);
      } else {
        setError(json.error || "Unable to load exam schedule.");
      }
    } catch {
      setError("Network error while loading exam schedule.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedChildId) {
      void fetchExamSchedule(selectedChildId);
    } else {
      setLoading(false);
    }
  }, [selectedChildId]);

  return (
    <PortalLayout
      portalType="PARENT"
      pageTitle="Child Exam Schedule & Timetables"
      selectedChildId={selectedChildId}
      onSelectChild={(id) => setSelectedChildId(id)}
    >
      {!selectedChildId ? (
        <Card className="p-8 text-center bg-white border border-[#CBD5E1]">
          <CalendarDays className="w-10 h-10 text-[#F5A000] mx-auto mb-3" />
          <h2 className="text-base font-bold text-[#1E293B]">No Linked Child Selected</h2>
          <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
            Select a linked child from the top header switcher to view published examination dates, timings, and seating details.
          </p>
        </Card>
      ) : loading ? (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold text-[#64748B]">Loading published exam schedules...</p>
        </div>
      ) : error ? (
        <Card className="p-6 text-center border-red-200 bg-red-50">
          <p className="text-sm font-bold text-red-800">{error}</p>
        </Card>
      ) : (
        <div className="space-y-6">
          {admitCard && (
            <Card title="Active Hall Ticket Status">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold text-[#123B5A]">{admitCard.examTitle || admitCard.examSchedule?.title || "Scheduled Examination"}</p>
                  <p className="text-[#64748B] mt-0.5">
                    Hall Ticket No: <span className="font-mono font-bold text-[#1E293B]">{admitCard.hallTicketNo || admitCard.hallTicketNumber || "Issued"}</span>
                  </p>
                </div>
                <Badge variant={admitCard.isEligible === false || admitCard.eligibilityStatus === "DEFAULTER" ? "warning" : "success"}>
                  {admitCard.eligibilityStatus || (admitCard.isEligible === false ? "PROVISIONAL" : "ELIGIBLE")}
                </Badge>
              </div>
            </Card>
          )}

          {schedules.length === 0 ? (
            <Card className="p-8 text-center">
              <p className="text-xs text-[#64748B]">
                No published examination timetables are available for this child yet.
              </p>
            </Card>
          ) : (
            schedules.map((sch) => (
              <Card key={sch.id} title={`${sch.title} (${sch.examType || "EXAM"})`}>
                <p className="text-xs text-[#64748B] mb-3">
                  Window: {new Date(sch.startDate).toLocaleDateString()} – {new Date(sch.endDate).toLocaleDateString()}
                </p>
                {!Array.isArray(sch.slots) || sch.slots.length === 0 ? (
                  <p className="text-xs text-[#64748B]">Subject slots have not been published yet.</p>
                ) : (
                  <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                        <tr>
                          <th className="py-2.5 px-4">Date</th>
                          <th className="py-2.5 px-4">Subject</th>
                          <th className="py-2.5 px-4">Timing</th>
                          <th className="py-2.5 px-4">Room / Hall</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {sch.slots.map((slot: any) => (
                          <tr key={slot.id} className="hover:bg-[#F8FAFC]">
                            <td className="py-2.5 px-4 font-semibold text-[#1E293B]">
                              {new Date(slot.examDate).toLocaleDateString()}
                            </td>
                            <td className="py-2.5 px-4 font-bold text-[#123B5A]">
                              {slot.subjectName || slot.subjectCode || "Subject"}
                            </td>
                            <td className="py-2.5 px-4 text-[#475569]">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-[#F5A000]" />
                                {slot.startTime} – {slot.endTime}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-[#475569]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-[#14B8A6]" />
                                {slot.roomNumber || "TBA"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            ))
          )}
        </div>
      )}
    </PortalLayout>
  );
}
