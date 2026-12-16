"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Award, FileCheck, Plus, Printer } from "lucide-react";

function openCertificatePrintView(cert: any) {
  let snapshot: any = {};
  try {
    snapshot = JSON.parse(cert.contentSnapshot || "{}");
  } catch {}
  const escapeHtml = (s: string) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(cert.title)} - ${escapeHtml(cert.certificateNumber)}</title>
  <style>
    body { font-family: Georgia, serif; padding: 40px; color: #0f172a; }
    .frame { border: 3px double #123B5A; padding: 36px; border-radius: 8px; max-width: 760px; margin: 0 auto; }
    h1 { color: #123B5A; text-align: center; margin-bottom: 6px; font-size: 24px; }
    .sub { text-align: center; color: #475569; font-size: 13px; margin-bottom: 28px; }
    .meta { display: flex; justify-content: space-between; font-size: 12px; color: #475569; margin-bottom: 24px; border-bottom: 1px solid #cbd5e1; padding-bottom: 10px; }
    .body { font-size: 15px; line-height: 1.75; margin-bottom: 36px; }
    .footer { display: flex; justify-content: space-between; font-size: 12px; color: #475569; border-top: 1px solid #cbd5e1; padding-top: 16px; }
    @media print { button { display: none; } body { padding: 12px; } }
  </style>
</head>
<body>
  <div style="text-align:right;max-width:760px;margin:0 auto 12px auto;">
    <button onclick="window.print()" style="padding:8px 14px;background:#123B5A;color:#fff;border:none;border-radius:6px;cursor:pointer;font-family:Arial,sans-serif;font-weight:bold;">Print / Save PDF</button>
  </div>
  <div class="frame">
    <h1>${escapeHtml(cert.title)}</h1>
    <div class="sub">Official Institutional Record • Serial No: ${escapeHtml(cert.certificateNumber || cert.id)}</div>
    <div class="meta">
      <span><strong>Issued Date:</strong> ${new Date(cert.issuedAt).toLocaleDateString()}</span>
      <span><strong>Verification Code:</strong> ${escapeHtml(cert.verificationCode)}</span>
    </div>
    <div class="body">
      <p>This is to certify that <strong>${escapeHtml(snapshot.studentName || "Student")}</strong>
      ${snapshot.admissionNumber ? ` (Admission No: <strong>${escapeHtml(snapshot.admissionNumber)}</strong>)` : ""}
      ${snapshot.rollNumber ? ` • Roll No: <strong>${escapeHtml(snapshot.rollNumber)}</strong>` : ""}
      has been issued this official <strong>${escapeHtml(cert.title)}</strong> (${escapeHtml(cert.certificateType)}).</p>
      ${snapshot.reason ? `<p><strong>Remarks / Reason:</strong> ${escapeHtml(snapshot.reason)}</p>` : ""}
    </div>
    <div class="footer">
      <span>Status: ${escapeHtml(cert.status)}</span>
      <span>Authorized Signatory</span>
    </div>
  </div>
</body>
</html>`;

  const win = window.open("", "_blank", "width=900,height=700");
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}

export default function StudentCertificatesPage() {
  const [issued, setIssued] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [templateId, setTemplateId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/student/certificates");
      const json = await res.json();
      if (json.success && json.data) {
        setIssued(json.data.issued || []);
        setApplications(json.data.applications || []);
        const tmpls = json.data.templates || [];
        setTemplates(tmpls);
        if (tmpls.length > 0) {
          setTemplateId((prev) => prev || tmpls[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateId || !purpose.trim()) return;
    try {
      setSubmitting(true);
      setMessage(null);
      const res = await fetch("/api/student/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId, purpose }),
      });
      const json = await res.json();
      if (!json.success) {
        setMessage({ type: "error", text: json.error || "Failed to submit certificate request." });
        return;
      }
      setMessage({ type: "success", text: json.message || "Request submitted." });
      setPurpose("");
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Certificates & Official Downloads">
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold text-[#64748B]">Loading your certificates...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {message && (
            <div
              className={`p-3 rounded-lg text-xs font-semibold border ${
                message.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-800"
              }`}
            >
              {message.text}
            </div>
          )}

          {/* Issued Certificates */}
          <Card title={`Issued Certificates (${issued.length})`}>
            {issued.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center">
                No certificates have been issued to your profile yet.
              </p>
            ) : (
              <div className="space-y-3">
                {issued.map((c) => (
                  <div
                    key={c.id}
                    className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-2.5 rounded-lg bg-white border border-[#E2E8F0] text-[#F5A000]">
                        <Award className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-[#123B5A]">{c.title}</h4>
                          <Badge variant="success" size="sm">
                            {c.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-[#475569] mt-0.5">
                          Cert No: <span className="font-mono font-semibold">{c.certificateNumber || "Issued"}</span> •
                          Verification: <span className="font-mono">{c.verificationCode}</span>
                        </p>
                        <p className="text-[11px] text-[#64748B] mt-0.5">
                          Issued on {new Date(c.issuedAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => openCertificatePrintView(c)}
                      icon={<Printer className="w-3.5 h-3.5" />}
                    >
                      Print / Save PDF
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Apply for Certificate */}
          {templates.length > 0 && (
            <Card title="Request Official Certificate (Bonafide / Study / Conduct)">
              <form onSubmit={handleApply} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                    Certificate Type
                  </label>
                  <select
                    value={templateId}
                    onChange={(e) => setTemplateId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.type})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                    Purpose / Reason *
                  </label>
                  <input
                    type="text"
                    required
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                    placeholder="e.g., Passport / Scholarship / Bank account"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#CBD5E1] bg-white"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={submitting || !purpose.trim()}
                  icon={<Plus className="w-3.5 h-3.5" />}
                >
                  {submitting ? "Submitting..." : "Submit Request"}
                </Button>
              </form>
            </Card>
          )}

          {/* Application Status */}
          <Card title={`Certificate Applications (${applications.length})`}>
            {applications.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">No certificate requests submitted.</p>
            ) : (
              <div className="space-y-2">
                {applications.map((app) => (
                  <div
                    key={app.id}
                    className="p-3 rounded-lg border border-[#E2E8F0] flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <FileCheck className="w-4 h-4 text-[#14B8A6]" />
                        <span className="font-bold text-[#1E293B]">
                          {app.template?.name || "Certificate"} ({app.applicationNumber})
                        </span>
                      </div>
                      <p className="text-[#64748B] mt-0.5">{app.purpose}</p>
                    </div>
                    <Badge
                      variant={
                        app.status === "APPROVED" || app.status === "ISSUED"
                          ? "success"
                          : app.status === "REJECTED"
                          ? "error"
                          : "warning"
                      }
                      size="sm"
                    >
                      {app.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </PortalLayout>
  );
}
