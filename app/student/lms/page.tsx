"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { usePortalBranding } from "@/components/layout/PortalBrandingProvider";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { Card } from "@/components/shared/Card";
import { LoadingState, Tabs, TabsList, TabsTrigger } from "@/components/shared";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Modal } from "@/components/shared/Modal";
import { Table } from "@/components/shared/Table";
import {
  BookOpen,
  FileText,
  Clock,
  CheckCircle2,
  Upload,
  HelpCircle,
  ExternalLink,
  Award,
} from "lucide-react";

export default function StudentLmsPage() {
  const branding = usePortalBranding();
  const isSchool = isSchoolInstitution(branding?.institutionType);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"MATERIALS" | "ASSIGNMENTS" | "QUIZZES">("MATERIALS");

  // Assignment submission modal
  const [selectedAssignment, setSelectedAssignment] = useState<any>(null);
  const [textContent, setTextContent] = useState("");
  const [submissionFile, setSubmissionFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Quiz modal
  const [selectedQuiz, setSelectedQuiz] = useState<any>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [quizResult, setQuizResult] = useState<any>(null);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizSecondsLeft, setQuizSecondsLeft] = useState<number | null>(null);

  const fetchLms = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/student/lms", { credentials: "include" });
      const json = await res.json();
      if (json.success) setData(json.data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const paramTab = new URLSearchParams(window.location.search).get("tab")?.toUpperCase();
      if (paramTab === "MATERIALS" || paramTab === "ASSIGNMENTS" || paramTab === "QUIZZES") {
        setTab(paramTab);
      }
    }
    fetchLms();
    const handleChildChanged = () => {
      fetchLms();
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  useEffect(() => {
    if (!selectedQuiz || quizResult) {
      setQuizSecondsLeft(null);
      return;
    }
    const totalSec = Math.max(60, Number(selectedQuiz.durationMinutes || 30) * 60);
    setQuizSecondsLeft(totalSec);
    const timer = setInterval(() => {
      setQuizSecondsLeft((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedQuiz, quizResult]);

  const handleAssignmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      let uploadedFileUrl: string | undefined = undefined;
      if (submissionFile) {
        const fd = new FormData();
        fd.append("file", submissionFile);
        fd.append("folder", "submissions");
        const upRes = await fetch("/api/shared/files", {
          method: "POST",
          body: fd,
        });
        const upJson = await upRes.json();
        if (!upRes.ok || !upJson.success) {
          toast.error(upJson.error || "Failed to upload submission attachment.");
          setSubmitting(false);
          return;
        }
        uploadedFileUrl = upJson.data.fileUrl;
      }

      const res = await fetch("/api/student/lms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "ASSIGNMENT_SUBMISSION",
          assignmentId: selectedAssignment.id,
          textContent,
          fileUrl: uploadedFileUrl,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || "Assignment submitted successfully!");
        setSelectedAssignment(null);
        setTextContent("");
        setSubmissionFile(null);
        fetchLms();
      } else {
        toast.error(json.error || "Failed to submit assignment.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Network error while submitting assignment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuizSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuizSubmitting(true);
    try {
      const res = await fetch("/api/student/lms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "QUIZ_SUBMIT",
          quizId: selectedQuiz.id,
          answers: quizAnswers,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setQuizResult(json.data);
        fetchLms();
      } else {
        toast.error(json.error || "Failed to submit quiz.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Network error while submitting quiz.");
    } finally {
      setQuizSubmitting(false);
    }
  };

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Learning Management System">
        <LoadingState
          title="Loading LMS courses"
          description="Fetching study materials, assignments, and practice quizzes..."
        />
      </PortalLayout>
    );
  }

  const { materials, assignments, quizzes } = data || {};

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Learning Management System (LMS)">
      {/* Navigation Tabs */}
      <Tabs
        value={tab}
        onValueChange={(val) => setTab(val as "MATERIALS" | "ASSIGNMENTS" | "QUIZZES")}
        className="mb-6"
      >
        <TabsList>
          <TabsTrigger value="MATERIALS" icon={<BookOpen />} count={materials?.length ?? 0}>
            Study Materials &amp; Notes
          </TabsTrigger>
          <TabsTrigger value="ASSIGNMENTS" icon={<Upload />} count={assignments?.length ?? 0}>
            Assignments &amp; Submissions
          </TabsTrigger>
          <TabsTrigger value="QUIZZES" icon={<HelpCircle />} count={quizzes?.length ?? 0}>
            Practice Quizzes
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "MATERIALS" && (
        <Card title="Course Modules & Study Materials">
          <div className="space-y-3">
            {materials?.map((m: any) => (
              <div
                key={m.id}
                className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-lg bg-white border border-[#E2E8F0] text-[#F5A000]">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold px-2 py-0.5 rounded bg-[#FEF3C7] text-[#D97706]">
                        {m.subjectCode}
                      </span>
                      <h4 className="text-sm font-bold text-[#1E293B]">{m.title}</h4>
                      {m.unitNumber && (
                        <Badge variant="neutral" size="sm">Unit {m.unitNumber}</Badge>
                      )}
                    </div>
                    <p className="text-xs text-[#64748B] mt-1">{m.description}</p>
                    <p className="text-[11px] text-[#94A3B8] mt-1">
                      Uploaded on {new Date(m.uploadedAt).toLocaleDateString()} • {m.fileType}
                    </p>
                  </div>
                </div>

                {isSchool && m.allowDownload === false ? (
                  <Badge variant="neutral" size="sm" className="shrink-0 self-start sm:self-center">
                    View Only (Downloads Disabled)
                  </Badge>
                ) : (
                  <a
                    href={m.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 self-start sm:self-center"
                  >
                    <Button variant="outline" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                      Download
                    </Button>
                  </a>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === "ASSIGNMENTS" && (
        <Card title="Course Assignments & Evaluation Status">
          <div className="space-y-4">
            {assignments?.map((a: any) => {
              const subStatus = String(a.submission?.status || "").toUpperCase();
              const hasSubmitted = Boolean(a.submission && subStatus && subStatus !== "PENDING");

              return (
                <div
                  key={a.id}
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[#D97706]">{a.subjectCode}</span>
                        <h4 className="text-sm font-bold text-[#1E293B]">{a.title}</h4>
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Due: {new Date(a.dueDate).toLocaleString()} • Total Points: {a.totalPoints}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {a.attachmentUrl && (
                        <a
                          href={a.attachmentUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button variant="outline" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                            Attachment
                          </Button>
                        </a>
                      )}
                      <Badge variant={hasSubmitted ? "success" : "warning"}>
                        {hasSubmitted ? a.submission.status : "Pending Submission"}
                      </Badge>
                      {(!hasSubmitted || (isSchool && a.allowResubmission)) && (
                        <Button
                          variant={hasSubmitted ? "outline" : "primary"}
                          size="sm"
                          onClick={() => {
                            setSelectedAssignment(a);
                            setSubmissionFile(null);
                            setTextContent("");
                          }}
                          icon={<Upload className="w-3.5 h-3.5" />}
                        >
                          {hasSubmitted && isSchool ? "Resubmit" : "Submit"}
                        </Button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-[#1E293B] leading-relaxed">{a.description}</p>

                  {hasSubmitted && (
                    <div className="p-3 bg-white rounded-lg border border-[#E2E8F0] text-xs space-y-1">
                      <div className="flex justify-between items-center">
                        <span className="text-[#64748B]">Submitted at:</span>
                        <span className="font-semibold">
                          {new Date(a.submission.submittedAt).toLocaleString()}
                        </span>
                      </div>
                      {a.submission.score !== null && (
                        <div className="flex justify-between items-center text-emerald-700 font-bold">
                          <span>Faculty Score:</span>
                          <span>{a.submission.score} / {a.totalPoints} pts</span>
                        </div>
                      )}
                      {a.submission.feedback && (
                        <p className="text-[11px] text-[#64748B] italic">
                          Feedback: "{a.submission.feedback}"
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === "QUIZZES" && (
        <Card title="Subject Practice Quizzes">
          <div className="space-y-4">
            {quizzes?.map((q: any) => (
              <div
                key={q.id}
                className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#D97706]">{q.subjectCode}</span>
                    <h4 className="text-sm font-bold text-[#1E293B]">{q.title}</h4>
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {q.questionCount} Questions • Duration: {q.durationMinutes} mins • {q.totalPoints} Points
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {q.attempt ? (
                    <div className="text-right">
                      <Badge variant="success" size="sm">Completed</Badge>
                      <span className="block text-xs font-bold text-[#1E293B] mt-1">
                        Score: {q.attempt.score} / {q.totalPoints}
                      </span>
                    </div>
                  ) : q.status === "closed" ? (
                    <Badge variant="neutral" size="sm">Closed</Badge>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setSelectedQuiz(q);
                        setQuizAnswers({});
                        setQuizResult(null);
                      }}
                      icon={<HelpCircle className="w-4 h-4" />}
                    >
                      Take Quiz
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Assignment Submission Modal */}
      {selectedAssignment && (
        <Modal
          isOpen={!!selectedAssignment}
          onClose={() => setSelectedAssignment(null)}
          title={`Submit Assignment: ${selectedAssignment.title}`}
          subtitle={`${selectedAssignment.subjectName} • Due: ${new Date(selectedAssignment.dueDate).toLocaleDateString()}`}
        >
          <form onSubmit={handleAssignmentSubmit} className="space-y-4">
            <div>
              <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
                Submission Notes & Answers
              </label>
              <textarea
                className="w-full px-3.5 py-2 text-xs border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none"
                rows={4}
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Explain your approach or paste repository/document links..."
                required
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
                Attachment (Optional, max 15 MB)
              </label>
              <input
                type="file"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg,.txt,.zip"
                onChange={(e) => setSubmissionFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-[#64748B] file:mr-3 file:rounded-lg file:border file:border-[#E2E8F0] file:bg-[#EEF1F5] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#123B5A]"
              />
              {submissionFile && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700">
                  Selected: {submissionFile.name}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setSelectedAssignment(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={submitting}>
                Submit to Faculty
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Interactive Quiz Modal */}
      {selectedQuiz && (
        <Modal
          isOpen={!!selectedQuiz}
          onClose={() => setSelectedQuiz(null)}
          title={`Practice Quiz: ${selectedQuiz.title}`}
          subtitle={`${selectedQuiz.subjectName} • ${selectedQuiz.questions.length} questions`}
          maxWidth="xl"
        >
          {quizResult ? (
            <div className="text-center py-6 space-y-3">
              <Award className="w-12 h-12 text-[#16A34A] mx-auto" />
              <h3 className="text-lg font-bold text-[#1E293B]">Quiz Submitted Successfully!</h3>
              <p className="text-2xl font-extrabold text-[#123B5A]">
                Your Score: {quizResult.score} / {selectedQuiz.totalPoints}
              </p>
              <Button variant="primary" size="sm" onClick={() => setSelectedQuiz(null)}>
                Done
              </Button>
            </div>
          ) : (
            <form onSubmit={handleQuizSubmit} className="space-y-6">
              {quizSecondsLeft !== null && (
                <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#EEF1F5]/60 px-3 py-2 text-xs">
                  <span className="font-semibold text-[#123B5A] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Time Remaining
                  </span>
                  <span className={`font-mono font-bold ${quizSecondsLeft < 60 ? "text-rose-600" : "text-[#123B5A]"}`}>
                    {String(Math.floor(quizSecondsLeft / 60)).padStart(2, "0")}:
                    {String(quizSecondsLeft % 60).padStart(2, "0")}
                  </span>
                </div>
              )}
              {selectedQuiz.questions.map((q: any, idx: number) => (
                <div key={q.id} className="p-4 bg-[#EEF1F5]/50 rounded-xl border border-[#E2E8F0] space-y-2">
                  <p className="text-xs font-bold text-[#1E293B]">
                    Q{idx + 1}. {q.questionText} ({q.points} pts)
                  </p>
                  {q.questionType === "short_answer" ? (
                    <textarea
                      rows={3}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none"
                      placeholder="Write your short answer..."
                      value={quizAnswers[q.id] || ""}
                      onChange={(e) =>
                        setQuizAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      required
                    />
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {["A", "B", "C", "D"].map((opt) => {
                        const optText = q[`option${opt}`];
                        if (!optText) return null;
                        return (
                          <label
                            key={opt}
                            className={`flex items-center gap-2.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                              quizAnswers[q.id] === opt
                                ? "bg-[#FFFBEB] border-[#F5A000] text-[#D97706] font-semibold"
                                : "bg-white border-[#E2E8F0] text-[#1E293B] hover:bg-slate-50"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`quiz_${q.id}`}
                              value={opt}
                              checked={quizAnswers[q.id] === opt}
                              onChange={() =>
                                setQuizAnswers((prev) => ({ ...prev, [q.id]: opt }))
                              }
                              className="text-[#F5A000]"
                              required
                            />
                            <span>
                              ({opt}) {optText}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}

              <div className="flex justify-end gap-3">
                <Button type="button" variant="outline" onClick={() => setSelectedQuiz(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={quizSubmitting}>
                  Submit Answers
                </Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </PortalLayout>
  );
}
