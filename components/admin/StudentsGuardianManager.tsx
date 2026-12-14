"use client";

import React, { useMemo, useState } from "react";
import { useInstitution } from "@/lib/store";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { GuardianItem, GuardianRelationship } from "@/types/institution";
import { Edit2, HeartHandshake, Link2, Plus, Search, Users, X } from "lucide-react";

type GuardianForm = {
  fullName: string;
  relationship: GuardianRelationship;
  phone: string;
  email: string;
  occupation: string;
  studentId: string;
};

const emptyForm: GuardianForm = {
  fullName: "",
  relationship: "Father",
  phone: "",
  email: "",
  occupation: "",
  studentId: "",
};

const relationshipOptions: GuardianRelationship[] = ["Father", "Mother", "Local Guardian", "Legal Guardian"];

function normalizeRelationship(value: GuardianRelationship): GuardianRelationship {
  const relationship = String(value).trim().toLowerCase().replace(/[_-]+/g, " ");
  if (relationship === "father") return "Father";
  if (relationship === "mother") return "Mother";
  if (relationship === "local guardian" || relationship === "guardian") return "Local Guardian";
  return "Legal Guardian";
}

export function StudentsGuardianManager() {
  const {
    guardians,
    isGuardiansLoading,
    guardiansError,
    students,
    refreshGuardians,
    refreshStudents,
  } = useInstitution();
  const [search, setSearch] = useState("");
  const [editingGuardian, setEditingGuardian] = useState<GuardianItem | null>(null);
  const [form, setForm] = useState<GuardianForm>(emptyForm);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [linkingGuardian, setLinkingGuardian] = useState<GuardianItem | null>(null);
  const [studentToLink, setStudentToLink] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const visibleGuardians = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return guardians;
    return guardians.filter((guardian) => {
      const linkedStudentNames = guardian.studentIds
        .map((id) => students.find((student) => student.id === id || student.studentId === id)?.fullName || "")
        .join(" ");
      return [guardian.guardianId, guardian.fullName, guardian.phone, guardian.email, guardian.occupation, linkedStudentNames]
        .some((value) => value.toLowerCase().includes(query));
    });
  }, [guardians, search, students]);

  const openCreate = () => {
    setEditingGuardian(null);
    setForm(emptyForm);
    setFeedback(null);
    setIsFormOpen(true);
  };

  const openEdit = (guardian: GuardianItem) => {
    setEditingGuardian(guardian);
    setForm({
      fullName: guardian.fullName,
      relationship: normalizeRelationship(guardian.relationship),
      phone: guardian.phone,
      email: guardian.email,
      occupation: guardian.occupation || "",
      studentId: "",
    });
    setFeedback(null);
    setIsFormOpen(true);
  };

  const saveGuardian = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.fullName.trim()) {
      setFeedback({ type: "error", text: "Guardian full name is required." });
      return;
    }
    if (!/^\+?[0-9\s-]{10,15}$/.test(form.phone.trim())) {
      setFeedback({ type: "error", text: "Enter a valid 10–15 digit phone number." });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFeedback({ type: "error", text: "Enter a valid email address." });
      return;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      const editing = Boolean(editingGuardian);
      const response = await fetch("/api/admin/guardians", {
        method: editing ? "PUT" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingGuardian ? { id: editingGuardian.id, legacyGuardianId: editingGuardian.legacyGuardianId } : {}),
          fullName: form.fullName.trim(),
          relationship: form.relationship,
          phone: form.phone.trim(),
          email: form.email.trim().toLowerCase(),
          occupation: form.occupation.trim() || undefined,
          ...(!editing && form.studentId ? { studentId: form.studentId, isVerified: false, canAccessPortal: false } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Guardian details could not be saved.");
      }

      await Promise.all([refreshGuardians(), refreshStudents()]);
      setIsFormOpen(false);
      setFeedback({ type: "success", text: editing ? "Guardian details updated." : "Guardian registered." });
    } catch (error) {
      setFeedback({ type: "error", text: error instanceof Error ? error.message : "Guardian details could not be saved." });
    } finally {
      setIsSaving(false);
    }
  };

  const linkGuardian = async () => {
    if (!linkingGuardian || !studentToLink) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/guardians", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "LINK_STUDENT",
          guardianId: linkingGuardian.id,
          studentId: studentToLink,
          relationship: linkingGuardian.relationship,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Guardian could not be linked to this student.");
      }

      await Promise.all([refreshGuardians(), refreshStudents()]);
      setLinkingGuardian(null);
      setStudentToLink("");
      setFeedback({ type: "success", text: "Guardian linked to the student." });
    } catch (error) {
      setFeedback({ type: "error", text: error instanceof Error ? error.message : "Guardian could not be linked." });
    } finally {
      setIsSaving(false);
    }
  };

  const unlinkGuardian = async (guardian: GuardianItem, studentId: string, studentName: string) => {
    if (!confirm(`Unlink ${guardian.fullName} from ${studentName}? The guardian record and other student links will remain.`)) return;
    try {
      const response = await fetch(
        `/api/admin/guardians?id=${encodeURIComponent(guardian.id)}&studentId=${encodeURIComponent(studentId)}`,
        { method: "DELETE", credentials: "include" }
      );
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Guardian relationship could not be removed.");
      await Promise.all([refreshGuardians(), refreshStudents()]);
      setFeedback({ type: "success", text: `Guardian unlinked from ${studentName}.` });
    } catch (error) {
      setFeedback({ type: "error", text: error instanceof Error ? error.message : "Guardian relationship could not be removed." });
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Guardians & Parents</h2>
        <p className="mt-1 text-sm text-slate-600">View shared guardian records, update contact details, and manage student links.</p>
      </div>
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label="Search guardians"
              placeholder="Search guardians, contact details, or linked students"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9 pr-9"
            />
            {search && (
              <button type="button" aria-label="Clear guardian search" onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Button onClick={openCreate} className="w-full gap-2 sm:w-auto">
            <Plus className="h-4 w-4" /> Add Guardian
          </Button>
        </CardContent>
      </Card>

      {feedback && <Alert variant={feedback.type === "error" ? "error" : "success"}>{feedback.text}</Alert>}
      {guardiansError && <Alert variant="error">{guardiansError}</Alert>}

      {guardiansError ? (
        <Card><CardContent className="flex flex-col items-center gap-3 p-8 text-center text-sm text-slate-500">Guardian records could not be loaded.<Button type="button" variant="outline" size="sm" onClick={() => refreshGuardians()}>Retry loading guardians</Button></CardContent></Card>
      ) : isGuardiansLoading ? (
        <Card><CardContent className="p-8 text-center text-sm text-slate-500">Loading guardians…</CardContent></Card>
      ) : visibleGuardians.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-slate-500">{guardians.length === 0 ? "No guardian records are available for this institution." : "No guardians match this search."}</CardContent></Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {visibleGuardians.map((guardian) => {
            const linkedStudents = guardian.studentIds
              .map((id) => ({ id, student: students.find((student) => student.id === id || student.studentId === id) }))
              .filter((item) => Boolean(item.student));
            return (
              <Card key={guardian.id} className="border-slate-200 shadow-sm">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                        <HeartHandshake className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold text-slate-900">{guardian.fullName}</h2>
                        <p className="text-xs text-slate-500">{guardian.guardianId} · {guardian.relationship}{guardian.status === "Archived" ? " · Archived" : ""}</p>
                        <p className="mt-1 break-all text-sm text-slate-700">{guardian.email || "No email"}</p>
                        <p className="text-sm text-slate-600">{guardian.phone || "No phone"}{guardian.occupation ? ` · ${guardian.occupation}` : ""}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button type="button" variant="outline" size="sm" disabled={guardian.status === "Archived"} onClick={() => openEdit(guardian)} aria-label={`Edit ${guardian.fullName}`}>
                        <Edit2 className="mr-1 h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={guardian.status === "Archived" || !guardian.email}
                        onClick={() => { setLinkingGuardian(guardian); setStudentToLink(""); }}
                        aria-label={`Link ${guardian.fullName} to a student`}
                      >
                        <Link2 className="mr-1 h-3.5 w-3.5" /> Link
                      </Button>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-600">
                      <Users className="h-3.5 w-3.5" /> Linked students ({guardian.studentIds.length})
                    </div>
                    {linkedStudents.length === 0 ? (
                      <p className="text-xs text-slate-500">No linked students.</p>
                    ) : (
                      <ul className="space-y-2">
                        {linkedStudents.map(({ id, student }) => student && (
                          <li key={`${guardian.id}-${id}`} className="flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between">
                            <span className="min-w-0 truncate text-slate-700">{student.fullName} · {student.admissionNumber || student.studentId}</span>
                            <Button type="button" variant="ghost" size="sm" className="h-7 self-start px-2 text-red-700 sm:self-auto" onClick={() => unlinkGuardian(guardian, student.id, student.fullName)}>
                              Unlink
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Modal isOpen={isFormOpen} onClose={() => setIsFormOpen(false)} title={editingGuardian ? "Edit Guardian" : "Add Guardian"} description="Guardian records are shared across students in this institution." maxWidth="lg">
        <form onSubmit={saveGuardian} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-slate-700">Full name<Input required value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></label>
            <label className="space-y-1 text-xs font-medium text-slate-700">Relationship<select required value={form.relationship} onChange={(event) => setForm({ ...form, relationship: event.target.value as GuardianRelationship })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"><option value="">Select relationship</option>{relationshipOptions.map((relationship) => <option key={relationship} value={relationship}>{relationship}</option>)}</select></label>
            <label className="space-y-1 text-xs font-medium text-slate-700">Phone<Input required type="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
            <label className="space-y-1 text-xs font-medium text-slate-700">Email<Input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
            <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">Occupation<Input value={form.occupation} onChange={(event) => setForm({ ...form, occupation: event.target.value })} /></label>
            {!editingGuardian && <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">Link to student (optional)<select value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"><option value="">Do not link yet</option>{students.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.admissionNumber || student.studentId}</option>)}</select></label>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setIsFormOpen(false)} disabled={isSaving}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>{isSaving ? "Saving…" : editingGuardian ? "Save changes" : "Add guardian"}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(linkingGuardian)} onClose={() => setLinkingGuardian(null)} title="Link Guardian to Student" description="The existing guardian account will be reused; this adds a relationship only." maxWidth="md">
        <div className="space-y-4">
          <label className="space-y-1 text-xs font-medium text-slate-700">Student<select value={studentToLink} onChange={(event) => setStudentToLink(event.target.value)} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"><option value="">Select student</option>{students.filter((student) => linkingGuardian && !linkingGuardian.studentIds.includes(student.id) && !linkingGuardian.studentIds.includes(student.studentId)).map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.admissionNumber || student.studentId}</option>)}</select></label>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setLinkingGuardian(null)} disabled={isSaving}>Cancel</Button><Button type="button" onClick={linkGuardian} disabled={!studentToLink || isSaving}>{isSaving ? "Linking…" : "Link student"}</Button></div>
        </div>
      </Modal>
    </div>
  );
}
