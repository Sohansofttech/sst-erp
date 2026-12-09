"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { PdfPaymentRow, PdfStudentRow } from "@/lib/student-pdf-import";
import type { PdfStudentResult } from "@/lib/services/student-pdf-import.service";

type Summary = { submitted: number; skipped: number; failed: number };
type Institution = { id: string; name: string; code: string | null };
type ImportResult = { kind?: string; rollNumber?: string; admissionNumber?: string; error?: string };
type ExcelValidationRow = {
  rowNumber: number;
  status: "VALID" | "DUPLICATE_IN_FILE" | "EXISTING_STUDENT" | "ERROR";
  errors: string[];
  data: Record<string, string | undefined>;
  recommendedAction?: "CREATE" | "UPDATE" | "SKIP";
};
type ExcelValidation = {
  fileName: string;
  fileType: "CSV" | "XLSX" | "XLS";
  headers: string[];
  mapping: Record<string, string>;
  worksheetCount: number;
  worksheetNames: string[];
  worksheetSummaries: Array<{
    name: string;
    purpose: string;
    totalRows: number;
    studentRecords: number;
    nonStudentRecords: number;
    reason: string;
  }>;
  results: ExcelValidationRow[];
  summary: {
    total: number;
    valid: number;
    duplicatesInFile: number;
    existingStudents: number;
    errors: number;
  };
};

const STUDENT_COLUMNS: Array<{ key: keyof PdfStudentRow; label: string }> = [
  { key: "page", label: "Page" },
  { key: "name", label: "Student name" },
  { key: "sourceAdmission", label: "Admission / SATS number (PDF)" },
  { key: "phone", label: "Phone" },
  { key: "dateOfBirth", label: "Registered date of birth (PDF)" },
  { key: "fatherName", label: "Father's name" },
  { key: "course", label: "Enrolled course code" },
  { key: "academicFee", label: "Academic fee" },
  { key: "feePaid", label: "Fee paid (PDF)" },
  { key: "feeBalance", label: "Balance (PDF)" },
  { key: "paidToPrincipal", label: "Paid to principal" },
  { key: "photoFragment", label: "Photo URL fragment" },
];

const PAYMENT_COLUMNS: Array<{ key: keyof PdfPaymentRow; label: string }> = [
  { key: "page", label: "Page" }, { key: "kind", label: "Source table" },
  { key: "studentName", label: "Student name" }, { key: "studentId", label: "Student ID" },
  { key: "year", label: "Year" }, { key: "program", label: "Program" },
  { key: "amount", label: "Amount" }, { key: "paymentMode", label: "Payment mode" },
  { key: "referenceDate", label: "Reference / created date" },
  { key: "receiptNumber", label: "Receipt number (visible text)" },
  { key: "referenceNumber", label: "Reference number (visible text)" },
  { key: "status", label: "Status" }, { key: "paymentId", label: "Payment ID" },
  { key: "phone", label: "Mobile" }, { key: "amountInWords", label: "Amount in words / visible text" },
  { key: "createdBy", label: "Created by" }, { key: "sourceNote", label: "Source / column text" },
  { key: "smsSent", label: "SMS sent / visible text" }, { key: "receiptLink", label: "Receipt link fragment" },
  { key: "paymentLink", label: "Payment link" }, { key: "paidTime", label: "Paid time" },
  { key: "webhookStatus", label: "Webhook status" },
];

