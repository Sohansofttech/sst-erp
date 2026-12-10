"use client";

import React, { Suspense, useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/shared/Button";
import { Badge } from "@/components/shared/Badge";
import { MAX_IMPORT_FILE_BYTES } from "@/lib/constants/student-import";
import {
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  History,
  ArrowRight,
  RefreshCw,
  Pencil,
  Trash2,
  Check,
  ShieldCheck,
  FileText,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const TARGET_FIELDS = [
  { key: "fullName", label: "Full Name", required: true },
  { key: "rollNumber", label: "Roll Number", required: true },
  { key: "admissionNumber", label: "Admission Number", required: true },
  { key: "email", label: "Email", required: false },
  { key: "phone", label: "Phone", required: false },
  { key: "gender", label: "Gender", required: false },
  { key: "dateOfBirth", label: "Date of Birth", required: false },
  { key: "academicYear", label: "Academic Year", required: false },
  { key: "courseCode", label: "Course Code / Name", required: false },
  { key: "className", label: "Class / Standard", required: false },
  { key: "satsNumber", label: "SATS Number", required: false },
  { key: "department", label: "Department Code / Name", required: false },
  { key: "semester", label: "Semester", required: false },
  { key: "section", label: "Section", required: false },
  { key: "batch", label: "Batch", required: false },
  { key: "addressLine", label: "Address", required: false },
  { key: "city", label: "City", required: false },
  { key: "state", label: "State", required: false },
  { key: "postalCode", label: "Postal Code", required: false },
  { key: "feeTotal", label: "Total Fee", required: false },
  { key: "feePaid", label: "Historical Fee Paid", required: false },
  { key: "feeBalance", label: "Supplied Fee Balance", required: false },
] as const;

const EDITABLE_INLINE_FIELDS = [
  { key: "fullName", label: "Full Name", placeholder: "Student full name" },
  { key: "rollNumber", label: "Roll Number", placeholder: "e.g. ROLL-001" },
  { key: "admissionNumber", label: "Admission No", placeholder: "e.g. ADM-001" },
  { key: "email", label: "Email", placeholder: "Optional email" },
  { key: "phone", label: "Phone", placeholder: "e.g. +919876543210" },
  { key: "academicYear", label: "Academic Year", placeholder: "e.g. 2026-27" },
  { key: "courseCode", label: "Course", placeholder: "e.g. BTECH-CSE" },
  { key: "className", label: "Class", placeholder: "Class / standard" },
  { key: "satsNumber", label: "SATS Number", placeholder: "SATS number" },
  { key: "department", label: "Department", placeholder: "e.g. CSE" },
  { key: "semester", label: "Semester", placeholder: "1" },
  { key: "section", label: "Section", placeholder: "A" },
  { key: "batch", label: "Batch", placeholder: "2026-2030" },
  { key: "feeTotal", label: "Total Fee", placeholder: "Total fee" },
  { key: "feePaid", label: "Historical Fee Paid", placeholder: "Historical paid amount" },
  { key: "feeBalance", label: "Supplied Balance", placeholder: "Source balance" },
] as const;

const WIZARD_STEPS = [
  { id: "upload", num: 1, label: "Upload File" },
  { id: "map_preview", num: 2, label: "Map & Review" },
  { id: "confirm", num: 3, label: "Confirm Batch" },
  { id: "progress", num: 4, label: "Import Progress" },
  { id: "complete", num: 5, label: "Completion" },
] as const;

const BATCH_SIZE = 75;
const MAX_BATCH_RETRIES = 3;
const BATCH_TIMEOUT_MS = 25000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function BulkStudentImportContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeTab = searchParams.get("tab") === "history" ? "history" : "import";

  const [step, setStep] = useState<"upload" | "map_preview" | "confirm" | "progress" | "complete">("upload");
  const [fileName, setFileName] = useState("");
  const [fileType, setFileType] = useState<"CSV" | "XLSX" | "XLS" | "PDF">("CSV");
  const [worksheetCount, setWorksheetCount] = useState(0);
  const [worksheetNames, setWorksheetNames] = useState<string[]>([]);
  const [pdfRows, setPdfRows] = useState<any[]>([]);
  const [pdfInstitutionId, setPdfInstitutionId] = useState("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [validationResults, setValidationResults] = useState<any[]>([]);
  const [rowDecisions, setRowDecisions] = useState<Record<number, "CREATE" | "UPDATE" | "SKIP">>({});
  const [editingRowNumber, setEditingRowNumber] = useState<number | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<any | null>(null);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [previewFilter, setPreviewFilter] = useState<"ALL" | "ACTIONABLE" | "EXISTING" | "ISSUES">("ALL");
  const [summary, setSummary] = useState({
    total: 0,
    valid: 0,
    duplicatesInFile: 0,
    existingStudents: 0,
    errors: 0,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingStageLabel, setLoadingStageLabel] = useState("");

  // Execution / Progress state
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ processed: 0, total: 0, succeeded: 0, skipped: 0, failed: 0 });
  const [completionErrors, setCompletionErrors] = useState<any[]>([]);
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [submittedForApproval, setSubmittedForApproval] = useState(false);
  const [approvalBanner, setApprovalBanner] = useState<string | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const syncDecisionsFromResults = useCallback((resultsList: any[]) => {
    const next: Record<number, "CREATE" | "UPDATE" | "SKIP"> = {};
    for (const r of resultsList) {
      if (r.recommendedAction === "CREATE" || r.recommendedAction === "UPDATE" || r.recommendedAction === "SKIP") {
        next[r.rowNumber] = r.recommendedAction;
      } else if (r.status === "VALID") {
        next[r.rowNumber] = "CREATE";
      } else {
        next[r.rowNumber] = "SKIP";
      }
    }
    setRowDecisions(next);
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      setLoadingHistory(true);
      const res = await fetch("/api/admin/students/import/history", { credentials: "include" });
      const json = await res.json();
      if (json.success) setHistory(json.data || []);
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "history") {
      loadHistory();
    }
  }, [activeTab, loadHistory]);

  const handleFileUpload = async (file: File) => {
    setErrorMsg(null);
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".csv") && !lowerName.endsWith(".xlsx") && !lowerName.endsWith(".xls") && !lowerName.endsWith(".pdf")) {
      setErrorMsg("Unsupported file format. Please choose a .pdf, .csv, .xlsx or .xls student file.");
      return;
    }
    const maxBytes = lowerName.endsWith(".pdf") ? 10 * 1024 * 1024 : MAX_IMPORT_FILE_BYTES;
    if (file.size > maxBytes) {
      setErrorMsg(`File exceeds the ${maxBytes / (1024 * 1024)} MB limit.`);
      return;
    }

    setUploadedFile(file);
    setLoading(true);
    setLoadingStageLabel(`Parsing & validating "${file.name}"...`);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (lowerName.endsWith(".pdf")) {
        const pdfRes = await fetch("/api/admin/students/import/pdf", {
          method: "POST",
          credentials: "include",
          body: formData,
        });
        const pdfJson = await pdfRes.json();
        if (!pdfRes.ok || !pdfJson.success) {
          setErrorMsg(pdfJson.error || "Failed to parse uploaded PDF.");
          return;
        }
        const pdfResults = (pdfJson.results || []).map((result: any, index: number) => {
          const row = result.row || {};
          const status = result.status === "valid"
            ? "VALID"
            : result.status === "skipped"
              ? "EXISTING_STUDENT"
              : "ERROR";
          return {
            rowNumber: index + 2,
            status,
            errors: result.issues || [],
            data: {
              rowNumber: index + 2,
              fullName: row.name || "",
              rollNumber: result.mapped?.rollNumber || row.rollNumber || "",
              admissionNumber: result.mapped?.admissionNumber || row.admissionNumber || row.sourceAdmission || "",
              phone: row.phone || undefined,
              dateOfBirth: result.mapped?.dateOfBirth || row.dateOfBirth || undefined,
              courseCode: row.course || undefined,
            },
            recommendedAction: status === "EXISTING_STUDENT" ? "SKIP" : status === "VALID" ? "CREATE" : "SKIP",
          };
        });
        setPdfRows(pdfJson.results?.map((result: any) => result.row).filter(Boolean) || []);
        setPdfInstitutionId(pdfJson.institution?.id || "");
        setFileName(pdfJson.institution?.name ? `${file.name}` : file.name);
        setFileType("PDF");
        setWorksheetCount(1);
        setWorksheetNames(["PDF Roster"]);
        setHeaders(["Name", "Roll Number", "Admission Number", "Phone", "Date of Birth", "Course"]);
        setMapping({});
        setValidationResults(pdfResults);
        syncDecisionsFromResults(pdfResults);
        setSummary({
          total: pdfResults.length,
          valid: pdfResults.filter((r: any) => r.status === "VALID").length,
          duplicatesInFile: 0,
          existingStudents: pdfResults.filter((r: any) => r.status === "EXISTING_STUDENT").length,
          errors: pdfResults.filter((r: any) => r.status === "ERROR").length,
        });
        setStep("map_preview");
        setHasUnsavedEdits(false);
        setEditingRowNumber(null);
        setPreviewFilter("ALL");
        return;
      }
      const res = await fetch("/api/admin/students/import/validate", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || "Failed to parse uploaded file.");
        return;
      }
      setFileName(json.data.fileName);
      setFileType(json.data.fileType);
      setHeaders(json.data.headers || []);
      setWorksheetCount(json.data.worksheetCount || 1);
      setWorksheetNames(json.data.worksheetNames || []);
      setMapping(json.data.mapping || {});
      const resultsList = json.data.results || [];
      setValidationResults(resultsList);
      syncDecisionsFromResults(resultsList);
      setHasUnsavedEdits(false);
      setEditingRowNumber(null);
      setPreviewFilter("ALL");
      setSubmittedForApproval(false);
      setApprovalBanner(null);
      setSummary(json.data.summary);
      setStep("map_preview");
    } catch (e: any) {
      setErrorMsg(e?.message || "Upload failed.");
    } finally {
      setLoading(false);
      setLoadingStageLabel("");
    }
  };

  const handleRevalidateMapping = async (nextMapping: Record<string, string>) => {
    setMapping(nextMapping);
    setLoading(true);
    setLoadingStageLabel("Re-validating column mapping...");
    setErrorMsg(null);
    if (!uploadedFile) {
      setErrorMsg("Please upload the source file again before changing its column mapping.");
      setLoading(false);
      setLoadingStageLabel("");
      return;
    }

    try {
      const formData = new FormData();
      formData.append("file", uploadedFile);
      formData.append("mapping", JSON.stringify(nextMapping));
      const res = await fetch("/api/admin/students/import/validate", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setFileName(json.data.fileName);
        setFileType(json.data.fileType);
        setHeaders(json.data.headers || []);
        const resultsList = json.data.results || [];
        setValidationResults(resultsList);
        syncDecisionsFromResults(resultsList);
        setHasUnsavedEdits(false);
        setEditingRowNumber(null);
        setSummary(json.data.summary);
      } else {
        setErrorMsg(json.error || "Validation failed.");
      }
    } catch (e: any) {
      setErrorMsg(e?.message || "Validation failed.");
    } finally {
      setLoading(false);
      setLoadingStageLabel("");
    }
  };

  const handleInlineFieldChange = (rowNumber: number, fieldKey: string, value: string) => {
    setValidationResults((prev) =>
      prev.map((row) =>
        row.rowNumber === rowNumber
          ? {
              ...row,
              data: {
                ...row.data,
                [fieldKey]: value,
              },
            }
          : row
      )
    );
    setHasUnsavedEdits(true);
  };

  const handleRevalidateInlineEdits = async () => {
    setLoading(true);
    setLoadingStageLabel("Re-validating edited rows against institution records...");
    setErrorMsg(null);
    try {
      const mappedRows = validationResults.map((r) => ({
        rowNumber: r.rowNumber,
        ...r.data,
      }));
      const res = await fetch("/api/admin/students/import/validate", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName,
          fileType,
          headers,
          mapping,
          mappedRows,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const resultsList = json.data.results || [];
        setValidationResults(resultsList);
        syncDecisionsFromResults(resultsList);
        setSummary(json.data.summary);
        setHasUnsavedEdits(false);
        setEditingRowNumber(null);
      } else {
        setErrorMsg(json.error || "Failed to re-validate edits.");
      }
    } catch (e: any) {
      setErrorMsg(e?.message || "Failed to re-validate edits.");
    } finally {
      setLoading(false);
      setLoadingStageLabel("");
    }
  };

  const handleConfirmDeleteRow = async () => {
    if (!deleteCandidate) return;

    const rowNumber = deleteCandidate.rowNumber;
    const remainingRows = validationResults
      .filter((row) => row.rowNumber !== rowNumber)
      .map((row) => ({ rowNumber: row.rowNumber, ...row.data }));

    setLoading(true);
    setLoadingStageLabel("Removing preview row and re-validating remaining students...");
    setErrorMsg(null);
    try {
      let resultsList: any[] = [];
      let nextSummary = { total: 0, valid: 0, duplicatesInFile: 0, existingStudents: 0, errors: 0 };

      if (remainingRows.length > 0) {
        const res = await fetch("/api/admin/students/import/validate", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileName, fileType, headers, mapping, mappedRows: remainingRows }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to re-validate remaining rows.");
        }
        resultsList = json.data.results || [];
        nextSummary = json.data.summary;
      }

      setValidationResults(resultsList);
      syncDecisionsFromResults(resultsList);
      setSummary(nextSummary);
      setHasUnsavedEdits(false);
      setEditingRowNumber(null);
      setDeleteCandidate(null);
    } catch (e: any) {
      setErrorMsg(e?.message || "Failed to remove and re-validate the selected row.");
    } finally {
      setLoading(false);
      setLoadingStageLabel("");
    }
  };

  const runBatches = async (
    rowsToImport: any[],
    existingJobId?: string,
    initialCounts?: { processed: number; total: number; succeeded: number; skipped: number; failed: number }
  ) => {
    setStep("progress");
    setErrorMsg(null);
    if (fileType === "PDF") {
      if (!pdfInstitutionId || pdfRows.length === 0) {
        setErrorMsg("Upload the PDF again before importing.");
        setStep("confirm");
        return;
      }
      setProgress({ processed: 0, total: pdfRows.length, succeeded: 0, skipped: 0, failed: 0 });
      try {
        const res = await fetch("/api/admin/students/import/pdf", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "import",
            expectedInstitutionId: pdfInstitutionId,
            rows: pdfRows,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "PDF import failed.");
        }
        const result = json.data;
        setProgress({
          processed: pdfRows.length,
          total: pdfRows.length,
          succeeded: result.submitted || 0,
          skipped: result.skipped || 0,
          failed: result.failed || 0,
        });
        setCompletionErrors([]);
        setStep("complete");
        loadHistory();
        return;
      } catch (error: any) {
        setErrorMsg(error?.message || "PDF import failed.");
        setStep("confirm");
        return;
      }
    }
    let currentJobId = existingJobId || jobId;

    if (!currentJobId) {
      const startRes = await fetch("/api/admin/students/import/execute", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          fileName,
          fileType,
          totalRows: rowsToImport.length,
        }),
      });
      const startJson = await startRes.json();
      if (!startRes.ok || !startJson.success) {
        setErrorMsg(startJson.error || "Failed to start import job.");
        setStep("confirm");
        return;
      }
      currentJobId = startJson.data.id;
      setJobId(currentJobId);
      try {
        localStorage.setItem(`sst_import_resume_${currentJobId}`, JSON.stringify(rowsToImport));
      } catch {
        // Ignore storage quota issues on very large files
      }
    }

    let processed = initialCounts?.processed || 0;
    let succeeded = initialCounts?.succeeded || 0;
    let skipped = initialCounts?.skipped || 0;
    let failed = initialCounts?.failed || 0;
    const total = initialCounts?.total || rowsToImport.length;
    const allErrors: any[] = [];
    setProgress({ processed, total, succeeded, skipped, failed });

    for (let i = 0; i < rowsToImport.length; i += BATCH_SIZE) {
      const chunk = rowsToImport.slice(i, i + BATCH_SIZE);
      let batchJson: any = null;
      let batchOk = false;
      let lastErr = "Batch request failed.";

      for (let attempt = 1; attempt <= MAX_BATCH_RETRIES; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), BATCH_TIMEOUT_MS);
        try {
          const batchRes = await fetch("/api/admin/students/import/execute", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              action: "batch",
              jobId: currentJobId,
              rows: chunk,
            }),
          });
          clearTimeout(timer);
          batchJson = await batchRes.json();
          if (batchRes.ok && batchJson.success) {
            batchOk = true;
            break;
          }
          lastErr = batchJson.error || `Batch HTTP ${batchRes.status}`;
          if (batchRes.status >= 400 && batchRes.status < 500) {
            break;
          }
        } catch (err: any) {
          clearTimeout(timer);
          lastErr = err?.name === "AbortError" ? "Request timed out." : err?.message || "Network error.";
        }
        if (attempt < MAX_BATCH_RETRIES) {
          await sleep(500 * Math.pow(2, attempt - 1));
        }
      }

      if (!batchOk) {
        await fetch("/api/admin/students/import/execute", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "pause", jobId: currentJobId }),
        }).catch(() => {});
        setErrorMsg(`${lastErr} Progress saved (${processed}/${total}). You can resume from Import History.`);
        setCompletionErrors(allErrors);
        loadHistory();
        return;
      }

      processed += batchJson.data.processed;
      succeeded += batchJson.data.succeeded;
      skipped += batchJson.data.skipped;
      failed += batchJson.data.failed;
      if (Array.isArray(batchJson.data.errors)) {
        allErrors.push(...batchJson.data.errors);
      }
      setProgress({ processed, total, succeeded, skipped, failed });
    }

    await fetch("/api/admin/students/import/execute", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "finalize", jobId: currentJobId }),
    });
    try {
      localStorage.removeItem(`sst_import_resume_${currentJobId}`);
    } catch {}

    setCompletionErrors(allErrors);
    setStep("complete");
    loadHistory();
  };

  const handleResumeJob = async (h: any) => {
    setErrorMsg(null);
    const res = await fetch("/api/admin/students/import/execute", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "resume", jobId: h.id }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setErrorMsg(json.error || "Unable to resume import job.");
      return;
    }

    let cachedRows: any[] | null = null;
    try {
      const raw = localStorage.getItem(`sst_import_resume_${h.id}`);
      if (raw) cachedRows = JSON.parse(raw);
    } catch {}

    if (!cachedRows || !Array.isArray(cachedRows)) {
      setErrorMsg(
        `Job ${h.id.slice(0, 8)} is ready to resume from row ${json.data.resumeFromIndex + 1}, but browser cache was cleared. Re-upload ${h.fileName} to safely skip already-imported students.`
      );
      router.push("/admin/students/import");
      return;
    }

    const remaining = cachedRows.slice(json.data.resumeFromIndex);
    setJobId(h.id);
    setFileName(h.fileName);
    setFileType(h.fileType);
    router.push("/admin/students/import");
    await runBatches(remaining, h.id, {
      processed: h.processedRows,
      total: h.totalRows,
      succeeded: h.successCount,
      skipped: h.skippedCount,
      failed: h.failedCount,
    });
  };

  const downloadErrorReportCsv = (errorsList: any[], name = "import-errors.csv") => {
    const sanitize = (v: unknown) => {
      const s = String(v ?? "");
      const safe = /^[\t\r ]*[=+\-@]/.test(s) || s.startsWith("\t") || s.startsWith("\r") ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = "rowNumber,rollNumber,admissionNumber,error\n";
    const body = errorsList
      .map((e) => `${Number(e.rowNumber) || 0},${sanitize(e.rollNumber)},${sanitize(e.admissionNumber)},${sanitize(e.error)}`)
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitForApproval = async (targetJobId: string) => {
    if (!targetJobId) return;
    setErrorMsg(null);
    setApprovalBanner(null);
    setSubmittingApproval(true);
    try {
      const res = await fetch("/api/admin/students/import/execute", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit_for_approval", jobId: targetJobId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || "Failed to submit import batch for approval.");
        return;
      }
      setSubmittedForApproval(true);
      setApprovalBanner(
        `Submitted ${json.data?.submittedCount ?? 0} record(s) to Institution Admin Approvals queue (${json.data?.pendingApprovalCount ?? 0} awaiting review).`
      );
      loadHistory();
    } catch (e: any) {
      setErrorMsg(e?.message || "Failed to submit batch for approval.");
    } finally {
      setSubmittingApproval(false);
    }
  };

  const actionableRowsData = useMemo(
    () =>
      validationResults
        .filter((r) => {
          const d = rowDecisions[r.rowNumber];
          return (r.status === "VALID" && d === "CREATE") || (r.status === "EXISTING_STUDENT" && d === "UPDATE");
        })
        .map((r) => ({ ...r.data, action: rowDecisions[r.rowNumber] })),
    [validationResults, rowDecisions]
  );

  const { selectedCreateCount, selectedUpdateCount } = useMemo(() => {
    let create = 0;
    let update = 0;
    for (const r of actionableRowsData) {
      if (r.action === "CREATE") create += 1;
      else if (r.action === "UPDATE") update += 1;
    }
    return { selectedCreateCount: create, selectedUpdateCount: update };
  }, [actionableRowsData]);

  const progressPct = progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : 0;

  const previewValidationErrors = useMemo(
    () =>
      validationResults
        .filter((r) => r.status === "ERROR" || r.status === "DUPLICATE_IN_FILE")
        .map((r) => ({
          rowNumber: r.rowNumber,
          rollNumber: r.data?.rollNumber || "",
          admissionNumber: r.data?.admissionNumber || "",
          error: Array.isArray(r.errors) ? r.errors.join("; ") : r.status,
        })),
    [validationResults]
  );

  const filteredPreviewResults = useMemo(
    () =>
      validationResults.filter((r) => {
        if (previewFilter === "ACTIONABLE") {
          const d = rowDecisions[r.rowNumber];
          return (r.status === "VALID" && d === "CREATE") || (r.status === "EXISTING_STUDENT" && d === "UPDATE");
        }
        if (previewFilter === "EXISTING") return r.status === "EXISTING_STUDENT";
        if (previewFilter === "ISSUES") return r.status === "ERROR" || r.status === "DUPLICATE_IN_FILE";
        return true;
      }),
    [validationResults, previewFilter, rowDecisions]
  );

  const activeStepIndex = WIZARD_STEPS.findIndex((s) => s.id === step);

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-8">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Bulk Student Import
            </h1>
            <Badge variant="neutral">Staging &amp; Review</Badge>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
            Upload PDF, CSV, XLSX or XLS rosters, validate identifiers and academic references, review create vs update decisions, and submit batches for Institution Admin approval.
          </p>
          <p className="text-xs text-amber-800">
            Rows containing fees, class names or separate SATS numbers need manual review; these fields cannot yet be saved by this spreadsheet workflow.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant={activeTab === "import" ? "primary" : "outline"}
            size="sm"
            onClick={() => router.push("/admin/students/import")}
          >
            <Upload className="w-3.5 h-3.5 mr-1.5" />
            Import Wizard
          </Button>
          <Button
            variant={activeTab === "history" ? "primary" : "outline"}
            size="sm"
            onClick={() => router.push("/admin/students/import?tab=history")}
          >
            <History className="w-3.5 h-3.5 mr-1.5" />
            Import History
          </Button>
        </div>
      </div>

      {/* Wizard Step Indicator */}
      {activeTab === "import" && (
        <nav
          aria-label="Bulk import workflow steps"
          className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-xs"
        >
          <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {WIZARD_STEPS.map((ws, idx) => {
              const isCurrent = ws.id === step;
              const isDone = idx < activeStepIndex || (step === "complete" && ws.id === "complete");
              return (
                <li
                  key={ws.id}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                    isCurrent
                      ? "bg-slate-900 text-white border-slate-900"
                      : isDone
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : "bg-slate-50 text-slate-500 border-slate-200"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                      isCurrent
                        ? "bg-white/20 text-white"
                        : isDone
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3" /> : ws.num}
                  </span>
                  <span className="truncate">{ws.label}</span>
                </li>
              );
            })}
          </ol>
        </nav>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 flex items-start gap-2.5 shadow-xs"
        >
          <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {approvalBanner && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-center justify-between gap-3 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{approvalBanner}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => router.push("/admin/approvals?tab=IMPORTED_STUDENTS")}>
            Open Approvals Queue
          </Button>
        </div>
      )}

      {activeTab === "history" ? (
        <Card className="shadow-xs border-slate-200">
          <CardHeader className="px-5 py-4 border-b border-slate-200 flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-slate-900">Import Batch History</CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                Audit trail of uploaded rosters, resume interrupted batches, download error CSVs, or submit completed drafts for approval.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={loadHistory} disabled={loadingHistory}>
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loadingHistory ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {history.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-sm font-medium text-slate-700">No bulk student import runs recorded yet</p>
                <p className="text-xs text-slate-500">Upload a CSV or Excel roster from the Import Wizard tab to begin.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">File</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Progress</th>
                      <th className="px-3 py-3">Rows</th>
                      <th className="px-3 py-3">Staged</th>
                      <th className="px-3 py-3">Skipped</th>
                      <th className="px-3 py-3">Failed</th>
                      <th className="px-3 py-3">Approval Queue</th>
                      <th className="px-3 py-3">Date</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {history.map((h) => {
                      const parsedErrs = h.errorReportJson
                        ? (() => {
                            try {
                              return JSON.parse(h.errorReportJson);
                            } catch {
                              return [];
                            }
                          })()
                        : [];
                      const pct = h.totalRows > 0 ? Math.min(100, Math.round((h.processedRows / h.totalRows) * 100)) : 0;
                      const canResume =
                        (h.status === "PAUSED" || h.status === "PROCESSING") &&
                        h.processedRows < h.totalRows &&
                        !h.completedAt;
                      const draftCount = h.approvalCounts?.draft ?? 0;
                      const approvalLabel = h.approvalSummaryStatus || "NOT_SUBMITTED";
                      return (
                        <tr key={h.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-medium text-slate-900">
                            <div>{h.fileName}</div>
                            <div className="text-[10px] text-slate-500">{h.fileType}</div>
                          </td>
                          <td className="px-3 py-3">
                            <Badge variant={h.status === "COMPLETED" ? "success" : h.status === "FAILED" ? "error" : "warning"}>
                              {h.status}
                            </Badge>
                          </td>
                          <td className="px-3 py-3 min-w-[96px]">
                            <div className="text-[10px] font-semibold text-slate-700 mb-1">{pct}%</div>
                            <div className="w-full bg-slate-200 rounded-full h-1.5">
                              <div className="bg-slate-800 h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                          </td>
                          <td className="px-3 py-3 text-slate-700">
                            {h.processedRows} / {h.totalRows}
                          </td>
                          <td className="px-3 py-3 text-emerald-700 font-semibold">{h.successCount}</td>
                          <td className="px-3 py-3 text-amber-700">{h.skippedCount}</td>
                          <td className="px-3 py-3 text-red-700">{h.failedCount}</td>
                          <td className="px-3 py-3">
                            <Badge
                              variant={
                                approvalLabel === "REVIEWED"
                                  ? "success"
                                  : approvalLabel === "PENDING_APPROVAL"
                                    ? "warning"
                                    : "neutral"
                              }
                            >
                              {approvalLabel}
                            </Badge>
                            {h.approvalCounts && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                Pending: {h.approvalCounts.pendingApproval} &bull; Approved: {h.approvalCounts.approved} &bull; Rejected:{" "}
                                {h.approvalCounts.rejected}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-slate-500 whitespace-nowrap">
                            {new Date(h.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                            {canResume && (
                              <Button variant="primary" size="sm" onClick={() => handleResumeJob(h)}>
                                Resume
                              </Button>
                            )}
                            {draftCount > 0 && h.completedAt && (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={submittingApproval}
                                onClick={() => handleSubmitForApproval(h.id)}
                              >
                                Submit for Approval
                              </Button>
                            )}
                            {parsedErrs.length > 0 && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => downloadErrorReportCsv(parsedErrs, `errors-${h.id.slice(0, 8)}.csv`)}
                              >
                                <Download className="w-3 h-3 mr-1" /> Errors CSV
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {step === "upload" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <Card className="lg:col-span-7 shadow-xs border-slate-200 flex flex-col h-full">
                <CardHeader className="px-5 py-4 border-b border-slate-200">
                  <CardTitle className="text-sm font-bold text-slate-900">
                    Step 1: Download Template &amp; Upload Student Roster
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 flex-1 flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Official Import Templates
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <a
                        href="/api/admin/students/import/template?format=csv"
                        className="flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400"
                      >
                        <div className="flex items-center gap-2.5">
                          <FileText className="w-4 h-4 text-slate-700 shrink-0" />
                          <div>
                            <div className="text-xs font-semibold text-slate-900">CSV Template</div>
                            <div className="text-[11px] text-slate-500">UTF-8 comma-separated roster</div>
                          </div>
                        </div>
                        <Download className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      </a>
                      <a
                        href="/api/admin/students/import/template?format=xlsx"
                        className="flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400"
                      >
                        <div className="flex items-center gap-2.5">
                          <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                          <div>
                            <div className="text-xs font-semibold text-slate-900">Excel (.xlsx) Template</div>
                            <div className="text-[11px] text-slate-500">Structured workbook with headers</div>
                          </div>
                        </div>
                        <Download className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      </a>
                    </div>
                  </div>

                  <div
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isDragging) setIsDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(false);
                      if (loading) return;
                      const f = e.dataTransfer.files?.[0];
                      if (f) handleFileUpload(f);
                    }}
                    className={`flex-1 min-h-[210px] flex flex-col items-center justify-center border-2 border-dashed rounded-xl p-6 text-center transition-all ${
                      isDragging
                        ? "border-slate-900 bg-slate-100"
                        : "border-slate-300 bg-slate-50/70"
                    }`}
                  >
                    {loading ? (
                      <RefreshCw className="w-8 h-8 mb-3 text-slate-700 animate-spin" />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-white border border-slate-200 flex items-center justify-center mb-3 shadow-xs">
                        <Upload className="w-5 h-5 text-slate-700" />
                      </div>
                    )}
                    <p className="text-sm font-semibold text-slate-900">
                      {loading
                        ? loadingStageLabel || "Parsing and validating spreadsheet..."
                        : isDragging
                          ? "Release file to start server-side validation"
                          : "Drag & drop your student roster here"}
                    </p>
                    <p className="text-xs text-slate-500 mt-1.5 max-w-md">
                      Supported formats: <strong className="text-slate-700">.csv</strong> and{" "}
                      <strong className="text-slate-700">.xlsx</strong>,{" "}
                      <strong className="text-slate-700">.xls</strong>, and{" "}
                      <strong className="text-slate-700">.pdf</strong>. Excel and CSV files support up to{" "}
                      {MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB and 10,000 rows; PDFs support up to 10 MB.
                      Macro-enabled files (.xlsm, .xlsb) are blocked.
                    </p>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.csv,.xlsx,.xls,application/pdf,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      aria-label="Choose a PDF, CSV, XLS or XLSX student roster file"
                      className="hidden"
                      disabled={loading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileUpload(f);
                        e.target.value = "";
                      }}
                    />

                    {uploadedFile && !loading ? (
                      <div
                        aria-live="polite"
                        className="mt-4 w-full max-w-md flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                        <div className="min-w-0 flex-1 text-left">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {uploadedFile.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {Math.max(1, Math.round(uploadedFile.size / 1024))} KB
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 rounded-md border border-slate-300 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setUploadedFile(null);
                              setFileName("");
                              setHeaders([]);
                              setValidationResults([]);
                              setErrorMsg(null);
                              setStep("upload");
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold text-rose-700 rounded-md border border-rose-200 hover:bg-rose-50 focus:outline-none focus:ring-2 focus:ring-rose-400"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      !loading && (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2"
                        >
                          <Upload className="w-4 h-4" />
                          Choose File
                        </button>
                      )
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-5 shadow-xs border-slate-200 flex flex-col h-full">
                <CardHeader className="px-5 py-4 border-b border-slate-200">
                  <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-slate-700" />
                    Import Validation &amp; Security Policy
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4 text-xs text-slate-600">
                  <div className="space-y-3">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">1. Mandatory Student Identifiers</div>
                      <p>
                        Every row requires <strong>fullName</strong>, <strong>rollNumber</strong>, and{" "}
                        <strong>admissionNumber</strong>. Rows missing mandatory identifiers are flagged for inline editing or skipped cleanly.
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">2. Explicit Missing-Value Policy</div>
                      <p>
                        Placeholders such as <code>TO BE UPDATED</code>, <code>NA</code>, <code>N/A</code>, <code>-</code>, and blank cells are never fabricated into fake emails or dates. Students without email can still be imported and flagged for manual completion before account activation.
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">3. Duplicate &amp; Profile Update Controls</div>
                      <p>
                        Institution-scoped checks detect file duplicates and existing student profiles. Matched records require explicit review before permitted profile fields update.
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">4. Staged Approval &amp; Credential Safety</div>
                      <p>
                        Batches stage in 75-row transactions without creating login credentials. Only an Institution Admin can approve imported records, link dormant accounts, and dispatch one-time password setup links.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {step === "map_preview" && (
            <Card className="shadow-xs border-slate-200">
              <CardHeader className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <CardTitle className="text-sm font-bold text-slate-900">
                    Step 2: Column Mapping, Inline Review &amp; Validation ({fileName})
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Verify mapped columns, correct invalid fields inline, and choose whether matched records update existing profiles.
                  </p>
                  {worksheetCount > 0 && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      {worksheetCount} worksheet(s) detected
                      {worksheetNames.length > 0 ? `: ${worksheetNames.join(", ")}` : ""}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setStep("upload")}>
                    Change File
                  </Button>
                  {previewValidationErrors.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => downloadErrorReportCsv(previewValidationErrors, `validation-issues-${fileName}.csv`)}
                    >
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                      Error CSV ({previewValidationErrors.length})
                    </Button>
                  )}
                  {hasUnsavedEdits && (
                    <Button variant="primary" size="sm" disabled={loading} onClick={handleRevalidateInlineEdits}>
                      <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
                      Re-validate Edits
                    </Button>
                  )}
                  {summary.existingStudents > 0 && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={loading}
                        onClick={() => {
                          const next = { ...rowDecisions };
                          for (const r of validationResults) {
                            if (r.status === "EXISTING_STUDENT") next[r.rowNumber] = "UPDATE";
                          }
                          setRowDecisions(next);
                        }}
                      >
                        Update All Matched ({summary.existingStudents})
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={loading}
                        onClick={() => {
                          const next = { ...rowDecisions };
                          for (const r of validationResults) {
                            if (r.status === "EXISTING_STUDENT") next[r.rowNumber] = "SKIP";
                          }
                          setRowDecisions(next);
                        }}
                      >
                        Skip All Matched
                      </Button>
                    </>
                  )}
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={actionableRowsData.length === 0 || loading || hasUnsavedEdits}
                    onClick={() => setStep("confirm")}
                  >
                    Continue ({actionableRowsData.length} Actionable) <ArrowRight className="w-3.5 h-3.5 ml-1" />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-5">
                {hasUnsavedEdits && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                      You edited cell values inline. Click <strong>Re-validate Edits</strong> before proceeding to confirm.
                    </span>
                    <Button variant="primary" size="sm" disabled={loading} onClick={handleRevalidateInlineEdits}>
                      Re-validate Now
                    </Button>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-medium text-slate-500 uppercase">Worksheets</div>
                    <div className="text-xl font-bold text-slate-900 mt-0.5">{worksheetCount || 1}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-medium text-slate-500 uppercase">Total Rows</div>
                    <div className="text-xl font-bold text-slate-900 mt-0.5">{summary.total}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <div className="text-[11px] font-medium text-emerald-700 uppercase">Valid New</div>
                    <div className="text-xl font-bold text-emerald-900 mt-0.5">{summary.valid}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                    <div className="text-[11px] font-medium text-amber-700 uppercase">Existing Matched</div>
                    <div className="text-xl font-bold text-amber-900 mt-0.5">{summary.existingStudents}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                    <div className="text-[11px] font-medium text-amber-700 uppercase">File Duplicates</div>
                    <div className="text-xl font-bold text-amber-900 mt-0.5">{summary.duplicatesInFile}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                    <div className="text-[11px] font-medium text-red-700 uppercase">Row Errors</div>
                    <div className="text-xl font-bold text-red-900 mt-0.5">{summary.errors}</div>
                  </div>
                </div>

                {/* Column Mapping Grid */}
                <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">Column Mapping</h3>
                    <span className="text-[11px] text-slate-500">
                      Changing any selector automatically re-validates against uploaded columns.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                    {TARGET_FIELDS.map((f) => (
                      <div key={f.key} className="text-xs">
                        <label
                          htmlFor={`map-${f.key}`}
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          {f.label} {f.required && <span className="text-red-600">*</span>}
                        </label>
                        <select
                          id={`map-${f.key}`}
                          className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-slate-400"
                          value={mapping[f.key] || ""}
                          disabled={loading || !uploadedFile}
                          onChange={(e) => handleRevalidateMapping({ ...mapping, [f.key]: e.target.value })}
                        >
                          <option value="">-- Unmapped --</option>
                          {headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Filter Tabs for Preview */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "ALL", label: `All Rows (${validationResults.length})` },
                        { id: "ACTIONABLE", label: `Actionable (${actionableRowsData.length})` },
                        { id: "EXISTING", label: `Existing Matches (${summary.existingStudents})` },
                        { id: "ISSUES", label: `Issues (${summary.errors + summary.duplicatesInFile})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPreviewFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                          previewFilter === tab.id
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Showing {Math.min(100, filteredPreviewResults.length)} of {filteredPreviewResults.length} matching row(s)
                  </span>
                </div>

                {/* Preview Table with Inline Correction */}
                <div className="overflow-x-auto max-h-[420px] border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 sticky top-0 z-10 border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Row</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5">Decision</th>
                        <th className="p-2.5">Student Name &amp; Contact</th>
                        <th className="p-2.5">Identifiers</th>
                        <th className="p-2.5">Academic</th>
                        <th className="p-2.5">Existing Match &amp; Diagnostics</th>
                        <th className="p-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredPreviewResults.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-6 text-center text-slate-500">
                            No rows match the selected preview filter.
                          </td>
                        </tr>
                      ) : (
                        filteredPreviewResults.slice(0, 100).map((r) => {
                          const decision = rowDecisions[r.rowNumber] || "SKIP";
                          const isEditing = editingRowNumber === r.rowNumber;
                          const missingRequired: string[] = [];
                          if (!r.data?.fullName) missingRequired.push("fullName");
                          if (!r.data?.rollNumber) missingRequired.push("rollNumber");
                          if (!r.data?.admissionNumber) missingRequired.push("admissionNumber");

                          return (
                            <React.Fragment key={r.rowNumber}>
                              <tr className={isEditing ? "bg-slate-50" : "hover:bg-slate-50/60"}>
                                <td className="p-2.5 text-slate-500 font-mono">{r.rowNumber}</td>
                                <td className="p-2.5">
                                  <Badge
                                    variant={
                                      r.status === "VALID" ? "success" : r.status === "ERROR" ? "error" : "warning"
                                    }
                                  >
                                    {r.status}
                                  </Badge>
                                </td>
                                <td className="p-2.5">
                                  {r.status === "VALID" ? (
                                    <select
                                      aria-label={`Action for row ${r.rowNumber}`}
                                      className="h-8 border border-slate-300 rounded-md px-2 text-xs bg-white"
                                      value={decision}
                                      onChange={(e) =>
                                        setRowDecisions({
                                          ...rowDecisions,
                                          [r.rowNumber]: e.target.value as "CREATE" | "SKIP",
                                        })
                                      }
                                    >
                                      <option value="CREATE">Create New</option>
                                      <option value="SKIP">Skip Row</option>
                                    </select>
                                  ) : r.status === "EXISTING_STUDENT" ? (
                                    <select
                                      aria-label={`Action for row ${r.rowNumber}`}
                                      className="h-8 border border-slate-300 rounded-md px-2 text-xs bg-white"
                                      value={decision}
                                      onChange={(e) =>
                                        setRowDecisions({
                                          ...rowDecisions,
                                          [r.rowNumber]: e.target.value as "UPDATE" | "SKIP",
                                        })
                                      }
                                    >
                                      <option value="UPDATE">Update Profile</option>
                                      <option value="SKIP">Skip Row</option>
                                    </select>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">Skip ({r.status})</span>
                                  )}
                                </td>
                                <td className="p-2.5">
                                  <div className="font-semibold text-slate-900">
                                    {r.data.fullName || <span className="text-red-600 italic">Missing fullName</span>}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {r.data.email || "No email (manual completion later)"}{" "}
                                    {r.data.phone ? `• ${r.data.phone}` : ""}
                                  </div>
                                </td>
                                <td className="p-2.5 text-[11px] text-slate-700">
                                  <div>
                                    Roll:{" "}
                                    {r.data.rollNumber || <span className="text-red-600 font-semibold">Missing</span>}
                                  </div>
                                  <div>
                                    Adm:{" "}
                                    {r.data.admissionNumber || (
                                      <span className="text-red-600 font-semibold">Missing</span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-2.5 text-[11px] text-slate-600">
                                  <div>
                                    {r.data.courseCode || "—"} {r.data.department ? `(${r.data.department})` : ""}
                                  </div>
                                  <div>
                                    {r.data.academicYear || "—"}
                                    {r.data.batch ? ` • ${r.data.batch}` : ""}
                                  </div>
                                  {r.data.className && <div>Class: {r.data.className}</div>}
                                  {r.feeReconciliation && (
                                    <div className="mt-1 text-amber-800">
                                      Fee: {r.data.feeTotal || "not supplied"}; historical paid: {r.data.feePaid || "not supplied"};
                                      supplied balance: {r.data.feeBalance || "not supplied"}; calculated:{" "}
                                      {r.feeReconciliation.calculatedBalance === null
                                        ? "unknown"
                                        : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(r.feeReconciliation.calculatedBalance))}
                                    </div>
                                  )}
                                </td>
                                <td className="p-2.5 text-xs max-w-xs">
                                  {missingRequired.length > 0 && (
                                    <div className="text-[11px] font-semibold text-red-700 mb-0.5">
                                      Missing mandatory: {missingRequired.join(", ")}
                                    </div>
                                  )}
                                  {r.existingStudent ? (
                                    <div className="space-y-0.5">
                                      <span className="text-amber-800 font-medium block">
                                        Matched: {r.existingStudent.fullName} ({r.existingStudent.matchedBy})
                                      </span>
                                      <span className="text-slate-600 block">
                                        {r.existingStudent.changedFields?.length
                                          ? `Updates: ${r.existingStudent.changedFields.join(", ")}`
                                          : "No permitted profile differences detected."}
                                      </span>
                                    </div>
                                  ) : r.errors?.length ? (
                                    <span className="text-red-600">{r.errors.join(" ")}</span>
                                  ) : (
                                    <span className="text-emerald-700 flex items-center gap-1">
                                      <Sparkles className="w-3 h-3" /> Ready for staged import
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      aria-label={`Edit row ${r.rowNumber}`}
                                      onClick={() => setEditingRowNumber(isEditing ? null : r.rowNumber)}
                                    >
                                      <Pencil className="w-3 h-3 mr-1" />
                                      {isEditing ? "Close" : "Edit"}
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      aria-label={`Delete row ${r.rowNumber}`}
                                      className="border-red-200 text-red-700 hover:bg-red-50"
                                      disabled={loading}
                                      onClick={() => setDeleteCandidate(r)}
                                    >
                                      <Trash2 className="w-3 h-3 mr-1" />
                                      Delete
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                              {isEditing && (
                                <tr className="bg-slate-50/90">
                                  <td colSpan={8} className="p-3 border-t border-slate-200">
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                                      {EDITABLE_INLINE_FIELDS.map((ef) => (
                                        <div key={ef.key}>
                                          <label
                                            htmlFor={`edit-${r.rowNumber}-${ef.key}`}
                                            className="block text-[10px] font-semibold text-slate-600 uppercase mb-1"
                                          >
                                            {ef.label}
                                          </label>
                                          <input
                                            id={`edit-${r.rowNumber}-${ef.key}`}
                                            type="text"
                                            value={r.data?.[ef.key] ?? ""}
                                            placeholder={ef.placeholder}
                                            onChange={(e) =>
                                              handleInlineFieldChange(r.rowNumber, ef.key, e.target.value)
                                            }
                                            className="w-full h-8 px-2 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-slate-400"
                                          />
                                        </div>
                                      ))}
                                    </div>
                                    <div className="mt-2.5 flex items-center justify-end gap-2">
                                      <Button
                                        variant="primary"
                                        size="sm"
                                        disabled={loading}
                                        onClick={handleRevalidateInlineEdits}
                                      >
                                        Save &amp; Re-validate Row
                                      </Button>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {step === "confirm" && (
            <Card className="shadow-xs border-slate-200">
              <CardHeader className="px-5 py-4 border-b border-slate-200">
                <CardTitle className="text-sm font-bold text-slate-900">
                  Step 3: Confirm Staged Student Import Batch
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6 space-y-5 text-xs sm:text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500 uppercase font-semibold">Actionable Rows</div>
                    <div className="text-xl font-bold text-slate-900 mt-1">{actionableRowsData.length}</div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200">
                    <div className="text-[11px] text-emerald-700 uppercase font-semibold">New Registrations</div>
                    <div className="text-xl font-bold text-emerald-900 mt-1">{selectedCreateCount}</div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200">
                    <div className="text-[11px] text-amber-700 uppercase font-semibold">Permitted Profile Updates</div>
                    <div className="text-xl font-bold text-amber-900 mt-1">{selectedUpdateCount}</div>
                  </div>

                </div>
                <p className="text-slate-600 text-xs leading-relaxed">
                  Records from <strong>{fileName}</strong> will be staged in transactional batches of {BATCH_SIZE}. Existing credentials are never overwritten, and no activation emails are sent until an Institution Admin explicitly approves the submitted batch.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setStep("map_preview")}>
                    Back to Review
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => runBatches(actionableRowsData)}>
                    Start Staged Import ({actionableRowsData.length} Students)
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {step === "progress" && (
            <Card className="shadow-xs border-slate-200">
              <CardHeader className="px-5 py-4 border-b border-slate-200">
                <CardTitle className="text-sm font-bold text-slate-900">
                  Step 4: Processing Student Import Batches...
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6 space-y-4">
                <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="bg-slate-900 h-3 transition-all" style={{ width: `${progressPct}%` }} />
                </div>
                <p className="text-xs sm:text-sm text-slate-700">
                  Processed <strong>{progress.processed}</strong> of <strong>{progress.total}</strong> rows ({progressPct}%) &mdash; Staged:{" "}
                  <strong className="text-emerald-700">{progress.succeeded}</strong>, Skipped:{" "}
                  <strong className="text-amber-700">{progress.skipped}</strong>, Failed:{" "}
                  <strong className="text-red-700">{progress.failed}</strong>
                </p>
              </CardContent>
            </Card>
          )}

          {step === "complete" && (
            <Card className="shadow-xs border-slate-200">
              <CardHeader className="px-5 py-4 border-b border-slate-200">
                <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Step 5: Import Completion &amp; Approval Handoff
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6 space-y-5 text-xs sm:text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200">
                    <div className="text-[11px] font-semibold uppercase text-emerald-700">Staged / Imported</div>
                    <div className="text-xl font-bold text-emerald-900 mt-1">{progress.succeeded}</div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200">
                    <div className="text-[11px] font-semibold uppercase text-amber-700">Skipped</div>
                    <div className="text-xl font-bold text-amber-900 mt-1">{progress.skipped}</div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-red-50 border border-red-200">
                    <div className="text-[11px] font-semibold uppercase text-red-700">Failed</div>
                    <div className="text-xl font-bold text-red-900 mt-1">{progress.failed}</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {jobId && progress.succeeded > 0 && !submittedForApproval && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={submittingApproval}
                      onClick={() => handleSubmitForApproval(jobId)}
                    >
                      {submittingApproval ? "Submitting Batch..." : "Submit Batch for Approval"}
                    </Button>
                  )}
                  {completionErrors.length > 0 && (
                    <Button variant="outline" size="sm" onClick={() => downloadErrorReportCsv(completionErrors)}>
                      <Download className="w-3.5 h-3.5 mr-1.5" /> Download Error Report CSV
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => router.push("/admin/students/import?tab=history")}>
                    View Import History
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => router.push("/admin/students")}>
                    Go to Students Directory
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
      <Dialog
        open={deleteCandidate !== null}
        onOpenChange={(open) => {
          if (!open && !loading) setDeleteCandidate(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this import row?</DialogTitle>
            <DialogDescription>
              {deleteCandidate
                ? `Remove row ${deleteCandidate.rowNumber}${deleteCandidate.data?.fullName ? ` (${deleteCandidate.data.fullName})` : ""} from this preview? Remaining rows will be re-validated. No existing student record will be deleted.`
                : "Remove this row from the import preview?"}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={loading} onClick={() => setDeleteCandidate(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className="bg-red-600 hover:bg-red-700"
              disabled={loading}
              onClick={handleConfirmDeleteRow}
            >
              {loading ? "Re-validating..." : "Delete row"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function BulkStudentImportPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-slate-500">Loading Bulk Student Import...</div>}>
      <BulkStudentImportContent />
    </Suspense>
  );
}
