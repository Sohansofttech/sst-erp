"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableEmpty } from "@/components/ui/table";
import {
  BookOpen,
  GraduationCap,
  Award,
  Plus,
  Edit2,
  Trash2,
  Building,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { Course, DegreeType } from "@/types/institution";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function toUiDegreeType(val?: string): DegreeType {
  switch (val?.toUpperCase()) {
    case "POSTGRADUATE":
      return "Postgraduate";
    case "DIPLOMA":
      return "Diploma";
    case "DOCTORAL":
      return "Doctoral";
    case "CERTIFICATE":
      return "Certificate";
    default:
      return "Undergraduate";
  }
}

function mapApiToCourse(c: any): Course {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    degreeType: toUiDegreeType(c.degreeType),
    departmentId: c.departmentId || "",
    departmentName: c.departmentName || c.department || "General",
    durationYears: c.durationYears ?? 4,
    totalSemesters: c.totalSemesters ?? 8,
    totalCredits: c.totalCredits ?? 160,
    status: c.status === "INACTIVE" ? "Inactive" : "Active",
    description: c.description || "",
  };
}

export default function CoursesPage() {
  const [departments, setDepartments] = useState<any[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseFilter, setCourseFilter] = useState<"all" | "undergraduate" | "postgraduate">("all");
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [pageFeedback, setPageFeedback] = useState<{ variant: "success" | "error"; title: string; message: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);

  // Form State
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [degreeType, setDegreeType] = useState<DegreeType>("Undergraduate");
  const [departmentId, setDepartmentId] = useState("");
  const [durationYears, setDurationYears] = useState<number>(4);
  const [totalSemesters, setTotalSemesters] = useState<number>(8);
  const [totalCredits, setTotalCredits] = useState<number>(160);
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState("");

  const activeDepartments = departments.filter(
    (d) =>
      d &&
      typeof d.id === "string" &&
      UUID_RE.test(d.id) &&
      String(d.status || "ACTIVE").toUpperCase() !== "ARCHIVED"
  );

  const loadCourses = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const [cRes, dRes] = await Promise.all([
        fetch("/api/admin/academics/courses", {
          cache: "no-store",
          credentials: "include",
        }),
        fetch("/api/admin/academics/departments", {
          cache: "no-store",
          credentials: "include",
        }).catch(() => null),
      ]);
      const json = await cRes.json();
      if (!cRes.ok || !json.success) {
        throw new Error(json.error || "Failed to load courses.");
      }
      const mapped = (json.data || []).map(mapApiToCourse);
      setCourses(mapped);

      if (dRes && dRes.ok) {
        const dJson = await dRes.json();
        if (dJson.success && Array.isArray(dJson.data)) {
          setDepartments(dJson.data);
        }
      }
    } catch (err: any) {
      setFetchError(err.message || "Failed to load courses from database.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  const undergraduateCount = courses.filter((course) => course.degreeType === "Undergraduate").length;
  const postgraduateCount = courses.filter((course) => course.degreeType === "Postgraduate").length;
  const visibleCourses = courseFilter === "undergraduate"
    ? courses.filter((course) => course.degreeType === "Undergraduate")
    : courseFilter === "postgraduate"
      ? courses.filter((course) => course.degreeType === "Postgraduate")
      : courses;

  const handleOpenAddModal = () => {
    setEditingCourse(null);
    setName("");
    setCode("");
    setDegreeType("Undergraduate");
    setDepartmentId(activeDepartments[0]?.id || "");
    setDurationYears(4);
    setTotalSemesters(8);
    setTotalCredits(160);
    setDescription("");
    setFormError("");
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (course: Course) => {
    setEditingCourse(course);
    setName(course.name);
    setCode(course.code);
    setDegreeType(course.degreeType);
    setDepartmentId(course.departmentId || "");
    setDurationYears(course.durationYears);
    setTotalSemesters(course.totalSemesters);
    setTotalCredits(course.totalCredits);
    setDescription(course.description || "");
    setFormError("");
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const cleanName = name.trim();
    const cleanCode = code.trim().toUpperCase();
    if (!cleanName || !cleanCode) {
      setFormError("Program title and course code are required.");
      return;
    }
    if (!Number.isInteger(durationYears) || durationYears <= 0 || durationYears > 20) {
      setFormError("Program duration (years) must be a whole number between 1 and 20.");
      return;
    }
    if (!Number.isInteger(totalSemesters) || totalSemesters <= 0 || totalSemesters > 40) {
      setFormError("Total semesters must be a whole number between 1 and 40.");
      return;
    }
    if (!Number.isInteger(totalCredits) || totalCredits < 0 || totalCredits > 1000) {
      setFormError("Total credits must be a whole number between 0 and 1000.");
      return;
    }

    const selectedDept = activeDepartments.find((d) => d.id === departmentId)
      || departments.find((d) => d.id === departmentId);
    const departmentName = selectedDept
      ? `${selectedDept.name} (${selectedDept.code})`
      : editingCourse && editingCourse.departmentId === departmentId && editingCourse.departmentName
        ? editingCourse.departmentName
        : "General";

    setIsSubmitting(true);
    setPageFeedback(null);
    try {
      if (editingCourse) {
        const res = await fetch("/api/admin/academics/courses", {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingCourse.id,
            name: cleanName,
            code: cleanCode,
            degreeType,
            departmentId: departmentId || null,
            departmentName,
            durationYears,
            totalSemesters,
            totalCredits,
            description: description.trim() || null,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update course.");
        }
        setPageFeedback({
          variant: "success",
          title: "Course Updated",
          message: `Updated "${cleanName}" (${cleanCode}).`,
        });
      } else {
        const res = await fetch("/api/admin/academics/courses", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: cleanName,
            code: cleanCode,
            degreeType,
            departmentId: departmentId || null,
            departmentName,
            durationYears,
            totalSemesters,
            totalCredits,
            description: description.trim() || undefined,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to create course.");
        }
        setPageFeedback({
          variant: "success",
          title: "Course Created",
          message: `Created "${cleanName}" (${cleanCode}).`,
        });
      }

      await loadCourses();
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || "An unexpected error occurred while saving.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string, courseName: string) => {
    if (!confirm(`Are you sure you want to delete course "${courseName}"?`)) {
      return;
    }

    setIsSubmitting(true);
    setPageFeedback(null);
    try {
      const res = await fetch(`/api/admin/academics/courses?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to delete course.");
      }
      setPageFeedback({
        variant: "success",
        title: "Course Removed",
        message: `Removed "${courseName}".`,
      });
      await loadCourses();
    } catch (err: any) {
      setPageFeedback({
        variant: "error",
        title: "Failed to Remove Course",
        message: err.message || "Failed to delete course.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const departmentOptions = [
    { value: "", label: "General (No Specific Department)" },
    ...activeDepartments.map((d) => ({
      value: d.id,
      label: `${d.name} (${d.code})`,
    })),
    ...(editingCourse?.departmentId &&
    !activeDepartments.some((d) => d.id === editingCourse.departmentId)
      ? [
          {
            value: editingCourse.departmentId,
            label: editingCourse.departmentName || "Assigned Department",
          },
        ]
      : []),
  ];

  const degreeOptions = [
    { value: "Undergraduate", label: "Undergraduate (UG / Bachelor)" },
    { value: "Postgraduate", label: "Postgraduate (PG / Master)" },
    { value: "Diploma", label: "Diploma / Polytechnic" },
    { value: "Doctoral", label: "Doctoral (Ph.D. / Research)" },
    { value: "Certificate", label: "Certificate / Skill Program" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B]">
            Courses & Programs
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Manage academic degrees, program codes, department associations, and credit rules.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadCourses}
            disabled={isLoading || isSubmitting}
            leftIcon={<RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenAddModal}
            disabled={isSubmitting}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Create Course
          </Button>
        </div>
      </div>

      {pageFeedback && (
        <Alert variant={pageFeedback.variant} title={pageFeedback.title}>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">{pageFeedback.message}</span>
            <button
              type="button"
              onClick={() => setPageFeedback(null)}
              className="text-xs font-semibold underline-offset-2 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </Alert>
      )}

      {/* Error Alert */}
      {fetchError && (
        <Alert variant="error" title="Failed to Load Courses">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mt-1">
            <span className="text-sm">{fetchError}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={loadCourses}
              disabled={isLoading}
              className="border-red-300 text-red-700 hover:bg-red-50"
            >
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {/* Quick Overview Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <InteractiveSummaryCard
          label="Total Degree Programs"
          value={courses.length}
          description="All configured programs"
          icon={<BookOpen className="h-5 w-5" />}
          accent="navy"
          selected={courseFilter === "all"}
          onClick={() => setCourseFilter("all")}
          ariaLabel={`Show all degree programs (${courses.length})`}
          disabled={isLoading}
        />
        <InteractiveSummaryCard
          label="Undergraduate Programs"
          value={undergraduateCount}
          description="B.Tech / Bachelor streams"
          icon={<GraduationCap className="h-5 w-5" />}
          accent="amber"
          selected={courseFilter === "undergraduate"}
          onClick={() =>
            setCourseFilter((prev) => (prev === "undergraduate" ? "all" : "undergraduate"))
          }
          ariaLabel={`Show undergraduate programs (${undergraduateCount})`}
          disabled={isLoading}
        />
        <InteractiveSummaryCard
          label="Postgraduate Programs"
          value={postgraduateCount}
          description="M.Tech / MBA streams"
          icon={<Award className="h-5 w-5" />}
          accent="purple"
          selected={courseFilter === "postgraduate"}
          onClick={() =>
            setCourseFilter((prev) => (prev === "postgraduate" ? "all" : "postgraduate"))
          }
          ariaLabel={`Show postgraduate programs (${postgraduateCount})`}
          disabled={isLoading}
        />
      </div>

      {/* Courses Table */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between w-full">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#F5A000]" />
              <CardTitle>Configured Academic Programs</CardTitle>
            </div>
            <div className="flex items-center gap-3 text-xs text-[#64748B]">
              <span aria-live="polite">
                {courseFilter !== "all"
                  ? `Showing ${visibleCourses.length} ${courseFilter} of ${courses.length} courses`
                  : `Total: ${courses.length} Courses`}
              </span>
              {courseFilter !== "all" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCourseFilter("all")}
                  className="rounded-md border-slate-300 bg-white px-3 font-medium text-[#123B5A] hover:border-slate-400 hover:bg-slate-50 hover:text-[#0D2B42] active:bg-slate-100 focus-visible:ring-2 focus-visible:ring-[#123B5A] focus-visible:ring-offset-2"
                >
                  Show all
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Program Title</TableHead>
                <TableHead>Degree Level</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Duration & Sems</TableHead>
                <TableHead>Total Credits</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-sm text-[#64748B]">
                    <div className="flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#F5A000]" />
                      <span>Loading courses...</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {visibleCourses.map((course) => (
                    <TableRow key={course.id}>
                      <TableCell>
                        <span className="font-mono text-xs font-bold bg-[#123B5A] text-white px-2 py-1 rounded whitespace-nowrap inline-block">
                          {course.code}
                        </span>
                      </TableCell>
                      <TableCell className="font-semibold text-[#1E293B]">
                        {course.name}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            course.degreeType === "Undergraduate"
                              ? "navy"
                              : course.degreeType === "Postgraduate"
                              ? "teal"
                              : "info"
                          }
                          size="sm"
                        >
                          {course.degreeType}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
                          <Building className="w-3.5 h-3.5 text-[#F5A000]" />
                          <span>{course.departmentName || "General"}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs font-medium text-[#1E293B]">
                          {course.durationYears} Years • {course.totalSemesters} Semesters
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs font-bold text-[#123B5A]">
                          {course.totalCredits} Credits
                        </span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenEditModal(course)}
                            disabled={isSubmitting}
                            title="Edit Course"
                          >
                            <Edit2 className="w-3.5 h-3.5 text-[#F5A000]" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(course.id, course.name)}
                            disabled={isSubmitting}
                            title="Delete Course"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-[#DC2626]" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {visibleCourses.length === 0 && (
                    <TableEmpty
                      colSpan={7}
                      message={courses.length === 0
                        ? "No courses or programs configured yet."
                        : `No ${courseFilter} programs are configured.`}
                    />
                  )}
                </>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Modal: Create / Edit Course */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => !isSubmitting && setIsModalOpen(false)}
        title={editingCourse ? `Edit Course (${editingCourse.code})` : "Create Academic Course"}
        description="Define course title, code, department association, and duration."
        maxWidth="lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleSubmit}
              disabled={isSubmitting}
              leftIcon={isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : undefined}
            >
              {isSubmitting
                ? "Saving..."
                : editingCourse
                ? "Update Course"
                : "Save Course"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError && (
            <Alert variant="error" title="Input Validation Error">
              {formError}
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Input
                label="Course / Program Full Title"
                required
                placeholder="e.g. Bachelor of Technology in Computer Science & Engineering"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <Input
              label="Course Code / Prefix"
              required
              placeholder="e.g. BTECH-CSE"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              helperText="Unique uppercase identifier"
            />

            <Select
              label="Degree Level / Type"
              required
              value={degreeType}
              options={degreeOptions}
              onChange={(e) => setDegreeType(e.target.value as DegreeType)}
            />

            <div className="sm:col-span-2">
              <Select
                label="Associated Department"
                value={departmentId}
                options={departmentOptions}
                onChange={(e) => setDepartmentId(e.target.value)}
                helperText="Primary academic department administering this curriculum (optional)"
              />
            </div>

            <Input
              label="Program Duration (Years)"
              type="number"
              required
              value={durationYears}
              onChange={(e) => setDurationYears(Number(e.target.value))}
            />

            <Input
              label="Total Semesters / Terms"
              type="number"
              required
              value={totalSemesters}
              onChange={(e) => setTotalSemesters(Number(e.target.value))}
            />

            <Input
              label="Total Graduation Credits"
              type="number"
              required
              value={totalCredits}
              onChange={(e) => setTotalCredits(Number(e.target.value))}
            />

            <div className="sm:col-span-2">
              <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
                Program Description (Optional)
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summary of course objectives, career prospects, and industry accreditation"
                className="w-full rounded-lg border border-[#CBD5E1] p-2.5 text-xs text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