function downloadCsv(name: string, rows: Array<Array<string | number>>) {
  const csv = rows.map((row) => row.map((value) => {
    const text = String(value);
    const safe = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function StudentPdfImport() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<PdfStudentResult[]>([]);
  const [payments, setPayments] = useState<PdfPaymentRow[]>([]);
  const [academicYear, setAcademicYear] = useState("");
  const [institution, setInstitution] = useState<Institution | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [importBlockReason, setImportBlockReason] = useState<string | null>(null);
  const [excel, setExcel] = useState<ExcelValidation | null>(null);
  const [excelSummary, setExcelSummary] = useState<Summary | null>(null);
  const [importProgress, setImportProgress] = useState<{ processed: number; total: number } | null>(null);
  const [importResults, setImportResults] = useState<ImportResult[]>([]);
  const pending = useRef(false);

  function close() {
    if (busy) return;
    setOpen(false);
    setResults([]);
    setPayments([]);
    setAcademicYear("");
    setInstitution(null);
    setSummary(null);
    setImportBlockReason(null);
    setExcel(null);
    setExcelSummary(null);
    setImportResults([]);
    setImportProgress(null);
    setImportResults([]);
    setError("");
  }

  async function send(body: FormData | string) {
    const response = await fetch("/api/admin/students/import/pdf", {
      method: "POST",
      credentials: "include",
      ...(typeof body === "string" ? { headers: { "Content-Type": "application/json" } } : {}),
      body,
    });
    if (!response.headers.get("content-type")?.includes("application/json")) {
      throw new Error(`Student import request failed (HTTP ${response.status}; non-JSON response).`);
    }
    const json = await response.json();
    if (!response.ok || !json.success) throw new Error(json.error || "Student import request failed.");
    return json;
  }

  async function upload(file: File) {
    if (pending.current) return;
    const lowerName = file.name.toLowerCase();
    const excelFile = lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls");
    const pdfFile = lowerName.endsWith(".pdf");
    if (!excelFile && !pdfFile) {
      setError("Unsupported file. Choose a PDF, XLSX or XLS student file.");
      return;
    }
    const maxBytes = pdfFile ? 10 * 1024 * 1024 : 4 * 1024 * 1024;
    if (file.size === 0 || file.size > maxBytes) {
      setError(`File must be between 1 byte and ${maxBytes / (1024 * 1024)} MB.`);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    setResults([]);
    setPayments([]);
    setInstitution(null);
    setAcademicYear("");
    setSummary(null);
    setImportBlockReason(null);
    setExcel(null);
    setExcelSummary(null);
    try {
      const body = new FormData();
      body.append("file", file);
      if (excelFile) {
        const response = await fetch("/api/admin/students/import/validate", {
          method: "POST",
          credentials: "include",
          body,
        });
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.error || "Could not validate the Excel workbook.");
        }
        setExcel(json.data);
        return;
      }
      const json = await send(body);
      setResults(json.results);
      setPayments(json.payments);
      setAcademicYear(json.academicYear);
      setInstitution(json.institution);
      setImportBlockReason(json.importBlockReason);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the selected student file.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (excel) {
      if (pending.current) return;
      pending.current = true;
      setBusy(true);
      setError("");
      try {
        const actionable = excel.results
          .filter((row) => row.status !== "ERROR" && row.status !== "DUPLICATE_IN_FILE")
          .filter((row) => String(row.data.sourceSheet || "").toLowerCase() !== "sheet12")
          .map((row) => ({
            rowNumber: row.rowNumber,
            ...row.data,
            action: row.recommendedAction || (row.status === "VALID" ? "CREATE" : "SKIP"),
          }));
        if (actionable.length === 0) {
          throw new Error("There are no valid student rows to import.");
        }
        setImportProgress({ processed: 0, total: actionable.length });
        const startResponse = await fetch("/api/admin/students/import/execute", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "start",
            fileName: excel.fileName,
            fileType: excel.fileType,
            totalRows: actionable.length,
          }),
        });
        const startJson = await startResponse.json();
        if (!startResponse.ok || !startJson.success) {
          throw new Error(startJson.error || "Could not start the Excel import.");
        }
        let submitted = 0;
        let skipped = 0;
        let failed = 0;
        for (let index = 0; index < actionable.length; index += 75) {
          const batchResponse = await fetch("/api/admin/students/import/execute", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "batch",
              jobId: startJson.data.id,
              rows: actionable.slice(index, index + 75),
            }),
          });
          const batchJson = await batchResponse.json();
          if (!batchResponse.ok || !batchJson.success) {
            throw new Error(batchJson.error || "Excel import batch failed.");
          }
          submitted += batchJson.data.succeeded || 0;
          skipped += batchJson.data.skipped || 0;
          failed += batchJson.data.failed || 0;
          setImportProgress({ processed: Math.min(index + 75, actionable.length), total: actionable.length });
        }
        setExcelSummary({ submitted, skipped, failed });
        const submitResponse = await fetch("/api/admin/students/import/execute", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "submit_for_approval", jobId: startJson.data.id }),
        });
        const submitJson = await submitResponse.json();
        if (!submitResponse.ok || !submitJson.success) {
          throw new Error(submitJson.error || "The staged students could not be submitted for approval.");
        }
        const approvalResponse = await fetch("/api/admin/approvals/imported-students", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "APPROVE_JOB",
            importJobId: startJson.data.id,
          }),
        });
        const approvalJson = await approvalResponse.json();
        if (!approvalResponse.ok || !approvalJson.success) {
          throw new Error(approvalJson.error || "The staged students could not be approved.");
        }
        setExcelSummary({
          submitted: approvalJson.data.approvedCount || 0,
          skipped: (approvalJson.data.skippedCount || 0) + skipped,
          failed: approvalJson.data.failedCount || failed,
        });
        setImportResults(Array.isArray(approvalJson.data.results) ? approvalJson.data.results : []);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("sst:student-import-complete"));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Excel import failed.");
      } finally {
        pending.current = false;
        setBusy(false);
      }
      return;
    }
    if (pending.current) return;
    if (!institution) {
      setError("Import destination is unavailable. Upload the PDF again.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const json = await send(JSON.stringify({
        action: "import",
        expectedInstitutionId: institution.id,
        rows: results.map((result) => result.row),
      }));
      setResults(json.data.results);
      setSummary({ submitted: json.data.submitted, skipped: json.data.skipped, failed: json.data.failed });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Student import request failed.";
      setError(`${message} If the response was interrupted, re-upload and review; staged identifiers will be skipped.`);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const valid = results.filter((result) => result.status === "valid").length;
  const skipped = results.filter((result) => result.status === "skipped").length;
  const failed = results.filter((result) => result.status === "failed").length;
  const feeRows = results.filter((result) => result.row.academicFee || result.row.feePaid || result.row.feeBalance).length;
  const visibleStudentColumns = STUDENT_COLUMNS.filter((column) =>
    column.key === "page" || column.key === "name" || results.some((result) => String(result.row[column.key]).trim()),
  );
  const visiblePaymentColumns = PAYMENT_COLUMNS.filter((column) =>
    column.key === "page" || column.key === "kind" || payments.some((payment) => String(payment[column.key]).trim()),
  );

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Upload /> Import Students</Button>
      <Modal isOpen={open} onClose={close} title="Import Students" maxWidth="2xl" fitViewport
        footer={excel ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2 text-xs">
            {error && <p role="alert" className="max-h-12 overflow-auto text-xs text-red-700">{error}</p>}
            {excelSummary ? (
              <p role="status">Successfully imported: {excelSummary.submitted} · Already existing/skipped: {excelSummary.skipped} · Failed: {excelSummary.failed}</p>
            ) : (
              <Button
                disabled={
                  busy ||
                  excel.results.filter((row) =>
                    (row.status === "VALID" || row.status === "EXISTING_STUDENT") &&
                    String(row.data.sourceSheet || "").toLowerCase() !== "sheet12"
                  ).length === 0
                }
                onClick={() => void confirmImport()}
              >
                {busy ? "Approving & importing..." : "Approve & Import Students"}
              </Button>
            )}
          </div>
        ) : results.length > 0 ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2 text-xs">
            {(error || importBlockReason) && <p role="alert" className="max-h-12 overflow-auto text-xs text-red-700">{error || importBlockReason}</p>}
            {summary ? (
              <p role="status">Submitted: {summary.submitted} · Duplicates: {summary.skipped} · Need attention: {summary.failed}</p>
            ) : (
              <Button disabled={busy || valid === 0 || !institution || !!importBlockReason} onClick={() => void confirmImport()}>
                {busy ? "Submitting for approval..." : `Submit for approval (${valid} valid students)`}
              </Button>
            )}
          </div>
        ) : undefined}>
        <div className="space-y-4 text-sm">
          <p>Upload a student roster PDF or Excel workbook. Existing student identifiers are preserved and new student records are staged for Institution Admin approval.</p>
          <label className="block font-medium">
            Student File (PDF or Excel)
            <input type="file" accept=".pdf,.xlsx,.xls,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" disabled={busy} className="block mt-2 w-full text-sm"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = "";
              }}
            />
          </label>
          <p className="text-xs text-slate-500">PDF: up to 10 MB. Excel XLSX/XLS: up to 4 MB. Every workbook worksheet is inspected.</p>
          {busy && <p role="status">Processing students. Please keep this window open.</p>}
          {importProgress && busy && (
            <div role="progressbar" aria-valuemin={0} aria-valuemax={importProgress.total} aria-valuenow={importProgress.processed} className="space-y-1">
              <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-emerald-600 transition-all" style={{ width: `${importProgress.total ? Math.round((importProgress.processed / importProgress.total) * 100) : 0}%` }} />
              </div>
              <p className="text-xs text-slate-600">Import progress: {importProgress.processed} / {importProgress.total} rows staged</p>
            </div>
          )}
          {error && !results.length && !excel && <p role="alert" className="text-red-700">{error}</p>}
          {excel && (
            <>
              <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p><strong>File:</strong> {excel.fileName}</p>
                <p><strong>Worksheets detected:</strong> {excel.worksheetCount}</p>
                {excel.worksheetNames.length > 0 && <p><strong>Worksheet names:</strong> {excel.worksheetNames.join(", ")}</p>}
                <p><strong>Records:</strong> {excel.summary.total} · Valid: {excel.summary.valid} · Duplicates: {excel.summary.duplicatesInFile} · Existing: {excel.summary.existingStudents} · Invalid: {excel.summary.errors}</p>
              </div>
              {excel.worksheetSummaries?.length > 0 && (
                <div className="overflow-auto max-h-48 border rounded-lg">
                  <table className="w-full text-xs text-left">
                    <thead><tr>
                      <th className="p-2">Worksheet</th><th className="p-2">Purpose</th>
                      <th className="p-2">Total inspected</th><th className="p-2">Student records</th>
                      <th className="p-2">Non-student</th><th className="p-2">Reason</th>
                    </tr></thead>
                    <tbody>{excel.worksheetSummaries.map((sheet) => (
                      <tr key={sheet.name} className="border-t align-top">
                        <td className="p-2 font-semibold">{sheet.name}</td>
                        <td className="p-2">{sheet.purpose}</td>
                        <td className="p-2">{sheet.totalRows}</td>
                        <td className="p-2">{sheet.studentRecords}</td>
                        <td className="p-2">{sheet.nonStudentRecords}</td>
                        <td className="p-2">{sheet.reason}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {excelSummary ? (
                <>
                  <p role="status" className="font-semibold">
                    Successfully imported: {excelSummary.submitted} · Already existing/skipped: {excelSummary.skipped} · Failed: {excelSummary.failed}.
                  </p>
                  {importResults.some((result) => result.error) && (
                    <div className="rounded border border-red-200 bg-red-50 p-3 text-xs">
                      <p className="font-semibold text-red-800">Failed records and reasons</p>
                      <ul className="mt-1 list-disc pl-5 space-y-1 text-red-700">
                        {importResults.filter((result) => result.error).map((result, index) => (
                          <li key={`${result.rollNumber || result.admissionNumber || index}`}>
                            {result.rollNumber || result.admissionNumber || "Student"}: {result.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <p role="status">{excel.summary.total} extracted · {excel.summary.valid} valid · {excel.summary.duplicatesInFile} file duplicates · {excel.summary.existingStudents} existing matches · {excel.summary.errors} invalid</p>
              )}
              <div className="overflow-auto max-h-96 border rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr>
                      <th className="p-2 min-w-20">Row</th>
                      <th className="p-2 min-w-24">Worksheet</th>
                      <th className="p-2 min-w-40">Full Name</th>
                      <th className="p-2 min-w-32">Roll Number</th>
                      <th className="p-2 min-w-32">Admission Number</th>
                      <th className="p-2 min-w-24">SATS Number</th>
                      <th className="p-2 min-w-32">Course / Class</th>
                      <th className="p-2 min-w-32">Status</th>
                      <th className="p-2 min-w-64">Reasons</th>
                    </tr>
                  </thead>
                  <tbody>
                    {excel.results.map((row) => (
                      <tr key={row.rowNumber} className="border-t align-top">
                        <td className="p-2">{row.rowNumber}</td>
                        <td className="p-2">{row.data.sourceSheet || "—"} · Excel row {row.data.sourceRow || "—"}</td>
                        <td className="p-2">{row.data.fullName || "—"}</td>
                        <td className="p-2">{row.data.rollNumber || "—"}</td>
                        <td className="p-2">{row.data.admissionNumber || "—"}</td>
                        <td className="p-2">{row.data.satsNumber || "—"}</td>
                        <td className="p-2">{[row.data.courseCode, row.data.className].filter(Boolean).join(" · ") || "—"}</td>
                        <td className="p-2">{row.status}</td>
                        <td className="p-2">{row.errors.join(" ") || "No issues"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {results.length > 0 && (
            <>
              {institution && <p className="font-semibold">Import destination: {institution.name} {institution.code ? `(${institution.code})` : ""}</p>}
              {summary ? (
                <p role="status" className="font-semibold">
                  Total: {results.length} · Submitted for approval: {summary.submitted} · Duplicates skipped: {summary.skipped} · Need attention: {summary.failed}. <Link href="/admin/approvals" className="underline">Review approvals</Link>
                </p>
              ) : (
                <p role="status">{results.length} extracted · {valid} valid · {skipped} duplicates · {failed} need attention</p>
              )}
              <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs space-y-1">
                <p><strong>Not stored:</strong> unmatched courses and document-level academic year require institution setup; ambiguous birth dates are left unset.</p>
                <p>Father&apos;s names lack a verified guardian phone; photo URLs are clipped. These remain in the downloadable source report.</p>
                <p>Fee summaries: {feeRows} shown, 0 imported. Payment / receipt records: {payments.length} shown, 0 imported. Invoice due dates and backend verification are missing; no payment is marked paid.</p>
                {academicYear && <p>PDF active academic year: {academicYear} (document-level; not assigned automatically).</p>}
                <p>Repeated names or conflicting identifiers require review. Student profiles are created only after approval; capacity is checked at that time.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => downloadCsv("student-pdf-preview.csv", [
                  [...visibleStudentColumns.map((column) => column.label), "PDF active academic year", "Assigned roll number", "Assigned admission number", "Saved date of birth", "Course assignment", "Status", "Issues", "Warnings"],
                  ...results.map((result) => [
                    ...visibleStudentColumns.map((column) => result.row[column.key]),
                    academicYear, result.mapped.rollNumber, result.mapped.admissionNumber,
                    result.mapped.dateOfBirth ?? "", result.mapped.courseId ? "Matched" : "Not assigned", result.status,
                    result.issues.join("; "), result.warnings.join("; "),
                  ]),
                ])}><Download /> Download student report</Button>
                {payments.length > 0 && <Button variant="outline" size="sm" onClick={() => downloadCsv("student-pdf-payments.csv", [
                  visiblePaymentColumns.map((column) => column.label),
                  ...payments.map((payment) => visiblePaymentColumns.map((column) => payment[column.key])),
                ])}><Download /> Download payment report</Button>}
              </div>
              <div className="overflow-auto max-h-96 border rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead><tr>
                    {visibleStudentColumns.map((column) => <th key={column.key} className="p-2 min-w-32">{column.label}</th>)}
                    <th className="p-2 min-w-40">Assigned roll number</th><th className="p-2 min-w-40">Assigned admission number</th>
                    <th className="p-2 min-w-32">Saved birth date</th><th className="p-2 min-w-32">Course assignment</th>
                    <th className="p-2 min-w-64">Status / issues / warnings</th>
                  </tr></thead>
                  <tbody>{results.map((result, index) => (
                    <tr key={index} className="border-t align-top">
                      {visibleStudentColumns.map((column) => <td key={column.key} className="p-2">{result.row[column.key] || "—"}</td>)}
                      <td className="p-2">{result.mapped.rollNumber}</td><td className="p-2">{result.mapped.admissionNumber}</td>
                      <td className="p-2">{result.mapped.dateOfBirth || "Not saved"}</td><td className="p-2">{result.mapped.courseId ? "Matched" : "Not assigned"}</td>
                      <td className="p-2">{result.status}: {[...result.issues, ...result.warnings].join(" ")}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              {payments.length > 0 && <details>
                <summary className="cursor-pointer font-semibold">Review separate payment and receipt tables ({payments.length})</summary>
                <p className="text-xs text-slate-600 my-2">These are source records, not verified ERP payments. Receipt and reference text can be clipped by the PDF.</p>
                <div className="overflow-auto max-h-64 border rounded-lg"><table className="w-full text-xs text-left">
                  <thead><tr>{visiblePaymentColumns.map((column) => <th key={column.key} className="p-2 min-w-32">{column.label}</th>)}</tr></thead>
                  <tbody>{payments.map((payment, index) => <tr key={index} className="border-t">
                    {visiblePaymentColumns.map((column) => <td key={column.key} className="p-2">{payment[column.key] || "—"}</td>)}
                  </tr>)}</tbody>
                </table></div>
              </details>}
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
