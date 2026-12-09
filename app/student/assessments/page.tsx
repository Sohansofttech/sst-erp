"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Table } from "@/components/shared/Table";
import { Award, FileText, CheckCircle2, ShieldCheck } from "lucide-react";

export default function InternalAssessmentsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const fetchAssessments = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/student/internal-assessments", { credentials: "include" });
      const json = await res.json();
      if (json.success) setData(json.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAssessments();
    const handleChildChanged = () => {
      fetchAssessments();
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Internal Assessments">
        <div className="py-20 text-center text-sm text-[#64748B]">Loading assessment marks...</div>
      </PortalLayout>
    );
  }

  const { assessments, subjectWise, scheduledAssessments } = data || {};

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Internal Assessments & Marks">
      {/* Official Continuous Evaluation Notice */}
      <div className="p-4 rounded-xl border border-[#E2E8F0] bg-white shadow-xs flex items-start gap-3.5">
        <div className="w-9 h-9 rounded-lg bg-[#123B5A]/10 flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5 text-[#123B5A]" />
        </div>
        <div className="text-xs">
          <p className="font-semibold text-[#123B5A]">Continuous Assessment & Internal Evaluation</p>
          <p className="mt-0.5 text-[#64748B] leading-relaxed">
            All internal assessment scores, assignment grades, and periodic tests are officially recorded and certified by respective course faculty members.
          </p>
        </div>
      </div>

      <div className="space-y-6">
        {Array.isArray(scheduledAssessments) && scheduledAssessments.length > 0 && (
          <Card
            title="Upcoming & Scheduled Internal Assessments"
            subtitle="Date, mode (Offline / Online), venue, and syllabus announcements"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {scheduledAssessments.map((sa: any) => (
                <div
                  key={sa.id}
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-[#FFFBEB]/50 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#1E293B]">{sa.assessmentName}</span>
                    <Badge variant={sa.mode === "ONLINE" ? "info" : "warning"} size="sm">
                      {sa.mode || "OFFLINE"}
                    </Badge>
                  </div>
                  <p className="text-[#475569] font-medium">
                    {sa.subjectCode} — {sa.subjectName} · Max {sa.maxMarks} marks
                  </p>
                  <p className="text-[#64748B]">
                    Date: {new Date(sa.conductedDate).toLocaleDateString()}
                    {sa.scheduledTime ? ` · Time: ${sa.scheduledTime}` : ""}
                    {sa.venue ? ` · Venue: ${sa.venue}` : ""}
                  </p>
                  {sa.syllabus && (
                    <p className="text-[#475569] bg-white rounded-md border border-[#E2E8F0] px-2.5 py-1.5 mt-1">
                      <span className="font-semibold text-[#123B5A]">Syllabus: </span>
                      {sa.syllabus}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Subject-Wise Assessment Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {subjectWise?.map((sub: any, idx: number) => (
            <Card
              key={idx}
              title={
                <div className="flex items-center justify-between w-full">
                  <span className="text-sm font-bold text-[#1E293B]">{sub.subjectName}</span>
                  <Badge variant="brand" size="sm">{sub.subjectCode}</Badge>
                </div>
              }
            >
              <div className="space-y-3">
                {sub.assessments.map((a: any) => (
                  <div key={a.id} className="p-3 bg-[#EEF1F5]/50 rounded-lg border border-[#E2E8F0] flex justify-between items-center text-xs">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-[#1E293B]">{a.assessmentName}</p>
                        {a.mode && (
                          <Badge variant={a.mode === "ONLINE" ? "info" : "neutral"} size="sm">
                            {a.mode}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Conducted: {new Date(a.conductedDate).toLocaleDateString()}
                        {a.venue ? ` · ${a.venue}` : ""}
                      </p>
                      {a.remarks && <p className="text-[11px] text-emerald-700 italic mt-0.5">"{a.remarks}"</p>}
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-bold text-[#123B5A]">
                        {a.marksObtained} / {a.maxMarks}
                      </span>
                      <span className="text-[10px] text-[#64748B] block">
                        Weight: {a.weightage}%
                      </span>
                    </div>
                  </div>
                ))}

                <div className="pt-2 flex justify-between items-center border-t border-[#E2E8F0] text-xs">
                  <span className="font-semibold text-[#64748B]">Cumulative IA Score:</span>
                  <span className="font-bold text-sm text-[#F5A000]">{sub.percentage}%</span>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* Detailed Assessment History Table */}
        <Card title="Assessment History Ledger">
          <Table
            columns={[
              {
                header: "Date",
                cell: (item: any) => new Date(item.conductedDate).toLocaleDateString(),
              },
              {
                header: "Subject",
                cell: (item: any) => `${item.subject.code} — ${item.subject.name}`,
              },
              {
                header: "Assessment Name",
                accessorKey: "assessmentName",
              },
              {
                header: "Score Obtained",
                cell: (item: any) => (
                  <span className="font-bold text-[#1E293B]">
                    {item.marksObtained} / {item.maxMarks}
                  </span>
                ),
              },
              {
                header: "Weightage",
                cell: (item: any) => `${item.weightage}%`,
              },
              {
                header: "Evaluator Remarks",
                accessorKey: "remarks",
              },
              {
                header: "Date of Submission",
                cell: (item: any) =>
                  item.createdAt
                    ? new Date(item.createdAt).toLocaleDateString()
                    : "—",
              },
            ]}
            data={assessments || []}
          />
        </Card>
      </div>
    </PortalLayout>
  );
}
