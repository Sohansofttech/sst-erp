"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Award, Briefcase, CheckCircle2, FileText, GraduationCap, Plus, Users } from "lucide-react";
import { Badge } from "@/components/shared/Badge";
import { Card } from "@/components/shared/Card";
import { Button } from "@/components/shared/Button";

const SERVICE_CERTIFICATE_OPTIONS = [
  { value: "EXPERIENCE", label: "Experience Certificate" },
  { value: "EMPLOYMENT_VERIFICATION", label: "Employment Verification Letter" },
  { value: "SERVICE", label: "Service Certificate" },
  { value: "NOC", label: "No Objection Certificate (NOC)" },
  { value: "CHARACTER", label: "Character / Conduct Certificate" },
  { value: "SALARY_CERTIFICATE", label: "Salary / Emoluments Certificate" },
  { value: "OTHER", label: "Other Official Faculty Certificate" },
] as const;

export function TeacherCertificatesClient() {
  const [loading, setLoading] = useState(true);
  const [students, setStudents] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [studentRequests, setStudentRequests] = useState<any[]>([]);
  const [serviceRequests, setServiceRequests] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<"student" | "self">("student");

  const [studentId, setStudentId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [studentPurpose, setStudentPurpose] = useState("");
  const [studentRemarks, setStudentRemarks] = useState("");

  const [serviceCertType, setServiceCertType] = useState<string>("EXPERIENCE");
  const [serviceTitle, setServiceTitle] = useState("");
  const [servicePurpose, setServicePurpose] = useState("");
  const [serviceRemarks, setServiceRemarks] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/teacher/certificates", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.data) {
        const sList = json.data.students || [];
        const tList = json.data.templates || [];
        setStudents(sList);
        setTemplates(tList);
        setStudentRequests(json.data.studentRequests || []);
        setServiceRequests(json.data.serviceRequests || []);
        if (sList.length > 0) setStudentId((prev) => prev || sList[0].id);
        if (tList.length > 0) setTemplateId((prev) => prev || tList[0].id);
      } else {
        setFeedback({
          type: "error",
          text: json?.error || "Unable to load certificate workflows.",
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSubmitStudentRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !templateId || !studentPurpose.trim()) return;
    try {
      setSubmitting(true);
      setFeedback(null);
      const res = await fetch("/api/teacher/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "STUDENT_REQUEST",
          studentId,
          templateId,
          purpose: studentPurpose.trim(),
          remarks: studentRemarks.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setFeedback({ type: "error", text: json?.error || "Failed to submit student request." });
        return;
      }
      setFeedback({ type: "success", text: json.message || "Student certificate request submitted." });
      setStudentPurpose("");
      setStudentRemarks("");
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitServiceRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceCertType || !servicePurpose.trim()) return;
    try {
      setSubmitting(true);
      setFeedback(null);
      const res = await fetch("/api/teacher/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "SELF_SERVICE",
          certificateType: serviceCertType,
          title: serviceTitle.trim() || undefined,
          purpose: servicePurpose.trim(),
          remarks: serviceRemarks.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setFeedback({ type: "error", text: json?.error || "Failed to submit faculty certificate request." });
        return;
      }
      setFeedback({ type: "success", text: json.message || "Faculty service certificate request submitted." });
      setServiceTitle("");
      setServicePurpose("");
      setServiceRemarks("");
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A] flex items-center gap-2">
            <Award className="w-5 h-5 text-[#F5A000]" />
            Certificate Requests
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Submit certificate requests on behalf of students you teach or mentor, or request your own official employment/service certificates.
          </p>
        </div>
      </div>

      <div className="inline-flex rounded-xl bg-[#F1F5F9] p-1 border border-[#E2E8F0]">
        <button
          type="button"
          onClick={() => setActiveTab("student")}
          className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "student" ? "bg-[#123B5A] text-white" : "text-[#475569] hover:text-[#1E293B]"
          }`}
        >
          <GraduationCap className="w-4 h-4" />
          For Taught / Mentored Students ({students.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("self")}
          className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "self" ? "bg-[#123B5A] text-white" : "text-[#475569] hover:text-[#1E293B]"
          }`}
        >
          <Briefcase className="w-4 h-4" />
          My Service / Employment Certificates ({serviceRequests.length})
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-xs text-[#64748B]">Loading certificate workflows...</div>
      ) : activeTab === "student" ? (
        <div className="space-y-6">
          <Card className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#123B5A]" />
              Request Certificate for Assigned / Mentored Student
            </h2>
            <form onSubmit={handleSubmitStudentRequest} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                    Student *
                  </label>
                  <select
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    disabled={students.length === 0}
                    className="w-full h-9 rounded-lg border border-[#CBD5E1] px-2.5 text-xs text-[#1E293B] bg-white"
                  >
                    {students.length === 0 ? (
                      <option value="">No assigned or mentored students found</option>
                    ) : (
                      students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} ({s.rollNumber || s.admissionNumber})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                    Certificate Type *
                  </label>
                  <select
                    value={templateId}
                    onChange={(e) => setTemplateId(e.target.value)}
                    disabled={templates.length === 0}
                    className="w-full h-9 rounded-lg border border-[#CBD5E1] px-2.5 text-xs text-[#1E293B] bg-white"
                  >
                    {templates.length === 0 ? (
                      <option value="">No active certificate templates configured</option>
                    ) : (
                      templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.type})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                  Purpose / Justification *
                </label>
                <input
                  type="text"
                  required
                  value={studentPurpose}
                  onChange={(e) => setStudentPurpose(e.target.value)}
                  placeholder="e.g. Scholarship verification recommended by mentor"
                  className="w-full h-9 rounded-lg border border-[#CBD5E1] px-3 text-xs text-[#1E293B] bg-white"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                  Faculty Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={studentRemarks}
                  onChange={(e) => setStudentRemarks(e.target.value)}
                  placeholder="Optional verification notes for Institution Admin"
                  className="w-full h-9 rounded-lg border border-[#CBD5E1] px-3 text-xs text-[#1E293B] bg-white"
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting || !studentId || !templateId || !studentPurpose.trim()}
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" />
                  Submit Student Request
                </Button>
              </div>
            </form>
          </Card>

          <Card className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#123B5A]" />
              {`Recent Student Requests in Your Cohorts (${studentRequests.length})`}
            </h2>
            {studentRequests.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                No student certificate requests recorded yet for your cohorts.
              </p>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {studentRequests.map((app) => (
                  <div key={app.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-[#1E293B]">
                        {app.student?.fullName || "Student"} · {app.template?.name || "Certificate"}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        Ref: {app.applicationNumber} · {app.purpose}
                      </p>
                    </div>
                    <Badge variant={app.status === "ISSUED" || app.status === "APPROVED" ? "success" : app.status === "REJECTED" ? "error" : "neutral"}>
                      {app.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          <Card className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-[#123B5A]" />
              Request My Service / Employment Certificate
            </h2>
            <form onSubmit={handleSubmitServiceRequest} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                    Document Type *
                  </label>
                  <select
                    value={serviceCertType}
                    onChange={(e) => setServiceCertType(e.target.value)}
                    className="w-full h-9 rounded-lg border border-[#CBD5E1] px-2.5 text-xs text-[#1E293B] bg-white"
                  >
                    {SERVICE_CERTIFICATE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                    Request Title (Optional)
                  </label>
                  <input
                    type="text"
                    value={serviceTitle}
                    onChange={(e) => setServiceTitle(e.target.value)}
                    placeholder="e.g. Experience Certificate for Academic Fellowship"
                    className="w-full h-9 rounded-lg border border-[#CBD5E1] px-3 text-xs text-[#1E293B] bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                  Purpose *
                </label>
                <input
                  type="text"
                  required
                  value={servicePurpose}
                  onChange={(e) => setServicePurpose(e.target.value)}
                  placeholder="State why this employment/service certificate is required"
                  className="w-full h-9 rounded-lg border border-[#CBD5E1] px-3 text-xs text-[#1E293B] bg-white"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase text-[#475569] block mb-1">
                  Additional Details (Optional)
                </label>
                <input
                  type="text"
                  value={serviceRemarks}
                  onChange={(e) => setServiceRemarks(e.target.value)}
                  placeholder="Addressed to / specific dates or details needed"
                  className="w-full h-9 rounded-lg border border-[#CBD5E1] px-3 text-xs text-[#1E293B] bg-white"
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting || servicePurpose.trim().length < 3}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                  Submit Faculty Certificate Request
                </Button>
              </div>
            </form>
          </Card>

          <Card className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#123B5A]" />
              {`My Service Certificate Requests (${serviceRequests.length})`}
            </h2>
            {serviceRequests.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                No faculty service certificate requests submitted yet.
              </p>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {serviceRequests.map((req) => (
                  <div key={req.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-[#1E293B]">{req.title}</p>
                      <p className="text-[11px] text-[#64748B]">
                        {req.certificateType} · {req.purpose}
                      </p>
                      {req.adminRemarks && (
                        <p className="text-[11px] text-[#123B5A] mt-0.5">
                          Admin remarks: {req.adminRemarks}
                        </p>
                      )}
                    </div>
                    <Badge variant={req.status === "APPROVED" ? "success" : req.status === "REJECTED" ? "error" : "neutral"}>
                      {req.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
