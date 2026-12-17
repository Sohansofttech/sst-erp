"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { ClipboardList, ExternalLink, Calendar, CheckCircle2, Clock } from "lucide-react";

export default function ParentHomeworkPage() {
  const [selectedChildId, setSelectedChildId] = useState("");
  const [assignments, setAssignments] = useState<any[]>([]);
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

  const fetchHomework = async (childId: string) => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/student/lms?studentId=${encodeURIComponent(childId)}`);
      const json = await res.json();
      if (json.success && json.data) {
        setAssignments(json.data.assignments || []);
      } else {
        setError(json.error || "Unable to load child homework and assignments.");
      }
    } catch {
      setError("Network error while loading child homework.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedChildId) {
      void fetchHomework(selectedChildId);
    } else {
      setLoading(false);
    }
  }, [selectedChildId]);

  const pendingCount = assignments.filter((a) => {
    const st = String(a.submission?.status || "").toUpperCase();
    return !st || st === "PENDING";
  }).length;

  return (
    <PortalLayout
      portalType="PARENT"
      pageTitle="Child Homework & Assignments"
      selectedChildId={selectedChildId}
      onSelectChild={(id) => setSelectedChildId(id)}
    >
      {!selectedChildId ? (
        <Card className="p-8 text-center bg-white border border-[#CBD5E1]">
          <ClipboardList className="w-10 h-10 text-[#F5A000] mx-auto mb-3" />
          <h2 className="text-base font-bold text-[#1E293B]">No Linked Child Selected</h2>
          <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
            Select a verified child from the header switcher to view published homework, due dates, submission status, and teacher feedback.
          </p>
        </Card>
      ) : loading ? (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold text-[#64748B]">Loading published assignments...</p>
        </div>
      ) : error ? (
        <Card className="p-6 text-center border-red-200 bg-red-50">
          <p className="text-sm font-bold text-red-800">{error}</p>
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-4 rounded-xl border border-[#E2E8F0]">
            <div className="text-xs text-[#475569]">
              Total Published Homework: <strong className="text-[#123B5A]">{assignments.length}</strong> • Pending Submission:{" "}
              <strong className="text-[#D97706]">{pendingCount}</strong>
            </div>
          </div>

          <Card title="Published Homework & Submission Progress">
            {assignments.length === 0 ? (
              <p className="text-xs text-[#64748B] py-8 text-center">
                No published homework or assignments found for this child yet.
              </p>
            ) : (
              <div className="space-y-3">
                {assignments.map((a) => {
                  const subStatus = String(a.submission?.status || "").toUpperCase();
                  const isSubmitted = Boolean(a.submission && subStatus && subStatus !== "PENDING");
                  return (
                    <div
                      key={a.id}
                      className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold px-2 py-0.5 rounded bg-[#FEF3C7] text-[#D97706]">
                              {a.subjectCode}
                            </span>
                            <h4 className="text-sm font-bold text-[#1E293B]">{a.title}</h4>
                          </div>
                          <p className="text-xs text-[#64748B] mt-1 flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5" />
                            <span>{a.subjectName}</span>
                            <span>• Due {new Date(a.dueDate).toLocaleDateString()}</span>
                            <span>• Max Marks: {a.totalPoints}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {a.attachmentUrl && (
                            <a href={a.attachmentUrl} target="_blank" rel="noreferrer">
                              <Button variant="outline" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                                Attachment
                              </Button>
                            </a>
                          )}
                          <Badge variant={isSubmitted ? "success" : "warning"}>
                            {isSubmitted ? a.submission.status : "Pending Submission"}
                          </Badge>
                        </div>
                      </div>

                      <p className="text-xs text-[#1E293B] leading-relaxed">{a.description}</p>

                      {isSubmitted ? (
                        <div className="p-3 bg-white rounded-lg border border-[#E2E8F0] text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-[#64748B] flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Submitted:
                            </span>
                            <span className="font-semibold">
                              {new Date(a.submission.submittedAt).toLocaleString()}
                            </span>
                          </div>
                          {a.submission.score !== null && a.submission.score !== undefined && (
                            <div className="flex justify-between font-bold text-emerald-700">
                              <span>Score:</span>
                              <span>
                                {a.submission.score} / {a.totalPoints}
                              </span>
                            </div>
                          )}
                          {a.submission.feedback && (
                            <p className="text-[#475569] italic border-t border-slate-100 pt-1 mt-1">
                              Teacher Feedback: &ldquo;{a.submission.feedback}&rdquo;
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-[11px] text-[#D97706] font-semibold">
                          <Clock className="w-3.5 h-3.5" />
                          Awaiting child submission via Student Portal
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}
    </PortalLayout>
  );
}
