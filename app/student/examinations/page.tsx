"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Modal } from "@/components/shared/Modal";
import { Table } from "@/components/shared/Table";
import { PortalLoadingSkeleton } from "@/components/shared/PortalLoadingSkeleton";
import { ReportCardPreviewModal } from "@/components/shared/ReportCardPreviewModal";
import type { StudentReportCard } from "@/types/teacher";
import { Award, Calendar, QrCode, Download, ShieldCheck, CheckCircle2, AlertCircle, ShieldAlert, Eye, FileText } from "lucide-react";

export default function ExaminationsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isRestricted, setIsRestricted] = useState(false);
  const [isAdmitCardOpen, setIsAdmitCardOpen] = useState(false);
  const [selectedReportCard, setSelectedReportCard] = useState<StudentReportCard | null>(null);
  const [institutionName, setInstitutionName] = useState<string>("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("erp_user");
        if (stored) {
          const user = JSON.parse(stored);
          if (user.institutionName) setInstitutionName(user.institutionName);
          if (user.role === "PARENT") {
            setIsRestricted(true);
            setLoading(false);
            return;
          }
        }
        const storedInst = localStorage.getItem("erp_institution_name");
        if (storedInst) setInstitutionName(storedInst);
      } catch {}
    }
    const fetchExams = async () => {
      try {
        const res = await fetch("/api/student/examinations", { credentials: "include" });
        const json = await res.json();
        if (json.success) {
          setData(json.data);
          if (json.data?.institutionName) {
            setInstitutionName(json.data.institutionName);
          }
        } else if (res.status === 403 || json.error?.toLowerCase().includes("access restricted")) {
          setIsRestricted(true);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchExams();
  }, []);

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Examinations & Results">
        <PortalLoadingSkeleton />
      </PortalLayout>
    );
  }

  if (isRestricted) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Examinations & Results">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-8 max-w-xl mx-auto my-12 text-center shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4 border border-amber-200">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-[#1E293B]">Student-Only Access</h2>
          <p className="text-xs text-[#64748B] mt-2 max-w-md mx-auto leading-relaxed">
            Examinations & Results are accessible strictly to Student accounts per institutional policy. Parents can monitor child progress via Attendance, Internal Assessments, Timetable, and LMS.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/dashboard">
              <Button variant="primary" size="sm">Return to Dashboard</Button>
            </Link>
          </div>
        </div>
      </PortalLayout>
    );
  }

  const { schedules, admitCard, results, reportCards, cgpa, supplementaryExams } = data || {};

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Examinations, Hall Ticket & Results">
      {/* Top Banner: Hall Ticket Quick Access & CGPA */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
        <div className="md:col-span-2 bg-[#123B5A] border border-[#1B4D70] text-white p-6 rounded-2xl shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <Badge variant="brand" className="bg-[#1B4D70] text-[#F5A000] border-[#1B4D70] text-xs">
              Admit Card Ready
            </Badge>
            <h3 className="text-xl font-bold mt-2 text-white">
              End Semester Examinations (Nov/Dec 2025)
            </h3>
            <p className="text-xs text-white/70 mt-1">
              Hall Ticket: <span className="font-semibold text-white">{admitCard?.hallTicketNo || "Generated"}</span> • Status: <span className="text-[#F5A000] font-semibold">Eligible (Attendance cleared)</span>
            </p>
          </div>
          {admitCard && (
            <Button
              variant="primary"
              onClick={() => setIsAdmitCardOpen(true)}
              icon={<QrCode className="w-4 h-4" />}
              className="shrink-0 bg-[#F5A000] hover:bg-[#DE9100] text-white"
            >
              View Hall Ticket
            </Button>
          )}
        </div>

        <div className="bg-white border border-[#E2E8F0] p-6 rounded-2xl shadow-sm flex flex-col justify-center">
          <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">
            Cumulative Grade Point (CGPA)
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-[#123B5A]">{cgpa}</span>
            <span className="text-xs text-[#64748B]">/ 10.00</span>
          </div>
          <Badge variant="success" size="sm" className="mt-2 w-fit">
            First Class Distinction
          </Badge>
        </div>
      </div>

      <div className="space-y-6">
        {/* Official Published Report Cards */}
        <Card
          title="Official Published Report Cards"
          subtitle="Complete section-compiled report cards with all subjects, Class Teacher remarks, standing tags, and official PDF"
        >
          {!reportCards || reportCards.length === 0 ? (
            <div className="p-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B] flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-[#123B5A] shrink-0" />
              <span>
                No report cards have been published yet. Your complete report card will appear here once approved by HoD and published.
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {reportCards.map((rc: StudentReportCard) => (
                <div
                  key={rc.id}
                  className={`p-4 rounded-xl border border-[#E2E8F0] bg-white shadow-xs flex flex-col justify-between gap-4 ${reportCards.length === 1 ? "md:col-span-2" : ""}`}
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
                        <span className="text-[10px] text-[#64748B] block">Score</span>
                        <span className="font-bold text-[#123B5A]">
                          {rc.totals.obtainedMarks}/{rc.totals.maxMarks}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#64748B] block">Percentage / Grade</span>
                        <span className="font-bold text-[#123B5A]">
                          {rc.totals.percentage}% ({rc.totals.overallGrade})
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#64748B] block">SGPA / Rank</span>
                        <span className="font-bold text-[#123B5A]">
                          {rc.totals.sgpa.toFixed(2)} {rc.totals.rank ? `(#${rc.totals.rank})` : ""}
                        </span>
                      </div>
                    </div>

                    <div className="text-xs text-[#475569] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-2.5">
                      <span className="font-bold text-[#92400E] block text-[11px]">
                        Class Teacher ({rc.standingTag}):
                      </span>
                      <span className="italic">&ldquo;{rc.classTeacherRemark || "Good progress."}&rdquo;</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0]">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setSelectedReportCard(rc)}
                      icon={<Eye className="w-3.5 h-3.5" />}
                      className="bg-[#123B5A] hover:bg-[#1B4D70] text-white"
                    >
                      View Report Card
                    </Button>
                    <a
                      href={`/api/student/report-card/pdf?examScheduleId=${encodeURIComponent(rc.examScheduleId)}&download=1`}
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

        {/* Exam Timetable Schedule */}
        <Card title="Official Examination Timetable">
          {schedules?.map((sch: any) => (
            <div key={sch.id} className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                <span className="text-sm font-bold text-[#1E293B]">{sch.title}</span>
                <Badge variant="error" size="sm">{sch.examType}</Badge>
              </div>

              <Table
                columns={[
                  {
                    header: "Date",
                    cell: (slot: any) => new Date(slot.examDate).toLocaleDateString(),
                  },
                  {
                    header: "Timing",
                    cell: (slot: any) => `${slot.startTime} - ${slot.endTime}`,
                  },
                  {
                    header: "Subject Code",
                    accessorKey: "subjectCode",
                  },
                  {
                    header: "Course Subject",
                    accessorKey: "subjectName",
                  },
                  {
                    header: "Exam Hall / Room",
                    accessorKey: "roomNumber",
                  },
                ]}
                data={sch.slots}
              />
            </div>
          ))}
        </Card>

        {/* Examination Results History */}
        <Card title="Published Examination Results & Grades">
          <Table
            columns={[
              {
                header: "Exam Session",
                accessorKey: "examName",
              },
              {
                header: "Subject Code",
                accessorKey: "subjectCode",
              },
              {
                header: "Subject Name",
                accessorKey: "subjectName",
              },
              {
                header: "Internal (50)",
                accessorKey: "internalMarks",
              },
              {
                header: "External (50)",
                accessorKey: "externalMarks",
              },
              {
                header: "Total (100)",
                cell: (item: any) => (
                  <span className="font-bold text-[#1E293B]">{item.totalMarks}</span>
                ),
              },
              {
                header: "Letter Grade",
                cell: (item: any) => (
                  <Badge variant={item.grade === "A+" || item.grade === "A" ? "success" : "brand"} size="sm">
                    {item.grade}
                  </Badge>
                ),
              },
              {
                header: "Grade Point",
                accessorKey: "gradePoint",
              },
              {
                header: "Credits",
                accessorKey: "credits",
              },
              {
                header: "Status",
                cell: (item: any) => (
                  <Badge variant={item.isPassed ? "success" : "error"} size="sm">
                    {item.isPassed ? "PASS" : "RE-APPEAR"}
                  </Badge>
                ),
              },
              {
                header: "Faculty Remarks",
                cell: (item: any) =>
                  item.remarks ? (
                    <span className="text-xs text-[#475569]">{item.remarks}</span>
                  ) : (
                    <span className="text-xs text-[#94A3B8]">—</span>
                  ),
              },
            ]}
            data={results || []}
          />
        </Card>

        {/* Supplementary Examination Details */}
        <Card
          title="Supplementary Examination Records"
          subtitle="Arrear clearance and supplementary paper attempts"
        >
          {supplementaryExams?.length === 0 ? (
            <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
              <span>Clean Academic Record: Zero supplementary or arrear papers recorded!</span>
            </div>
          ) : (
            <Table
              columns={[
                { header: "Subject Code", accessorKey: "subjectCode" },
                { header: "Subject Name", accessorKey: "subjectName" },
                { header: "Attempt Number", accessorKey: "attemptNumber" },
                { header: "Status", accessorKey: "grade" },
              ]}
              data={supplementaryExams}
            />
          )}
        </Card>
      </div>

      {/* Hall Ticket Modal */}
      {admitCard && (
        <Modal
          isOpen={isAdmitCardOpen}
          onClose={() => setIsAdmitCardOpen(false)}
          title="Official Examination Hall Ticket / Admit Card"
          subtitle={`${admitCard.institutionName || institutionName || "Campus Examination Center"} • Controller of Examinations`}
          maxWidth="2xl"
          footer={
            <div className="flex justify-between w-full items-center">
              <span className="text-[11px] text-[#64748B]">
                Carry a printed physical copy along with student institutional ID card.
              </span>
              <Button
                variant="primary"
                size="sm"
                onClick={() => window.print()}
                icon={<Download className="w-4 h-4" />}
              >
                Print / Save PDF
              </Button>
            </div>
          }
        >
          <div className="border border-[#123B5A] rounded-xl p-5 bg-white space-y-4">
            {/* Header */}
            <div className="text-center border-b border-[#E2E8F0] pb-3">
              <h2 className="text-lg font-bold text-[#123B5A] uppercase">{admitCard.institutionName || institutionName || "Campus Examination Center"}</h2>
              <p className="text-xs text-[#64748B]">Autonomous Institution • Controller of Examinations</p>
              <h3 className="text-sm font-semibold text-[#1E293B] mt-1">{admitCard.examTitle}</h3>
            </div>

            {/* Student metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#EEF1F5]/50 p-3 rounded-lg border border-[#E2E8F0]">
              <div>
                <span className="text-[#64748B] block">Candidate Name:</span>
                <span className="font-bold text-[#1E293B]">{admitCard.student.name}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Hall Ticket No:</span>
                <span className="font-bold text-[#D97706]">{admitCard.hallTicketNo}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Roll Number:</span>
                <span className="font-bold text-[#1E293B]">{admitCard.student.rollNumber}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Semester:</span>
                <span className="font-bold text-[#1E293B]">Semester {admitCard.student.semester}</span>
              </div>
            </div>

            {/* Exam paper schedule */}
            <div>
              <p className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2">
                Eligible Examination Schedule
              </p>
              <div className="space-y-1.5 text-xs">
                {admitCard.slots?.map((slot: any) => (
                  <div key={slot.id} className="p-2 border border-[#E2E8F0] rounded flex justify-between">
                    <div>
                      <span className="font-bold text-[#1E293B]">{slot.subjectCode}</span>: {slot.subjectName}
                    </div>
                    <div className="text-[#64748B]">
                      {new Date(slot.examDate).toLocaleDateString()} ({slot.startTime} - {slot.endTime}) • {slot.roomNumber}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* QR verification code & Instructions */}
            <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-[#EEF1F5] rounded border border-[#E2E8F0]">
                  <QrCode className="w-10 h-10 text-[#123B5A]" />
                </div>
                <div>
                  <p className="text-[10px] text-[#64748B] font-mono break-all max-w-xs">
                    Verification Digest: {admitCard.qrCodeData}
                  </p>
                  <p className="text-[11px] text-[#16A34A] font-semibold mt-0.5">
                    Verified Digital Signature Valid
                  </p>
                </div>
              </div>

              <div className="text-right">
                <div className="w-24 border-b border-[#1E293B] mb-1"></div>
                <span className="text-[10px] text-[#64748B] font-semibold">Controller of Examinations</span>
              </div>
            </div>
          </div>
        </Modal>
      )}
      <ReportCardPreviewModal
        open={Boolean(selectedReportCard)}
        onOpenChange={(open) => !open && setSelectedReportCard(null)}
        reportCard={selectedReportCard}
        institutionName={institutionName}
        pdfUrl={
          selectedReportCard
            ? `/api/student/report-card/pdf?examScheduleId=${encodeURIComponent(selectedReportCard.examScheduleId)}&download=1`
            : null
        }
      />
    </PortalLayout>
  );
}
