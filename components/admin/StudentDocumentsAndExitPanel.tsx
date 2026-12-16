"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import { CheckCircle2, FileText, Trash2, Upload, XCircle } from "lucide-react";

interface StudentDocRecord {
  id: string;
  documentType: string;
  title: string;
  fileUrl: string;
  verificationStatus: string;
  expiryDate?: string | null;
  reminderDate?: string | null;
  remarks?: string | null;
  uploadedAt: string;
}

export function StudentDocumentsPanel({ studentId }: { studentId: string }) {
  const [docs, setDocs] = useState<StudentDocRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [documentType, setDocumentType] = useState("BIRTH_CERTIFICATE");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [expiryDate, setExpiryDate] = useState("");
  const [reminderDate, setReminderDate] = useState("");

  const loadDocs = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/documents`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load student documents.");
      }
      setDocs(Array.isArray(json.data) ? json.data : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load student documents.");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim()) {
      setError("Document title and file are required.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "documents");
      const upRes = await fetch("/api/shared/files", { method: "POST", body: fd });
      const upJson = await upRes.json();
      if (!upRes.ok || !upJson.success) {
        throw new Error(upJson.error || "File upload failed.");
      }

      const res = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/documents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType,
          title: title.trim(),
          fileUrl: upJson.data.fileUrl,
          fileSize: upJson.data.fileSizeBytes,
          expiryDate: expiryDate || undefined,
          reminderDate: reminderDate || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save document metadata.");
      }
      setTitle("");
      setFile(null);
      setExpiryDate("");
      setReminderDate("");
      await loadDocs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to upload document.");
    } finally {
      setUploading(false);
    }
  };

  const handleVerify = async (docId: string, status: "VERIFIED" | "REJECTED") => {
    try {
      const res = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/documents`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: docId, verificationStatus: status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update verification status.");
      }
      await loadDocs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update verification status.");
    }
  };

  const handleDelete = async (docId: string) => {
    try {
      const res = await fetch(
        `/api/admin/students/${encodeURIComponent(studentId)}/documents?documentId=${encodeURIComponent(docId)}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to delete document.");
      }
      await loadDocs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete document.");
    }
  };

  return (
    <div className="space-y-4">
      {error && <Alert variant="error">{error}</Alert>}

      <form onSubmit={handleUpload} className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Document Type
            </label>
            <select
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value)}
              className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="BIRTH_CERTIFICATE">Birth Certificate</option>
              <option value="TRANSFER_CERTIFICATE">Transfer Certificate (TC)</option>
              <option value="MARKSHEET">Previous Marksheet</option>
              <option value="ADDRESS_PROOF">Address Proof</option>
              <option value="AADHAAR">National / Aadhaar ID</option>
              <option value="PASSPORT">Passport / Visa</option>
              <option value="MEDICAL">Medical / Fitness Record</option>
            </select>
          </div>
          <Input
            label="Document Title *"
            placeholder="e.g. Birth Certificate"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Input
            label="Expiry Date (Optional)"
            type="date"
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
          />
          <Input
            label="Reminder Date (Optional)"
            type="date"
            value={reminderDate}
            onChange={(e) => setReminderDate(e.target.value)}
          />
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <input
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="text-xs text-slate-600"
          />
          <Button
            type="submit"
            size="sm"
            variant="primary"
            disabled={uploading}
            leftIcon={<Upload className="w-3.5 h-3.5" />}
          >
            {uploading ? "Uploading..." : "Upload Document"}
          </Button>
        </div>
      </form>

      {loading ? (
        <p className="text-xs text-slate-500">Loading documents...</p>
      ) : docs.length === 0 ? (
        <p className="text-xs text-slate-500">No documents uploaded for this student yet.</p>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {docs.map((doc) => (
            <div key={doc.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <a
                  href={doc.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#123B5A] hover:underline flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{doc.title}</span>
                </a>
                <p className="text-[11px] text-slate-500">
                  {doc.documentType.replace(/_/g, " ")}
                  {doc.expiryDate ? ` • Expires: ${String(doc.expiryDate).slice(0, 10)}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Badge
                  variant={
                    doc.verificationStatus === "VERIFIED"
                      ? "success"
                      : doc.verificationStatus === "REJECTED"
                        ? "error"
                        : "warning"
                  }
                  size="sm"
                >
                  {doc.verificationStatus}
                </Badge>
                <button
                  type="button"
                  onClick={() => void handleVerify(doc.id, "VERIFIED")}
                  title="Verify Document"
                  className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleVerify(doc.id, "REJECTED")}
                  title="Reject Document"
                  className="p-1 text-amber-600 hover:bg-amber-50 rounded cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(doc.id)}
                  title="Delete Document"
                  className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function StudentWithdrawalModal({
  isOpen,
  onClose,
  student,
  onCompleted,
}: {
  isOpen: boolean;
  onClose: () => void;
  student: { id: string; fullName: string; admissionNumber: string } | null;
  onCompleted: () => void;
}) {
  const [clearance, setClearance] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [targetStatus, setTargetStatus] = useState<"TRANSFERRED" | "WITHDRAWN" | "GRADUATED">(
    "TRANSFERRED"
  );
  const [reason, setReason] = useState("");
  const [issueTransferCertificate, setIssueTransferCertificate] = useState(true);
  const [releaseAllocations, setReleaseAllocations] = useState(true);
  const [forceClearanceOverride, setForceClearanceOverride] = useState(false);
  const [clearanceRemarks, setClearanceRemarks] = useState("");
  const [exitResult, setExitResult] = useState<{
    message: string;
    targetStatus: string;
    certificateNumber?: string | null;
    verificationCode?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !student) return;
    setExitResult(null);
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(
          `/api/admin/students/${encodeURIComponent(student.id)}/withdrawal`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (active && res.ok && json.success) {
          setClearance(json.data);
        } else if (active && !res.ok) {
          setError(json.error || "Failed to load clearance status.");
        }
      } catch (err: unknown) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load clearance.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isOpen, student]);

  const handleSubmit = async () => {
    if (!student) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/students/${encodeURIComponent(student.id)}/withdrawal`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetStatus,
            reason,
            issueTransferCertificate,
            releaseAllocations,
            forceClearanceOverride,
            clearanceRemarks,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to complete withdrawal/transfer.");
      }
      setExitResult({
        message: json.message || "Student exit workflow completed.",
        targetStatus,
        certificateNumber: json.data?.issuedCertificate?.certificateNumber || null,
        verificationCode: json.data?.issuedCertificate?.verificationCode || null,
      });
      onCompleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to complete withdrawal/transfer.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={student ? `Transfer / Withdrawal: ${student.fullName}` : "Student Exit Workflow"}
      description="Verify fee, library, hostel, and transport clearance before updating student lifecycle status."
      maxWidth="lg"
      footer={
        exitResult ? (
          <Button variant="primary" size="sm" onClick={onClose}>
            Done &amp; Close
          </Button>
        ) : (
          <>
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleSubmit()} disabled={submitting || loading}>
              {submitting ? "Processing..." : "Confirm Exit & Archive"}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4 text-xs">
        {error && <Alert variant="error">{error}</Alert>}
        {exitResult && (
          <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 space-y-2 text-emerald-900">
            <p className="font-bold text-sm">{exitResult.message}</p>
            <p>
              New Status: <Badge variant="info">{exitResult.targetStatus}</Badge>
            </p>
            {exitResult.certificateNumber && (
              <div className="pt-1 space-y-1">
                <p>
                  Transfer Certificate Number:{" "}
                  <span className="font-mono font-bold text-[#123B5A]">{exitResult.certificateNumber}</span>
                </p>
                {exitResult.verificationCode && (
                  <p>
                    Verification Code:{" "}
                    <span className="font-mono font-semibold">{exitResult.verificationCode}</span>
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {loading ? (
          <p className="text-slate-500 py-4">Checking institutional dues &amp; facility allocations...</p>
        ) : clearance ? (
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#123B5A]">Dues &amp; Facility Clearance Checklist</span>
              <Badge variant={clearance.cleared ? "success" : "warning"}>
                {clearance.cleared ? "All Cleared" : "Items Pending"}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                Pending Fees:{" "}
                <strong>₹{clearance.blockers.pendingFeeAmount.toLocaleString()}</strong>
              </div>
              <div>
                Active Library Books: <strong>{clearance.blockers.activeLibraryBooks}</strong>
              </div>
              <div>
                Hostel Room:{" "}
                <strong>
                  {clearance.blockers.activeHostelAllocation
                    ? `${clearance.blockers.activeHostelAllocation.blockName} ${clearance.blockers.activeHostelAllocation.roomNumber}`
                    : "None"}
                </strong>
              </div>
              <div>
                Transport Route:{" "}
                <strong>
                  {clearance.blockers.activeTransportAllocation
                    ? clearance.blockers.activeTransportAllocation.routeNumber
                    : "None"}
                </strong>
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Target Lifecycle Status
            </label>
            <select
              value={targetStatus}
              onChange={(e) => setTargetStatus(e.target.value as any)}
              className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="TRANSFERRED">Transferred (TC Issued)</option>
              <option value="WITHDRAWN">Withdrawn</option>
              <option value="GRADUATED">Graduated / Alumni</option>
            </select>
          </div>
          <Input
            label="Reason / Remarks"
            placeholder="e.g. Parent relocation / Completed Grade 12"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={releaseAllocations}
              onChange={(e) => setReleaseAllocations(e.target.checked)}
            />
            <span>Automatically vacate active Hostel bed &amp; Transport pass</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={issueTransferCertificate}
              onChange={(e) => setIssueTransferCertificate(e.target.checked)}
            />
            <span>Issue Transfer / Leaving Certificate immediately</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer text-amber-800">
            <input
              type="checkbox"
              checked={forceClearanceOverride}
              onChange={(e) => setForceClearanceOverride(e.target.checked)}
            />
            <span>Override pending dues clearance (requires audit remarks)</span>
          </label>
          {forceClearanceOverride && (
            <Input
              label="Clearance Override Remarks *"
              placeholder="e.g. Principal approved fee write-off / settlement deferred"
              value={clearanceRemarks}
              onChange={(e) => setClearanceRemarks(e.target.value)}
              required
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
