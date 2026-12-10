"use client"

import * as React from "react"
import { Award, Building2, CheckCircle2, Download, Printer } from "lucide-react"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { StudentReportCard } from "@/types/teacher"

interface ReportCardPreviewModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  reportCard: StudentReportCard | null
  institutionName?: string
  pdfUrl?: string | null
  isDraftPreview?: boolean
}

export function ReportCardPreviewModal({
  open,
  onOpenChange,
  reportCard,
  institutionName = "Campus Institution",
  pdfUrl,
  isDraftPreview = false,
}: ReportCardPreviewModalProps) {
  if (!reportCard) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-3xl rounded-2xl bg-white border-[#E5E9EF]">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-[#123B5A] flex items-center gap-2">
            <Award className="size-5 text-[#F5A000]" />
            {isDraftPreview ? "Report Card Preview (Pre-Publication)" : "Official Academic Report Card"}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#788391]">
            {reportCard.examName} · {reportCard.className}-{reportCard.section} · AY {reportCard.academicYearName}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          {/* Header Banner */}
          <div className="border-b-2 border-[#123B5A] pb-3 text-center">
            <div className="flex items-center justify-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-[#123B5A] text-white">
                <Building2 className="size-5" />
              </div>
              <div className="text-left">
                <h3 className="text-base font-extrabold uppercase tracking-wide text-[#123B5A]">
                  {institutionName}
                </h3>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#D97706]">
                  {reportCard.examName} · AY {reportCard.academicYearName}
                </p>
              </div>
            </div>
          </div>

          {/* Student Info Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <div>
              <span className="text-[11px] text-[#64748B] block">Student Name</span>
              <span className="font-bold text-[#1E293B]">{reportCard.student.fullName}</span>
            </div>
            <div>
              <span className="text-[11px] text-[#64748B] block">Roll / Admission No.</span>
              <span className="font-mono font-bold text-[#123B5A]">
                {reportCard.student.rollNumber} · {reportCard.student.admissionNumber}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#64748B] block">Class & Section</span>
              <span className="font-bold text-[#1E293B]">
                {reportCard.className} - {reportCard.section}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#64748B] block">Term Attendance</span>
              <span className="font-bold text-[#123B5A]">
                {reportCard.attendance.percentage !== null
                  ? `${reportCard.attendance.presentDays}/${reportCard.attendance.totalDays} (${reportCard.attendance.percentage}%)`
                  : "N/A"}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#64748B] block">Section Rank</span>
              <span className="font-bold text-[#123B5A]">
                {reportCard.totals.rank
                  ? `#${reportCard.totals.rank} of ${reportCard.totals.sectionSize}`
                  : "—"}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#64748B] block">Standing Tag</span>
              <Badge
                variant="outline"
                className={cn(
                  "mt-0.5 rounded-full text-[11px] font-bold",
                  reportCard.standingTag === "Good Standing"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                    : reportCard.standingTag === "Parent Meeting"
                      ? "border-rose-300 bg-rose-50 text-rose-700"
                      : "border-amber-300 bg-amber-50 text-amber-700"
                )}
              >
                {reportCard.standingTag}
              </Badge>
            </div>
          </div>

          {/* Subject-wise Breakdown Table */}
          <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
            <table className="w-full min-w-[580px] border-collapse text-left text-xs">
              <thead>
                <tr className="bg-[#123B5A] text-[11px] font-bold uppercase text-white">
                  <th className="px-3 py-2.5">Subject</th>
                  <th className="px-3 py-2.5 text-center">Theory</th>
                  <th className="px-3 py-2.5 text-center">Prac / IA</th>
                  <th className="px-3 py-2.5 text-center">Total</th>
                  <th className="px-3 py-2.5 text-center">Grade</th>
                  <th className="px-3 py-2.5 text-center">Status</th>
                  <th className="px-3 py-2.5">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {reportCard.subjects.map((sub) => (
                  <tr key={sub.subjectId} className="hover:bg-[#F8FAFC]">
                    <td className="px-3 py-2 font-semibold text-[#1E293B]">
                      {sub.subjectName}
                      <span className="block font-mono text-[10px] font-normal text-[#64748B]">
                        {sub.subjectCode}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-[#475569]">
                      {sub.isAbsent
                        ? "AB"
                        : sub.theoryMarks !== null
                          ? `${sub.theoryMarks}/${sub.maxTheoryMarks}`
                          : "—"}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-[#475569]">
                      {sub.isAbsent
                        ? "AB"
                        : sub.practicalMarks !== null
                          ? `${sub.practicalMarks}/${sub.maxPracticalMarks}`
                          : "—"}
                    </td>
                    <td className="px-3 py-2 text-center font-mono font-bold text-[#123B5A]">
                      {sub.isAbsent
                        ? "AB"
                        : sub.totalMarks !== null
                          ? `${sub.totalMarks}/${sub.maxMarks}`
                          : "—"}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span className="inline-block rounded bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-black text-[#D97706]">
                        {sub.grade}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={cn(
                          "inline-block rounded-full px-2 py-0.5 text-[10px] font-bold",
                          sub.isAbsent || (!sub.isPassed && sub.totalMarks !== null)
                            ? "bg-rose-50 text-rose-700"
                            : sub.totalMarks === null
                              ? "bg-slate-100 text-slate-600"
                              : "bg-emerald-50 text-emerald-700"
                        )}
                      >
                        {sub.isAbsent
                          ? "ABSENT"
                          : sub.totalMarks === null
                            ? "PENDING"
                            : sub.isPassed
                              ? "PASS"
                              : "FAIL"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[11px] text-[#64748B]">{sub.remarks || "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#123B5A] bg-[#EEF1F5] font-bold text-[#123B5A]">
                  <td className="px-3 py-2.5">Grand Total</td>
                  <td colSpan={2} className="px-3 py-2.5 text-center text-xs">
                    SGPA: {reportCard.totals.sgpa.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-center font-mono text-sm">
                    {reportCard.totals.obtainedMarks}/{reportCard.totals.maxMarks}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span className="inline-block rounded bg-[#123B5A] px-2 py-0.5 text-xs font-black text-white">
                      {reportCard.totals.overallGrade}
                    </span>
                  </td>
                  <td colSpan={2} className="px-3 py-2.5 text-right">
                    {reportCard.totals.percentage}% · {reportCard.totals.resultStatus}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Class Teacher Remarks & Sign-offs */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#123B5A]">
                <CheckCircle2 className="size-3.5 text-emerald-600" />
                Class Teacher Remarks
              </p>
              <p className="text-xs leading-relaxed text-[#334155]">
                {reportCard.classTeacherRemark || "Consistent progress observed during the academic term."}
              </p>
              {reportCard.hodRemarks && (
                <p className="mt-2 border-t border-[#E2E8F0] pt-2 text-[11px] text-[#64748B]">
                  <strong className="text-[#123B5A]">HoD Note:</strong> {reportCard.hodRemarks}
                </p>
              )}
            </div>
            <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#FFFBEB] p-3.5 text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#D97706]">
                  Overall Result
                </span>
                <p className="mt-0.5 text-base font-black text-[#123B5A]">
                  {reportCard.totals.resultStatus === "PASS"
                    ? "Qualified / Passed"
                    : reportCard.totals.resultStatus}
                </p>
              </div>
              <div className="mt-3 space-y-1 border-t border-[#E2E8F0] pt-2 text-[10px] text-[#64748B]">
                <div>CT: {reportCard.classTeacherName}</div>
                <div>HoD: {reportCard.hodName}</div>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="rounded-xl border-[#E5E9EF] text-[#202936]"
          >
            Close
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => window.print()}
            className="rounded-xl border-[#E5E9EF] text-[#123B5A]"
          >
            <Printer className="mr-1.5 size-4" />
            Print
          </Button>
          {pdfUrl && (
            <Button
              asChild
              className="rounded-xl bg-[#F5A000] font-bold text-[#123B5A] hover:bg-[#E09200]"
            >
              <a href={pdfUrl} target="_blank" rel="noopener noreferrer">
                <Download className="mr-1.5 size-4" />
                Download Official PDF
              </a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
