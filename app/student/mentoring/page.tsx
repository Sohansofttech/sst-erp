"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Modal } from "@/components/shared/Modal";
import { FormInput } from "@/components/shared/FormInput";
import { Table } from "@/components/shared/Table";
import { Users2, BookOpen, Calendar, Clock, Plus, ShieldCheck, CheckCircle2 } from "lucide-react";

export default function StudentMentoringPage() {
  const [mentoring, setMentoring] = useState<any[]>([]);
  const [logBook, setLogBook] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Acknowledge session state
  const [ackTargetId, setAckTargetId] = useState<string | null>(null);
  const [reflectionText, setReflectionText] = useState("");
  const [acknowledging, setAcknowledging] = useState(false);

  // New log entry modal
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [activityType, setActivityType] = useState("PRACTICAL");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [entryDate, setEntryDate] = useState("");
  const [hoursSpent, setHoursSpent] = useState("2.5");
  const [submittingLog, setSubmittingLog] = useState(false);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [mRes, lRes] = await Promise.all([
        fetch("/api/student/mentoring", { credentials: "include" }).then((r) => r.json()),
        fetch("/api/student/logbook", { credentials: "include" }).then((r) => r.json()),
      ]);

      if (mRes.success) setMentoring(mRes.data);
      if (lRes.success) setLogBook(lRes.data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const handleChildChanged = () => {
      fetchData();
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingLog(true);
    try {
      const res = await fetch("/api/student/logbook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityType,
          title,
          description,
          entryDate,
          hoursSpent,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsLogModalOpen(false);
        setTitle("");
        setDescription("");
        fetchData();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSubmittingLog(false);
    }
  };

  const handleAcknowledge = async (mentoringRecordId: string) => {
    setAcknowledging(true);
    try {
      const res = await fetch("/api/student/mentoring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mentoringRecordId,
          studentReflection: reflectionText.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setAckTargetId(null);
        setReflectionText("");
        fetchData();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setAcknowledging(false);
    }
  };

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Mentoring & Academic Log Book">
        <div className="py-20 text-center text-sm text-[#64748B]">Loading mentoring sessions...</div>
      </PortalLayout>
    );
  }

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Faculty Mentoring & Academic Log Book">
      <div className="space-y-6">
        {/* Mentoring Sessions (Section 22) */}
        <Card
          title={
            <div className="flex items-center gap-2">
              <Users2 className="w-5 h-5 text-[#F5A000]" />
              <span>Faculty Mentoring Sessions & Guidance</span>
            </div>
          }
          subtitle="One-on-one academic, career, and research mentoring records"
        >
          <div className="space-y-4">
            {mentoring.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">No faculty mentoring sessions logged yet.</p>
            ) : mentoring.map((m) => (
              <div
                key={m.id}
                className="p-5 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#1E293B]">
                      Mentor: {m.mentorName} ({m.mentorDesignation})
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      {m.mentorDepartment} • {m.mentorEmail}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[#64748B]">
                      Session Date: {new Date(m.sessionDate).toLocaleDateString()}
                    </span>
                    {m.followUpDate && (
                      <Badge variant="info" size="sm">
                        Follow-up: {new Date(m.followUpDate).toLocaleDateString()}
                      </Badge>
                    )}
                    {m.isAcknowledged ? (
                      <Badge variant="success" size="sm">Acknowledged</Badge>
                    ) : (
                      <Badge variant="warning" size="sm">Pending Ack</Badge>
                    )}
                    {m.isPrivateNote && (
                      <Badge variant="warning" size="sm">Private Note</Badge>
                    )}
                  </div>
                </div>

                <div className="text-xs space-y-2">
                  <div>
                    <span className="font-semibold text-[#123B5A]">Topics Discussed:</span>
                    <p className="text-[#1E293B] mt-0.5 leading-relaxed">{m.topicsDiscussed}</p>
                  </div>

                  {((Array.isArray(m.actionItemsList) && m.actionItemsList.length > 0) || m.studentActionItems) && (
                    <div className="p-3 bg-white rounded-lg border border-[#E2E8F0]">
                      <span className="font-semibold text-emerald-800">Student Action Items:</span>
                      {Array.isArray(m.actionItemsList) && m.actionItemsList.length > 0 ? (
                        <ul className="list-disc list-inside text-[#1E293B] mt-1 space-y-0.5">
                          {m.actionItemsList.map((item: string, idx: number) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[#1E293B] mt-0.5">{m.studentActionItems}</p>
                      )}
                    </div>
                  )}

                  {m.mentorNotes && (
                    <div className="p-3 bg-[#FFFBEB] rounded-lg border border-[#FDE68A]">
                      <span className="font-semibold text-[#92400E]">Mentor Remarks:</span>
                      <p className="text-[#78350F] mt-0.5">{m.mentorNotes}</p>
                    </div>
                  )}

                  {m.studentReflection && (
                    <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200">
                      <span className="font-semibold text-emerald-800">Your Acknowledgement Note:</span>
                      <p className="text-emerald-900 mt-0.5">{m.studentReflection}</p>
                    </div>
                  )}

                  {!m.isAcknowledged && (
                    <div className="pt-2">
                      {ackTargetId === m.id ? (
                        <div className="p-3 rounded-lg bg-white border border-[#E2E8F0] space-y-2">
                          <textarea
                            rows={2}
                            className="w-full px-3 py-2 text-xs border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none"
                            placeholder="Optional: add your action plan / reflection note..."
                            value={reflectionText}
                            onChange={(e) => setReflectionText(e.target.value)}
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setAckTargetId(null);
                                setReflectionText("");
                              }}
                            >
                              Cancel
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              isLoading={acknowledging}
                              onClick={() => handleAcknowledge(m.id)}
                              className="bg-[#123B5A] text-white"
                            >
                              Confirm Acknowledgement
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setAckTargetId(m.id);
                            setReflectionText("");
                          }}
                          icon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                        >
                          Acknowledge Mentoring Session
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Academic Log Book (Section 23) */}
        <Card
          title={
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#123B5A]" />
              <span>Student Activity Log Book</span>
            </div>
          }
          subtitle="Practical laboratory hours, research projects, and supervisor endorsements"
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsLogModalOpen(true)}
              icon={<Plus className="w-4 h-4" />}
            >
              Add Log Entry
            </Button>
          }
        >
          <Table
            columns={[
              {
                header: "Date",
                cell: (item: any) => new Date(item.entryDate).toLocaleDateString(),
              },
              {
                header: "Category",
                cell: (item: any) => (
                  <Badge variant="brand" size="sm">{item.activityType}</Badge>
                ),
              },
              {
                header: "Activity Title",
                accessorKey: "title",
              },
              {
                header: "Hours Spent",
                cell: (item: any) => `${item.hoursSpent} hrs`,
              },
              {
                header: "Supervisor Sign Status",
                cell: (item: any) => (
                  <Badge
                    variant={item.status === "APPROVED" ? "success" : "warning"}
                    size="sm"
                  >
                    {item.status}
                  </Badge>
                ),
              },
              {
                header: "Supervisor Feedback",
                cell: (item: any) => item.supervisorFeedback || "Pending sign-off",
              },
            ]}
            data={logBook}
            emptyMessage="No log book entries recorded."
          />
        </Card>
      </div>

      {/* Log Book Entry Modal */}
      <Modal
        isOpen={isLogModalOpen}
        onClose={() => setIsLogModalOpen(false)}
        title="Record Academic Log Entry"
        subtitle="Lab practical or project verification"
      >
        <form onSubmit={handleLogSubmit} className="space-y-4">
          <div>
            <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
              Activity Category
            </label>
            <select
              value={activityType}
              onChange={(e) => setActivityType(e.target.value)}
              className="w-full px-3.5 py-2 text-xs border border-[#E2E8F0] rounded-lg bg-white"
            >
              <option value="PRACTICAL">Lab Practical Experiment</option>
              <option value="PROJECT">Capstone / Course Project</option>
              <option value="RESEARCH">Research Paper / Survey</option>
              <option value="SEMINAR">Technical Seminar / Workshop</option>
            </select>
          </div>

          <FormInput
            label="Activity / Experiment Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Experiment 5: B-Tree Index Implementation"
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <FormInput
              label="Date of Activity"
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              required
            />
            <FormInput
              label="Hours Spent"
              type="number"
              step="0.5"
              value={hoursSpent}
              onChange={(e) => setHoursSpent(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
              Description of Work Performed
            </label>
            <textarea
              className="w-full px-3.5 py-2 text-xs border border-[#E2E8F0] rounded-lg"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Outline steps, algorithms, code tests, and outcomes..."
              required
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsLogModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={submittingLog}>
              Submit to Supervisor
            </Button>
          </div>
        </form>
      </Modal>
    </PortalLayout>
  );
}
