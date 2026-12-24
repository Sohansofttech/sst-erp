"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableEmpty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Plus,
  Edit2,
  Trash2,
  Mail,
  Phone,
  UserCheck,
  Layers,
} from "lucide-react";
import { Department } from "@/types/institution";

export default function DepartmentsPage() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [departmentCohorts, setDepartmentCohorts] = useState<any[]>([]);
  const [eligibleHods, setEligibleHods] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"departments" | "sections">("departments");
  const [sectionDeptFilter, setSectionDeptFilter] = useState<string>("ALL");

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [dRes, cRes, sRes, clRes] = await Promise.all([
        adminFetch("/api/admin/academics/departments").then((r) => r.json()).catch(() => ({})),
        adminFetch("/api/admin/academics/courses").then((r) => r.json()).catch(() => ({})),
        adminFetch("/api/admin/staff").then((r) => r.json()).catch(() => ({})),
        adminFetch("/api/admin/academics/classes").then((r) => r.json()).catch(() => ({})),
      ]);
      if (dRes.success) {
        setDepartments(dRes.data || []);
      }
      if (cRes.success) {
        setCourses(cRes.data || []);
      }
      if (clRes.success && Array.isArray(clRes.data)) {
        setDepartmentCohorts(clRes.data);
      }
      if (sRes.success && Array.isArray(sRes.data)) {
        setEligibleHods(
          sRes.data.filter(
            (s: any) =>
              s.isActive !== false &&
              ["TEACHER", "HOD", "ADMIN", "INSTITUTION_ADMIN"].includes(
                String(s.role || "").toUpperCase(),
              ),
          ),
        );
      }
    } catch (err) {
      console.error("Error loading departments data:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);

  // Form State
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [selectedHodUserId, setSelectedHodUserId] = useState("");
  const [hodSearch, setHodSearch] = useState("");
  const [headOfDepartment, setHeadOfDepartment] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [facultyCount, setFacultyCount] = useState(25);
  const [studentCapacity, setStudentCapacity] = useState(360);
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState("");

  const handleSelectHod = (userId: string) => {
    setSelectedHodUserId(userId);
    if (!userId) return;
    const match = eligibleHods.find((h) => h.id === userId);
    if (match) {
      setHeadOfDepartment(match.fullName || "");
      setEmail(match.email || "");
      setPhone(match.phone || "");
    }
  };

  const handleOpenAddModal = () => {
    setEditingDept(null);
    setCode("");
    setName("");
    setSelectedHodUserId("");
    setHodSearch("");
    setHeadOfDepartment("");
    setEmail("");
    setPhone("");
    setFacultyCount(20);
    setStudentCapacity(300);
    setDescription("");
    setFormError("");
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (dept: Department) => {
    setEditingDept(dept);
    setCode(dept.code);
    setName(dept.name);
    setSelectedHodUserId((dept as any).hodUserId || "");
    setHodSearch("");
    setHeadOfDepartment(dept.headOfDepartment === "Unassigned" ? "" : dept.headOfDepartment || "");
    setEmail(dept.email || "");
    setPhone(dept.phone || "");
    setFacultyCount(dept.facultyCount || 20);
    setStudentCapacity(dept.studentCapacity || 300);
    setDescription(dept.description || "");
    setFormError("");
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    const cleanHodName = headOfDepartment.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    if (!cleanCode || !cleanName) {
      setFormError("Department code and name are required.");
      return;
    }
    if (!cleanHodName) {
      setFormError("Head of Department (HOD) is required.");
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setFormError("Please enter a valid Official Department Email address.");
      return;
    }
    const phoneDigits = cleanPhone.replace(/\D/g, "");
    if (!cleanPhone || phoneDigits.length < 7 || phoneDigits.length > 15) {
      setFormError("Please enter a valid Department Contact Number (7 to 15 digits).");
      return;
    }

    const payload = {
      code: cleanCode,
      name: cleanName,
      description: description.trim(),
      hodUserId: selectedHodUserId || undefined,
      hodName: cleanHodName,
      hodEmail: cleanEmail,
      hodPhone: cleanPhone,
      facultyCount,
      studentCapacity,
    };

    try {
      if (editingDept) {
        const res = await adminFetch("/api/admin/academics/departments", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingDept.id,
            ...payload,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || "Failed to update department.");
      } else {
        const res = await adminFetch("/api/admin/academics/departments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || "Failed to create department.");
      }

      await loadData();
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || "Failed to save department.");
    }
  };

  const handleDelete = async (id: string, deptName: string) => {
    const linkedCourses = courses.filter((c) => c.departmentId === id);
    if (linkedCourses.length > 0) {
      alert(
        `Cannot delete department "${deptName}" because it is currently linked to ${linkedCourses.length} active courses.`
      );
      return;
    }
    if (confirm(`Are you sure you want to delete department "${deptName}"?`)) {
      try {
        const res = await adminFetch(`/api/admin/academics/departments?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const data = await res.json();
        if (!data.success) alert(data.error || "Failed to delete department.");
        await loadData();
      } catch (err: any) {
        alert(err.message || "Network error deleting department.");
      }
    }
  };

  const getCohortDepartment = (cohort: any) => {
    const course = courses.find((c) => c.id === cohort?.courseId) || cohort?.course;
    if (!course?.departmentId) return null;
    return departments.find((d) => d.id === course.departmentId) || null;
  };

  const departmentSectionsRows = departmentCohorts.flatMap((cohort) => {
    const dept = getCohortDepartment(cohort);
    if (sectionDeptFilter !== "ALL" && dept?.id !== sectionDeptFilter) {
      return [];
    }
    const secList = Array.isArray(cohort.sections) && cohort.sections.length > 0
      ? cohort.sections
      : [{ id: `${cohort.id}-default`, name: "No sections configured", maxCapacity: null, roomNumber: null, status: "NONE" }];
    return secList.map((sec: any) => ({
      id: sec.id,
      cohortId: cohort.id,
      cohortName: cohort.name,
      cohortCode: cohort.code || cohort.name,
      academicYearName: cohort.academicYear?.name || cohort.academicYearName || "—",
      courseName: cohort.course?.name || cohort.courseName || "General",
      department: dept,
      sectionName: sec.name || "Section A",
      maxCapacity: sec.maxCapacity,
      roomNumber: sec.roomNumber || "TBA",
      hasSection: sec.status !== "NONE",
    }));
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B]">
            Department &amp; Sections
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Manage academic departments, department heads, cohorts, and section allocations.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={handleOpenAddModal}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Create Department
        </Button>
      </div>

      {/* Tabs: Departments | Sections */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#E2E8F0] pb-2">
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Department and sections views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "departments"}
            onClick={() => setActiveTab("departments")}
            className={`shrink-0 whitespace-nowrap rounded-t-md border-b-2 px-5 py-2.5 text-sm font-bold transition-colors ${
              activeTab === "departments"
                ? "border-[#F5A000] bg-white text-[#123B5A]"
                : "border-transparent text-[#64748B] hover:bg-slate-50 hover:text-[#1E293B]"
            }`}
          >
            Departments ({departments.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sections"}
            onClick={() => setActiveTab("sections")}
            className={`shrink-0 whitespace-nowrap rounded-t-md border-b-2 px-5 py-2.5 text-sm font-bold transition-colors ${
              activeTab === "sections"
                ? "border-[#F5A000] bg-white text-[#123B5A]"
                : "border-transparent text-[#64748B] hover:bg-slate-50 hover:text-[#1E293B]"
            }`}
          >
            Department Sections ({departmentSectionsRows.filter((r) => r.hasSection).length})
          </button>
        </div>

        {activeTab === "sections" && (
          <select
            aria-label="Filter sections by department"
            value={sectionDeptFilter}
            onChange={(e) => setSectionDeptFilter(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] outline-none focus:border-[#123B5A]"
          >
            <option value="ALL">All Departments</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name} ({dept.code})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Departments Cards Grid Overview */}
      {activeTab === "departments" && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {departments.map((dept) => {
          const linkedCourses = courses.filter((c) => c.departmentId === dept.id);
          const linkedCourseIds = new Set(linkedCourses.map((c) => c.id));
          const linkedCohorts = departmentCohorts.filter((cl) => linkedCourseIds.has(cl.courseId));
          const linkedSectionCount = linkedCohorts.reduce(
            (sum, cl) => sum + (Array.isArray(cl.sections) ? cl.sections.length : 0),
            0
          );
          return (
            <Card key={dept.id} className="border-t-4 border-t-[#123B5A]">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between w-full">
                  <span className="font-mono text-xs font-bold bg-[#123B5A] text-white px-2 py-0.5 rounded">
                    {dept.code}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenEditModal(dept)}
                      title="Edit Department"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-[#F5A000]" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(dept.id, dept.name)}
                      title="Delete Department"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[#DC2626]" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                <h3 className="text-base font-bold text-[#1E293B] leading-tight">
                  {dept.name}
                </h3>

                <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#F1F5F9] space-y-1.5 text-xs">
                  <div className="flex items-center gap-2 text-[#1E293B]">
                    <UserCheck className="w-4 h-4 text-[#F5A000] shrink-0" />
                    <span className="font-semibold">{dept.headOfDepartment}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#64748B]">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{dept.email}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#64748B]">
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>{dept.phone}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1 border-t border-[#F1F5F9]">
                  <span className="text-[#64748B]">Faculty: <strong className="text-[#1E293B]">{dept.facultyCount}</strong></span>
                  <span className="text-[#64748B]">Capacity: <strong className="text-[#123B5A]">{dept.studentCapacity}</strong></span>
                  <button
                    type="button"
                    onClick={() => {
                      setSectionDeptFilter(dept.id);
                      setActiveTab("sections");
                    }}
                    className="font-semibold text-[#F5A000] hover:underline cursor-pointer"
                  >
                    {linkedCourses.length} Programs · {linkedSectionCount} Sections
                  </button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
      )}

      {/* Department Sections & Cohorts Table */}
      {activeTab === "sections" && (
        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#F5A000]" />
              <span className="text-sm font-bold text-[#1E293B]">
                Department Sections &amp; Academic Cohorts
              </span>
            </div>
            <span className="text-xs text-[#64748B]">
              {departmentSectionsRows.length} entries
            </span>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Department</TableHead>
                  <TableHead>Program / Course</TableHead>
                  <TableHead>Cohort / Semester</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead>Academic Year</TableHead>
                  <TableHead>Room</TableHead>
                  <TableHead className="text-right">Capacity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {departmentSectionsRows.length === 0 ? (
                  <TableEmpty colSpan={7} message="No department cohorts or sections found." />
                ) : (
                  departmentSectionsRows.map((row) => (
                    <TableRow key={`${row.cohortId}-${row.id}`}>
                      <TableCell className="text-xs font-semibold text-[#123B5A]">
                        {row.department ? `${row.department.code} — ${row.department.name}` : "Unassigned"}
                      </TableCell>
                      <TableCell className="text-xs text-[#475569]">{row.courseName}</TableCell>
                      <TableCell className="text-xs font-medium text-[#1E293B]">
                        {row.cohortName}
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.hasSection ? (
                          <Badge variant="info" size="sm">
                            {row.sectionName}
                          </Badge>
                        ) : (
                          <span className="text-[#94A3B8]">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">{row.academicYearName}</TableCell>
                      <TableCell className="text-xs font-mono text-[#64748B]">{row.roomNumber}</TableCell>
                      <TableCell className="text-xs text-right font-semibold text-[#1E293B]">
                        {row.maxCapacity ? `${row.maxCapacity} seats` : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Modal: Create / Edit Department */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingDept ? `Edit Department (${editingDept.code})` : "Create New Department"}
        description="Configure department identifier, HOD, and contact credentials."
        maxWidth="lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={handleSubmit}>
              {editingDept ? "Update Department" : "Save Department"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError && (
            <Alert variant="error" title="Input Validation">
              {formError}
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Department Code"
              required
              placeholder="e.g. CSE, ECE, ME"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />

            <Input
              label="Department Title / Full Name"
              required
              placeholder="e.g. Computer Science & Engineering"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />

            <div className="sm:col-span-2 space-y-2">
              <label className="block text-[13px] font-medium text-[#1E293B]">
                Select Eligible HOD (Optional Searchable Dropdown)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="Search faculty by name or email..."
                  value={hodSearch}
                  onChange={(e) => setHodSearch(e.target.value)}
                />
                <select
                  aria-label="Select Eligible HOD"
                  value={selectedHodUserId}
                  onChange={(e) => handleSelectHod(e.target.value)}
                  className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  <option value="">-- Select Existing Faculty / HOD --</option>
                  {eligibleHods
                    .filter((h) => {
                      const q = hodSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(h.fullName || "").toLowerCase().includes(q) ||
                        String(h.email || "").toLowerCase().includes(q)
                      );
                    })
                    .map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.fullName} ({h.email})
                      </option>
                    ))}
                </select>
              </div>
              <Input
                label="Head of Department (HOD)"
                required
                placeholder="e.g. Dr. Rameshwar Sharma, Ph.D."
                value={headOfDepartment}
                onChange={(e) => setHeadOfDepartment(e.target.value)}
                leftIcon={<UserCheck className="w-4 h-4" />}
              />
            </div>

            <Input
              label="Official Department Email"
              type="email"
              required
              placeholder="hod.cse@sohansoft.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              leftIcon={<Mail className="w-4 h-4" />}
            />

            <Input
              label="Department Contact Phone"
              required
              placeholder="+91 80 2845 7100"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              leftIcon={<Phone className="w-4 h-4" />}
            />

            <Input
              label="Sanctioned Faculty Count"
              type="number"
              value={facultyCount}
              onChange={(e) => setFacultyCount(Number(e.target.value))}
            />

            <Input
              label="Annual Student Capacity"
              type="number"
              value={studentCapacity}
              onChange={(e) => setStudentCapacity(Number(e.target.value))}
            />

            <div className="sm:col-span-2">
              <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
                Department Overview & Research Focus
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summary of research laboratories, specialization areas, and objectives"
                className="w-full rounded-lg border border-[#CBD5E1] p-2.5 text-xs text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: init?.credentials ?? "include" });
}
