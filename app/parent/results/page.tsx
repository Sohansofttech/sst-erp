"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { StatCard } from "@/components/shared/StatCard";
import { Badge } from "@/components/shared/Badge";
import { Table } from "@/components/shared/Table";
import { ReportCardPreviewModal } from "@/components/shared/ReportCardPreviewModal";
import type { StudentReportCard } from "@/types/teacher";
import { Award, CheckCircle2, Download, Eye, FileText, ShieldCheck } from "lucide-react";

export default function ParentResultsPage() {
  const [selectedChildId, setSelectedChildId] = useState("");
  const [examData, setExamData] = useState<any>(null);
  const [iaData, setIaData] = useState<any>(null);
  const [selectedReportCard, setSelectedReportCard] = useState<StudentReportCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("erp_active_child_id");
      if (stored) setSelectedChildId(stored);
    }
    const handleChildChanged = (e: any) => {
      if (e.detail?.childId) {
        setSelectedChildId(e.detail.childId);
      }
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => window.removeEventListener("activeChildChanged", handleChildChanged);
  }, []);

  const fetchResults = async (childId: string) => {
    try {
      setLoading(true);
      setError(null);
      const [exRes, iaRes] = await Promise.all([
        fetch(`/api/student/examinations?studentId=${encodeURIComponent(childId)}`).then((r) => r.json()),
        fetch(`/api/student/internal-assessments?studentId=${encodeURIComponent(childId)}`).then((r) => r.json()),
      ]);

      if (exRes.success) setExamData(exRes.data);
      if (iaRes.success) setIaData(iaRes.data);
      if (!exRes.success && !iaRes.success) {
        setError(exRes.error || iaRes.error || "Failed to load academic records.");
      }
    } catch (e: any) {
      console.error(e);
      setError("Network error loading examination results.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedChildId) {
      fetchResults(selectedChildId);
    } else {
      setLoading(false);
    }
  }, [selectedChildId]);

  const { results, reportCards, cgpa, institutionName } = examData || {};
  const { subjectWise } = iaData || {};

  return (
    <PortalLayout
      portalType="PARENT"
      pageTitle="Academic Results & Examination Grades"
      selectedChildId={selectedChildId}
      onSelectChild={(id) => setSelectedChildId(id)}
    >
      {!selectedChildId ? (
        <Card className="p-8 text-center bg-white border border-[#CBD5E1] shadow-xs">
          <Award className="w-10 h-10 text-[#F5A000] mx-auto mb-3" />
          <h2 className="text-base font-bold text-[#1E293B]">No Linked Child Selected</h2>
          <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
            Please choose a linked child from the selector above to review their grade sheet, CGPA, and internal marks.
          </p>
        </Card>
      ) : loading ? (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold text-[#64748B]">Loading academic results...</p>
        </div>
      ) : error ? (
        <Card className="p-6 text-center border-red-200 bg-red-50">
          <p className="text-sm font-bold text-red-800">{error}</p>
          <button
            onClick={() => fetchResults(selectedChildId)}
            className="mt-3 px-3 py-1.5 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 cursor-pointer"
          >
            Retry
          </button>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
            <div className="bg-white border border-[#E2E8F0] p-6 rounded-2xl shadow-sm flex flex-col justify-center">
              <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">
                Cumulative Grade Point (CGPA)
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-[#0F2942]">{cgpa || "N/A"}</span>
                <span className="text-xs text-[#64748B]">/ 10.00</span>
              </div>
              <Badge variant="success" size="sm" className="mt-2 w-fit">
                First Class Distinction
              </Badge>
            </div>

            <div className="md:col-span-2 bg-[#EEF2F6]/50 border border-[#E2E8F0] p-6 rounded-2xl flex flex-col justify-center text-xs">
              <h3 className="font-bold text-[#1E293B] text-sm">Protected Gradebook Ledger</h3>
              <p className="text-[#64748B] mt-1 leading-relaxed">
                Grades and internal assessment marks are certified by the institutional controller of examinations. Parents may view their linked child's performance records but cannot modify protected academic marks.
              </p>
            </div>
          </div>

          <div className="space-y-6">
            {/* Official Published Report Cards */}
            <Card title="Published Report Cards & Class Teacher Remarks">
              {!reportCards || reportCards.length === 0 ? (
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B] flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-[#123B5A] shrink-0" />
                  <span>
                    No official report cards published yet for this student.
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {reportCards.map((rc: StudentReportCard) => (
                    <div
                      key={rc.id}
                      className="p-4 rounded-xl border border-[#E2E8F0] bg-white shadow-xs flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-[#123B5A]">{rc.examName}</p>
                            <p className="text-xs text-[#64748B]">
                              {rc.className}-{rc.section} · AY {rc.academicYearName}
                            </p>
                          </div>
                          <Badge variant={rc.totals.resultStatus === "PASS" ? "success" : "warning"} size="sm">
                            {rc.totals.resultStatus}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 text-xs">
                          <div>
                            <span className="text-[10px] text-[#64748B] block">Total</span>
                            <span className="font-bold text-[#123B5A]">
                              {rc.totals.obtainedMarks}/{rc.totals.maxMarks}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-[#64748B] block">% / Grade</span>
                            <span className="font-bold text-[#123B5A]">
                              {rc.totals.percentage}% ({rc.totals.overallGrade})
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-[#64748B] block">Standing</span>
                            <span className="font-bold text-[#123B5A]">{rc.standingTag}</span>
                          </div>
                        </div>
                        <p className="text-xs text-[#475569] italic bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-2.5">
                          &ldquo;{rc.classTeacherRemark || "Consistent progress."}&rdquo;
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0]">
                        <button
                          type="button"
                          onClick={() => setSelectedReportCard(rc)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#123B5A] text-white hover:bg-[#1B4D70] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Report Card
                        </button>
                        <a
                          href={`/api/student/report-card/pdf?studentId=${encodeURIComponent(selectedChildId)}&examScheduleId=${encodeURIComponent(rc.examScheduleId)}&download=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#F5A000] text-[#123B5A] hover:bg-[#E09200]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download PDF
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Exam results */}
            <Card title="Published Examination Grades & Performance">
              <Table
                columns={[
                  { header: "Exam Session", accessorKey: "examName" },
                  { header: "Subject Code", accessorKey: "subjectCode" },
                  { header: "Subject Name", accessorKey: "subjectName" },
                  { header: "Total Marks (100)", accessorKey: "totalMarks" },
                  {
                    header: "Grade",
                    cell: (item: any) => (
                      <Badge variant={item.grade === "A+" || item.grade === "A" ? "success" : "brand"} size="sm">
                        {item.grade}
                      </Badge>
                    ),
                  },
                  { header: "Credits", accessorKey: "credits" },
                  {
                    header: "Result",
                    cell: (item: any) => (
                      <Badge variant={item.isPassed ? "success" : "error"} size="sm">
                        {item.isPassed ? "PASS" : "RA"}
                      </Badge>
                    ),
                  },
                ]}
                data={results || []}
                emptyMessage="No examination results published."
              />
            </Card>

            {/* Internal Assessment Summary */}
            <Card title="Internal Assessment (IA) Progress">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {subjectWise?.map((sub: any, idx: number) => (
                  <div key={idx} className="p-4 bg-[#EEF2F6]/50 border border-[#E2E8F0] rounded-xl text-xs space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-[#1E293B]">{sub.subjectName}</span>
                      <Badge variant="brand" size="sm">{sub.subjectCode}</Badge>
                    </div>
                    <div className="flex justify-between text-[#64748B]">
                      <span>Total IA Score:</span>
                      <span className="font-bold text-[#0F2942]">
                        {sub.totalMarksScored} / {sub.totalMaxMarks} ({sub.percentage}%)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
      <ReportCardPreviewModal
        open={Boolean(selectedReportCard)}
        onOpenChange={(open) => !open && setSelectedReportCard(null)}
        reportCard={selectedReportCard}
        institutionName={institutionName || "Campus Institution"}
        pdfUrl={
          selectedReportCard && selectedChildId
            ? `/api/student/report-card/pdf?studentId=${encodeURIComponent(selectedChildId)}&examScheduleId=${encodeURIComponent(selectedReportCard.examScheduleId)}&download=1`
            : null
        }
      />
    </PortalLayout>
  );
}
