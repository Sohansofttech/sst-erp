"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Modal } from "@/components/shared/Modal";
import { FormInput } from "@/components/shared/FormInput";
import { Table } from "@/components/shared/Table";
import { ChangePasswordModal } from "@/components/shared/ChangePasswordModal";
import {
  User,
  Phone,
  Mail,
  MapPin,
  Calendar,
  FileText,
  Lock,
  Edit3,
  CheckCircle2,
  Clock,
  ShieldAlert,
  KeyRound,
} from "lucide-react";

export default function StudentProfilePage() {
  const [student, setStudent] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Correction form state
  const [proposedPhone, setProposedPhone] = useState("");
  const [proposedAddress, setProposedAddress] = useState("");
  const [reason, setReason] = useState("");

  const fetchData = async () => {
    try {
      setLoading(true);
      const [profileRes, requestsRes] = await Promise.all([
        fetch("/api/student/profile", { credentials: "include" }).then((r) => r.json()),
        fetch("/api/student/profile/requests", { credentials: "include" }).then((r) => r.json()),
      ]);

      if (profileRes.success) setStudent(profileRes.data);
      if (requestsRes.success) setRequests(requestsRes.data);
    } catch (err) {
      console.error(err);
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

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);

    try {
      const res = await fetch("/api/student/profile/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Contact & Address Information Correction",
          details: {
            proposedEmergencyContact: proposedPhone,
            proposedAddressLine: proposedAddress,
            reason,
          },
        }),
      });

      const json = await res.json();
      if (json.success) {
        toast.success("Correction request submitted for administrative approval.");
        setMessage("Correction request submitted for administrative approval.");
        setIsModalOpen(false);
        setProposedPhone("");
        setProposedAddress("");
        setReason("");
        fetchData();
      } else {
        toast.error(json.error || "Failed to submit correction request.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Network error while submitting correction request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Student Profile & Identification">
        <div className="space-y-6">
          <div className="h-24 rounded-xl border border-[#E2E8F0] bg-white p-6 flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl bg-slate-200 animate-pulse shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="h-5 w-48 rounded bg-slate-200 animate-pulse" />
              <div className="h-3 w-64 rounded bg-slate-100 animate-pulse" />
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="h-44 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
              <div className="h-36 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
            </div>
            <div className="space-y-6">
              <div className="h-44 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
              <div className="h-36 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
            </div>
          </div>
        </div>
      </PortalLayout>
    );
  }

  const enrollment = student?.enrollments?.[0];

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Student Profile & Identification">
      {message && (
        <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Profile Header Bar */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 shadow-xs mb-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl bg-[#123B5A] text-white flex items-center justify-center font-bold text-xl shadow-xs">
            {student?.fullName?.[0] || student?.firstName?.[0] || "S"}
            {student?.lastName?.[0] || ""}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-[#1E293B]">
                {student?.fullName || `${student?.firstName || ""} ${student?.lastName || ""}`.trim()}
              </h2>
              <Badge variant="success" size="sm">
                {student?.status}
              </Badge>
              {student?.standing?.standing && (
                <Badge
                  variant={
                    student.standing.standing === "Parent Meeting"
                      ? "error"
                      : student.standing.standing === "Remedial Support" || student.standing.standing === "Academic Watch"
                        ? "warning"
                        : "info"
                  }
                  size="sm"
                >
                  {student.standing.standing}
                </Badge>
              )}
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              Roll No: <span className="font-semibold text-[#1E293B]">{student?.rollNumber}</span> • Admission:{" "}
              <span className="font-semibold text-[#1E293B]">{student?.admissionNumber}</span>
            </p>
            <p className="text-xs text-[#F5A000] font-medium mt-0.5">
              {enrollment?.course?.name} ({enrollment?.course?.code})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsModalOpen(true)}
            icon={<Edit3 className="w-4 h-4 text-[#F5A000]" />}
          >
            Request Profile Correction
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Personal & Contact Details */}
        <div className="lg:col-span-2 space-y-6">
          {/* Personal Details */}
          <Card title="Personal Information">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-[#64748B] font-medium">Full Name</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">
                  {student?.fullName || `${student?.firstName || ""} ${student?.lastName || ""}`.trim()}
                </p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">Date of Birth</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">
                  {student?.dateOfBirth ? new Date(student.dateOfBirth).toLocaleDateString() : "N/A"}
                </p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">Gender</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.gender}</p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">Blood Group</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.bloodGroup || "O+"}</p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">Institutional Email</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.user?.email}</p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">Emergency Phone</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.emergencyContact || "N/A"}</p>
              </div>
            </div>
          </Card>

          {/* Address Details */}
          <Card title="Permanent & Residential Address">
            <div className="space-y-3 text-xs">
              <div>
                <p className="text-[#64748B] font-medium">Address Line</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.addressLine || "N/A"}</p>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <p className="text-[#64748B] font-medium">City</p>
                  <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.city || "N/A"}</p>
                </div>
                <div>
                  <p className="text-[#64748B] font-medium">State</p>
                  <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.state || "N/A"}</p>
                </div>
                <div>
                  <p className="text-[#64748B] font-medium">Postal Pincode</p>
                  <p className="font-semibold text-[#1E293B] text-sm mt-0.5">{student?.pincode || "N/A"}</p>
                </div>
              </div>
            </div>
          </Card>

          {/* Institutional Affiliation Details */}
          <Card title="Institutional Affiliation & Campus">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-[#64748B] font-medium">Institution Name</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">
                  {student?.institution?.name || "Campus Institution"}
                </p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">College Code</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">
                  {student?.institution?.code || "N/A"}
                </p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">Campus Address</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">
                  {student?.institution?.address || (student?.institution?.city ? `${student.institution.city}, ${student.institution.state || ""}` : "Campus Main")}
                </p>
              </div>
              <div>
                <p className="text-[#64748B] font-medium">Official Contact</p>
                <p className="font-semibold text-[#1E293B] text-sm mt-0.5">
                  {student?.institution?.email || student?.institution?.phone || student?.institution?.website || "Campus Administration"}
                </p>
              </div>
            </div>
          </Card>

          {/* Profile Correction Requests Workflow */}
          <Card
            title="Profile Correction Requests"
            subtitle="Admin review workflow for protected record corrections"
          >
            {requests.length === 0 ? (
              <p className="text-xs text-[#64748B]">No correction requests submitted.</p>
            ) : (
              <Table
                columns={[
                  {
                    header: "Request Title",
                    accessorKey: "title",
                  },
                  {
                    header: "Submitted Date",
                    cell: (item: any) => new Date(item.createdAt).toLocaleDateString(),
                  },
                  {
                    header: "Workflow Status",
                    cell: (item: any) => (
                      <Badge
                        variant={
                          item.status === "APPROVED"
                            ? "success"
                            : item.status === "REJECTED"
                              ? "error"
                              : "warning"
                        }
                        size="sm"
                      >
                        {item.status}
                      </Badge>
                    ),
                  },
                  {
                    header: "Admin Remarks",
                    cell: (item: any) => item.adminRemarks || "Pending admin review",
                  },
                ]}
                data={requests}
              />
            )}
          </Card>
        </div>

        {/* Right Column: Protected Academic Details & Documents */}
        <div className="space-y-6">
          {/* Protected Admission Details */}
          <Card
            title={
              <div className="flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-[#64748B]" />
                <span>Protected Academic Data</span>
              </div>
            }
            subtitle="Modifications require institutional registrar approval"
          >
            <div className="space-y-3 text-xs">
              <div className="p-3 bg-[#EEF1F5]/50 rounded-lg border border-[#E2E8F0]">
                <p className="text-[#64748B]">Current Academic Year</p>
                <p className="font-bold text-[#123B5A] text-sm">
                  {enrollment?.academicYear?.name || "N/A"}
                </p>
              </div>
              <div className="p-3 bg-[#EEF1F5]/50 rounded-lg border border-[#E2E8F0]">
                <p className="text-[#64748B]">Department & Course</p>
                <p className="font-bold text-[#1E293B] text-xs">
                  {enrollment?.course?.department}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {enrollment?.course?.name}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-3 bg-[#EEF1F5]/50 rounded-lg border border-[#E2E8F0]">
                  <p className="text-[#64748B]">Semester</p>
                  <p className="font-bold text-[#1E293B] text-sm">
                    Sem {student?.currentSemester}
                  </p>
                </div>
                <div className="p-3 bg-[#EEF1F5]/50 rounded-lg border border-[#E2E8F0]">
                  <p className="text-[#64748B]">Section</p>
                  <p className="font-bold text-[#1E293B] text-sm">
                    Section {student?.currentSection}
                  </p>
                </div>
              </div>
            </div>
          </Card>

          {/* Class Teacher Term Standing & Mentoring History */}
          {(student?.standing || (student?.mentoringHistory && student.mentoringHistory.length > 0)) && (
            <Card
              title="Term Standing & Recent Mentoring"
              subtitle="Class Teacher review status & faculty mentoring log"
            >
              <div className="space-y-3 text-xs">
                {student?.standing && (
                  <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#FFFBEB]/60 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#123B5A]">Term Standing</span>
                      <Badge
                        variant={
                          student.standing.standing === "Parent Meeting"
                            ? "error"
                            : student.standing.standing === "Remedial Support" ||
                                student.standing.standing === "Academic Watch"
                              ? "warning"
                              : "success"
                        }
                        size="sm"
                      >
                        {student.standing.standing}
                      </Badge>
                    </div>
                    {student.standing.remark && (
                      <p className="text-[#475569]">{student.standing.remark}</p>
                    )}
                    {student.standing.updatedBy && (
                      <p className="text-[11px] text-[#64748B]">
                        Updated by {student.standing.updatedBy}
                        {student.standing.updatedAt ? ` · ${student.standing.updatedAt}` : ""}
                      </p>
                    )}
                  </div>
                )}
                {Array.isArray(student?.mentoringHistory) && student.mentoringHistory.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-semibold text-[#123B5A]">Recent Mentoring Sessions</p>
                    {student.mentoringHistory.slice(0, 3).map((mh: any) => (
                      <div key={mh.id} className="p-2.5 rounded-lg border border-[#E2E8F0] bg-[#EEF1F5]/50">
                        <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                          <span className="font-semibold text-[#1E293B]">{mh.mentorName}</span>
                          <span>{new Date(mh.sessionDate).toLocaleDateString()}</span>
                        </div>
                        <p className="text-[#334155] mt-0.5 line-clamp-2">{mh.topicsDiscussed}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Linked Guardians & Parent Information (STU-FE-04) */}
          <Card
            title="Linked Guardian & Parent Information"
            subtitle="Verified parent and emergency contact accounts"
          >
            <div className="space-y-3">
              {student?.guardianLinks?.length === 0 ? (
                <p className="text-xs text-[#64748B]">No guardian records linked.</p>
              ) : (
                student?.guardianLinks?.map((link: any) => (
                  <div
                    key={link.id}
                    className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-[#1E293B]">
                          {link.guardianAccount.fullName}
                        </span>
                        <span className="ml-2 text-[10px] font-semibold text-[#D97706] bg-[#FEF3C7] px-2 py-0.5 rounded">
                          {link.relationship}
                        </span>
                        {link.isPrimary && (
                          <span className="ml-1 text-[10px] font-semibold text-[#123B5A] bg-[#EEF1F5] px-1.5 py-0.5 rounded">
                            Primary
                          </span>
                        )}
                      </div>
                      <Badge variant={link.isVerified ? "success" : "neutral"} size="sm">
                        {link.isVerified ? "Verified Guardian" : "Pending Verification"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1 border-t border-[#E2E8F0]">
                      <div>
                        <span className="text-[#64748B] block">Contact Number:</span>
                        <span className="font-medium text-[#1E293B]">
                          {link.guardianAccount.phone}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block">Email Address:</span>
                        <span className="font-medium text-[#1E293B]">
                          {link.guardianAccount.user?.email || "N/A"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block">Occupation:</span>
                        <span className="font-medium text-[#1E293B]">
                          {link.guardianAccount.occupation || "Professional"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block">Portal Access:</span>
                        <span className="font-medium text-[#16A34A]">
                          {link.canAccessPortal ? "Active Access" : "Disabled"}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Profile Documents */}
          <Card title="Identity & Academic Documents">
            <div className="space-y-2.5">
              {student?.documents?.map((doc: any) => (
                <div
                  key={doc.id}
                  className="p-3 rounded-lg border border-[#E2E8F0] bg-white flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#F5A000]" />
                    <span className="font-medium text-[#1E293B]">{doc.title}</span>
                  </div>
                  <Badge variant="brand" size="sm">
                    Verified
                  </Badge>
                </div>
              ))}
            </div>
          </Card>

          {/* Security & Authentication */}
          <Card title="Security & Authentication">
            <div className="flex flex-col gap-3 p-3.5 rounded-xl border border-[#E5E9EF] bg-slate-50/50 text-xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 text-[#F5A000] flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[#202936]">Account Password</p>
                  <p className="text-[11px] text-[#788391] leading-relaxed mt-0.5">
                    Regularly update your password to protect your academic records and prevent compromised credentials.
                  </p>
                </div>
              </div>
              <Button
                variant="primary"
                size="sm"
                className="w-full justify-center bg-[#F5A000] hover:bg-[#E09200] text-white shadow-xs whitespace-nowrap"
                icon={<KeyRound className="w-4 h-4" />}
                onClick={() => setIsPasswordModalOpen(true)}
              >
                Change Password
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />

      {/* Profile Correction Request Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Submit Profile Correction Request"
        subtitle="Requested changes will be reviewed and approved by Institution Admin"
      >
        <form onSubmit={handleSubmitCorrection} className="space-y-4">
          <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E] flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-[#F5A000] shrink-0 mt-0.5" />
            <span>
              For institutional security and data accuracy, official student profile updates require verification and approval by the Academic Registrar before taking effect.
            </span>
          </div>

          <FormInput
            label="Proposed Emergency Contact Phone"
            value={proposedPhone}
            onChange={(e) => setProposedPhone(e.target.value)}
            placeholder="+91 98765 00000"
          />

          <FormInput
            label="Proposed Address Line"
            value={proposedAddress}
            onChange={(e) => setProposedAddress(e.target.value)}
            placeholder="New flat/street address"
          />

          <div>
            <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
              Reason for Update <span className="text-[#DC2626]">*</span>
            </label>
            <textarea
              className="w-full px-3.5 py-2 text-xs border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Relocated to new apartment, or updated emergency guardian phone"
              required
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={submitting}>
              Submit Request
            </Button>
          </div>
        </form>
      </Modal>
    </PortalLayout>
  );
}
