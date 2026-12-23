"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import { ArrowRightCircle, Plus, Search, Users } from "lucide-react";

interface EnquiryRecord {
  id: string;
  enquiryNumber: string;
  studentName: string;
  parentName: string;
  phone: string;
  email?: string | null;
  classAppliedFor: string;
  courseId?: string | null;
  source: string;
  followUpDate?: string | null;
  assignedStaffName?: string | null;
  status: string;
  notes?: string | null;
  convertedApplicationId?: string | null;
  createdAt: string;
}

export interface SeatAvailabilityItem {
  sectionId: string;
  sectionName: string;
  classId: string;
  className: string;
  classCode: string;
  divisionId?: string | null;
  capacity: number;
  enrolledCount: number;
  availableSeats: number;
  isFull: boolean;
}

export interface EnquiryClassOption {
  id: string;
  name: string;
  code?: string;
  courseId?: string | null;
  divisionId?: string | null;
  gradeLevel?: string | null;
  stream?: string | null;
}

export function AdmissionEnquiriesPanel({
  courses,
  classes = [],
  academicYears,
  seatAvailability = [],
  activeDivisionId,
  activeDivisionType,
  divisionName,
  institutionKind,
  onConverted,
}: {
  courses: Array<{ id: string; name: string; code?: string; degreeType?: string | null; divisionId?: string | null }>;
  classes?: EnquiryClassOption[];
  academicYears: Array<{ id: string; name: string; isActive?: boolean; isCurrent?: boolean }>;
  seatAvailability?: SeatAvailabilityItem[];
  activeDivisionId?: string;
  activeDivisionType?: "MONTESSORI" | "SCHOOL" | "HIGHER_SECONDARY" | "COLLEGE" | null;
  divisionName?: string;
  institutionKind?: string | null;
  onConverted?: () => void;
}) {
  const effectiveDivisionType =
    activeDivisionType || (institutionKind === "SCHOOL" ? "SCHOOL" : "COLLEGE");
  const isCollegeDivision = effectiveDivisionType === "COLLEGE";
  const isHigherSecondaryDivision = effectiveDivisionType === "HIGHER_SECONDARY";
  const isMontessoriDivision = effectiveDivisionType === "MONTESSORI";
  const isNonCollegeDivision = !isCollegeDivision;

  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [studentName, setStudentName] = useState("");
  const [parentName, setParentName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [classAppliedFor, setClassAppliedFor] = useState("");
  const [courseId, setCourseId] = useState("");
  const [source, setSource] = useState("WALK_IN");
  const [followUpDate, setFollowUpDate] = useState("");
  const [assignedStaffName, setAssignedStaffName] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    setSelectedClassId("");
    setClassAppliedFor("");
    setCourseId("");
    setError(null);
  }, [activeDivisionId, effectiveDivisionType]);

  const loadEnquiries = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      if (activeDivisionId && activeDivisionId !== "__ALL__") {
        params.set("divisionId", activeDivisionId);
      }
      const res = await fetch(`/api/admin/admissions/enquiries?${params.toString()}`, {
        cache: "no-store",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load enquiries.");
      }
      setEnquiries(Array.isArray(json.data) ? json.data : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load enquiries.");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, activeDivisionId]);

  useEffect(() => {
    void loadEnquiries();
  }, [loadEnquiries]);

  const handleCreateEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const activeAy = academicYears.find((y) => y.isActive || y.isCurrent) || academicYears[0];
      const matchedClass = classes.find((c) => c.id === selectedClassId);
      const resolvedClassAppliedFor =
        matchedClass?.name ||
        classAppliedFor.trim() ||
        courses.find((c) => c.id === courseId)?.name ||
        "";
      const res = await fetch("/api/admin/admissions/enquiries", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName,
          parentName,
          phone,
          email: email || undefined,
          classId: selectedClassId || undefined,
          classAppliedFor: resolvedClassAppliedFor,
          courseId: courseId || matchedClass?.courseId || undefined,
          divisionId: activeDivisionId && activeDivisionId !== "__ALL__" ? activeDivisionId : undefined,
          academicYearId: activeAy?.id,
          source,
          followUpDate: followUpDate || undefined,
          assignedStaffName: assignedStaffName || undefined,
          notes: notes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to capture enquiry.");
      }
      setNotice(json.message || "Enquiry captured.");
      setIsModalOpen(false);
      setStudentName("");
      setParentName("");
      setPhone("");
      setEmail("");
      setSelectedClassId("");
      setClassAppliedFor("");
      setCourseId("");
      setNotes("");
      await loadEnquiries();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to capture enquiry.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertEnquiry = async (enquiry: EnquiryRecord) => {
    setError(null);
    setNotice(null);
    try {
      const activeAy = academicYears.find((y) => y.isActive || y.isCurrent) || academicYears[0];
      const res = await fetch("/api/admin/admissions/enquiries", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CONVERT_TO_APPLICATION",
          enquiryId: enquiry.id,
          courseId: enquiry.courseId || courses[0]?.id,
          divisionId: activeDivisionId && activeDivisionId !== "__ALL__" ? activeDivisionId : undefined,
          academicYearId: activeAy?.id,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to convert enquiry.");
      }
      setNotice(json.message || "Converted enquiry to admission application.");
      await loadEnquiries();
      onConverted?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to convert enquiry.");
    }
  };

  return (
    <div className="space-y-4">
      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      {seatAvailability.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Users className="w-4 h-4 text-[#F5A000]" />
              Live Class &amp; Section Seat Availability
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {seatAvailability.slice(0, 8).map((s) => (
                <div
                  key={s.sectionId}
                  className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#123B5A]">
                      {s.className} — {s.sectionName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {s.enrolledCount} / {s.capacity} seats filled
                    </p>
                  </div>
                  <Badge variant={s.isFull ? "error" : "success"} size="sm">
                    {s.isFull ? "Full" : `${s.availableSeats} open`}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Admission Enquiries ({enquiries.length})</CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Capture walk-in, phone, and website enquiries and convert qualified leads into formal applications.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsModalOpen(true)}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            New Enquiry
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search enquiry #, student, parent, or phone..."
                className="pl-9"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs font-medium bg-white border border-slate-300 rounded-md px-3 py-2"
            >
              <option value="ALL">All Statuses</option>
              <option value="NEW">New</option>
              <option value="CONTACTED">Contacted</option>
              <option value="FOLLOW_UP">Follow-up</option>
              <option value="CONVERTED_TO_APPLICATION">Converted</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>

          {loading ? (
            <p className="text-xs text-slate-500 py-6 text-center">Loading enquiries...</p>
          ) : enquiries.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No admission enquiries found.</p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 font-semibold text-slate-700">Enquiry #</th>
                    <th className="p-2.5 font-semibold text-slate-700">Student &amp; Parent</th>
                    <th className="p-2.5 font-semibold text-slate-700">Class Applied</th>
                    <th className="p-2.5 font-semibold text-slate-700">Source &amp; Staff</th>
                    <th className="p-2.5 font-semibold text-slate-700">Follow-up</th>
                    <th className="p-2.5 font-semibold text-slate-700">Status</th>
                    <th className="p-2.5 font-semibold text-slate-700 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {enquiries.map((enq) => (
                    <tr key={enq.id}>
                      <td className="p-2.5 font-mono font-bold text-[#123B5A]">
                        {enq.enquiryNumber}
                      </td>
                      <td className="p-2.5">
                        <p className="font-semibold text-slate-900">{enq.studentName}</p>
                        <p className="text-[11px] text-slate-500">
                          {enq.parentName} • {enq.phone}
                        </p>
                      </td>
                      <td className="p-2.5 text-slate-700">{enq.classAppliedFor}</td>
                      <td className="p-2.5 text-slate-600">
                        <span className="block font-medium">{enq.source.replace(/_/g, " ")}</span>
                        <span className="text-[11px] text-slate-400">
                          {enq.assignedStaffName || "Admissions Desk"}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono text-slate-600">
                        {enq.followUpDate ? String(enq.followUpDate).slice(0, 10) : "—"}
                      </td>
                      <td className="p-2.5">
                        <Badge
                          variant={
                            enq.status === "CONVERTED_TO_APPLICATION"
                              ? "success"
                              : enq.status === "CLOSED"
                                ? "neutral"
                                : "warning"
                          }
                          size="sm"
                        >
                          {enq.status.replace(/_/g, " ")}
                        </Badge>
                      </td>
                      <td className="p-2.5 text-right">
                        {!enq.convertedApplicationId ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleConvertEnquiry(enq)}
                            leftIcon={<ArrowRightCircle className="w-3.5 h-3.5 text-[#14B8A6]" />}
                          >
                            Convert to Application
                          </Button>
                        ) : (
                          <span className="text-[11px] font-semibold text-emerald-700">
                            Converted
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={
          isMontessoriDivision
            ? "Capture Montessori Admission Enquiry"
            : isHigherSecondaryDivision
              ? "Capture Higher Secondary Admission Enquiry"
              : isNonCollegeDivision
                ? "Capture School Admission Enquiry"
                : "Capture Admission Enquiry"
        }
        maxWidth="lg"
      >
        <form onSubmit={handleCreateEnquiry} className="space-y-4">
          {divisionName && (
            <div className="text-[11px] font-semibold text-[#123B5A] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3 py-1.5">
              Active Division: {divisionName} ({effectiveDivisionType.replace(/_/g, " ")})
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Student Name *"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              required
            />
            <Input
              label="Parent / Guardian Name *"
              value={parentName}
              onChange={(e) => setParentName(e.target.value)}
              required
            />
            <Input
              label="Phone *"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
            <Input
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {isNonCollegeDivision ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isMontessoriDivision
                      ? "Montessori Level / Group *"
                      : isHigherSecondaryDivision
                        ? "Class / Grade Applied For *"
                        : "Class / Grade Applied For *"}
                  </label>
                  {classes.length > 0 ? (
                    <select
                      aria-label={
                        isMontessoriDivision
                          ? "Montessori Level / Group"
                          : "Class / Grade Applied For"
                      }
                      value={selectedClassId}
                      onChange={(e) => {
                        const clsId = e.target.value;
                        setSelectedClassId(clsId);
                        const chosen = classes.find((c) => c.id === clsId);
                        setClassAppliedFor(chosen ? chosen.name : "");
                        if (chosen?.courseId && courses.some((cr) => cr.id === chosen.courseId)) {
                          setCourseId(chosen.courseId);
                        }
                      }}
                      required
                      className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      <option value="">
                        {isMontessoriDivision
                          ? "-- Select Montessori Level --"
                          : isHigherSecondaryDivision
                            ? "-- Select +1 / +2 Class --"
                            : "-- Select Class / Grade --"}
                      </option>
                      {classes.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {cls.name}
                          {cls.stream ? ` (${cls.stream})` : cls.gradeLevel && cls.gradeLevel !== cls.name ? ` (${cls.gradeLevel})` : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      value={classAppliedFor}
                      onChange={(e) => setClassAppliedFor(e.target.value)}
                      placeholder={
                        isMontessoriDivision
                          ? "e.g. Montessori Casa 1"
                          : isHigherSecondaryDivision
                            ? "e.g. Class 11 Science"
                            : "e.g. Grade 5"
                      }
                      required
                    />
                  )}
                </div>
                {courses.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isMontessoriDivision
                        ? "Montessori Track / Group"
                        : isHigherSecondaryDivision
                          ? "Academic Stream / Track"
                          : "School Curriculum / Track"}
                    </label>
                    <select
                      aria-label={
                        isMontessoriDivision
                          ? "Montessori Track / Group"
                          : isHigherSecondaryDivision
                            ? "Academic Stream / Track"
                            : "School Curriculum / Track"
                      }
                      value={courseId}
                      onChange={(e) => setCourseId(e.target.value)}
                      className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      <option value="">-- Optional --</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            ) : (
              <>
                <Input
                  label="Class / Cohort Applied For *"
                  placeholder="e.g. Year 1 / Sem 1"
                  value={classAppliedFor}
                  onChange={(e) => setClassAppliedFor(e.target.value)}
                  required
                />
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Degree Program / Course
                  </label>
                  <select
                    aria-label="Degree Program / Course"
                    value={courseId}
                    onChange={(e) => setCourseId(e.target.value)}
                    className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-md"
                  >
                    <option value="">-- Optional --</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Source</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-md"
              >
                <option value="WALK_IN">Walk-in</option>
                <option value="WEBSITE">Website</option>
                <option value="PHONE">Phone</option>
                <option value="REFERRAL">Referral</option>
                <option value="CAMPAIGN">Campaign</option>
              </select>
            </div>
            <Input
              label="Follow-up Date"
              type="date"
              value={followUpDate}
              onChange={(e) => setFollowUpDate(e.target.value)}
            />
            <Input
              label="Assigned Staff Member"
              placeholder="e.g. Counsellor Name"
              value={assignedStaffName}
              onChange={(e) => setAssignedStaffName(e.target.value)}
            />
            <Input
              label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? "Saving..." : "Save Enquiry"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
