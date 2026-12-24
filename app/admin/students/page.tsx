"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import { useInstitution } from "@/lib/store";
import { useDebounce } from "@/lib/hooks/use-debounce";
import { downloadCentralExport } from "@/lib/utils/export-client";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import {
  Plus,
  Users,
  Search,
  UserCheck,
  UserX,
  Eye,
  Edit2,
  Phone,
  Mail,
  MapPin,
  HeartHandshake,
  History,
  Download,
  ArrowUpDown,
  KeyRound,
} from "lucide-react";
import { StudentItem, StudentStatus } from "@/types/institution";
import { PortalAccountStatus } from "@/lib/utils/credential-helpers";
import { StudentPdfImport } from "@/components/admin/StudentPdfImport";
import {
  StudentDocumentsPanel,
  StudentWithdrawalModal,
} from "@/components/admin/StudentDocumentsAndExitPanel";
import { StudentsGuardianManager } from "@/components/admin/StudentsGuardianManager";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";

const CredentialManagementModal = dynamic(
  () => import("@/components/admin/CredentialManagementModal").then((m) => m.CredentialManagementModal),
  { ssr: false }
);
const EmailDispatchModal = dynamic(
  () => import("@/components/admin/EmailDispatchModal").then((m) => m.EmailDispatchModal),
  { ssr: false }
);

export default function StudentsPage() {
  const {
    students,
    isStudentsLoading,
    studentsError,
    refreshStudents,
    addStudent,
    updateStudent,
    deactivateStudent,
    reactivateStudent,
    guardians,
    linkGuardianToStudent,
    unlinkGuardianFromStudent,
    departments,
    courses,
    classes,
    sections,
    academicYears,
    activeAcademicYear,
    institutionKind,
  } = useInstitution();
  const isSchool = institutionKind === "SCHOOL";

  // Search, Filters & Sorting
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    if (typeof window !== "undefined") {
      const qParam = new URLSearchParams(window.location.search).get("search");
      if (qParam) setSearchQuery(qParam);
    }
  }, []);
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [ayFilter, setAyFilter] = useState("ALL");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [courseFilter, setCourseFilter] = useState("ALL");
  const [classFilter, setClassFilter] = useState("ALL");
  const [sectionFilter, setSectionFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [summaryFilter, setSummaryFilter] = useState<"all" | "active" | "inactive" | "newAdmissions" | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [sortBy, setSortBy] = useState<"name" | "roll" | "date">("name");
  const [directoryView, setDirectoryView] = useState<"active" | "deactivated">("active");
  const [directorySection, setDirectorySection] = useState<"students" | "guardians">("students");
  const [currentPage, setCurrentPage] = useState(1);

  // Modal States
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentItem | null>(null);

  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<StudentItem | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "academics" | "guardians" | "documents" | "history" | "credentials">("overview");
  const [isWithdrawalModalOpen, setIsWithdrawalModalOpen] = useState(false);

  useEffect(() => {
    if (!isSchool && activeTab === "documents") {
      setActiveTab("overview");
    }
  }, [isSchool, activeTab]);

  const [isCredentialModalOpen, setIsCredentialModalOpen] = useState(false);
  const [credentialStudent, setCredentialStudent] = useState<StudentItem | null>(null);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailStudent, setEmailStudent] = useState<StudentItem | null>(null);

  const [isLinkGuardianModalOpen, setIsLinkGuardianModalOpen] = useState(false);
  const [selectedGuardianToLink, setSelectedGuardianToLink] = useState("");

  // Form State
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("2006-05-10");
  const [gender, setGender] = useState<"Male" | "Female" | "Other">("Male");
  const [bloodGroup, setBloodGroup] = useState("O+");
  const [category, setCategory] = useState("General");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("+91 ");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [state, setState] = useState("Karnataka");
  const [postalCode, setPostalCode] = useState("560001");

  const [selectedAYId, setSelectedAYId] = useState(activeAcademicYear?.id || academicYears[0]?.id || "");
  const [selectedDeptId, setSelectedDeptId] = useState(departments[0]?.id || "");
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id || "");
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id || "");
  const [selectedSectionId, setSelectedSectionId] = useState(sections[0]?.id || "");
  const [batch, setBatch] = useState("2026-2030");
  const [rollNumber, setRollNumber] = useState("");
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [admissionDate, setAdmissionDate] = useState(new Date().toISOString().split("T")[0]);
  const [status, setStatus] = useState<StudentStatus>("Active");

  const [formError, setFormError] = useState("");

  // ---- Filter option sources ----
  // Master records are the primary source, but when the academics master APIs
  // return empty (or are not loaded), fall back to the actual relationships
  // carried by the loaded students. Never duplicates a master record (dedupe by id).
  const ayOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const ay of academicYears) map.set(ay.id, { id: ay.id, name: ay.name });
    for (const s of students) {
      if (s.academicYearId) map.set(s.academicYearId, { id: s.academicYearId, name: s.academicYearName || "Current" });
    }
    return [...map.values()];
  }, [academicYears, students]);

  const deptOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; code?: string }>();
    for (const d of departments) map.set(d.id, { id: d.id, name: d.name, code: d.code });
    for (const s of students) {
      if (s.departmentId) map.set(s.departmentId, { id: s.departmentId, name: s.departmentName || "General" });
    }
    return [...map.values()];
  }, [departments, students]);

  const courseOptionsAll = useMemo(() => {
    const map = new Map<string, any>();
    for (const c of courses) map.set(c.id, { id: c.id, name: c.name, code: c.code, departmentId: c.departmentId });
    for (const s of students) {
      if (s.courseId) map.set(s.courseId, { id: s.courseId, name: s.courseName || "Course", code: undefined, departmentId: s.departmentId });
    }
    return [...map.values()];
  }, [courses, students]);

  const classOptionsAll = useMemo(() => {
    const map = new Map<string, any>();
    for (const c of classes) map.set(c.id, { id: c.id, name: c.name, courseId: c.courseId, academicYearId: c.academicYearId });
    for (const s of students) {
      if (s.classId) map.set(s.classId, { id: s.classId, name: s.className || "Class", courseId: s.courseId, academicYearId: s.academicYearId });
    }
    return [...map.values()];
  }, [classes, students]);

  const sectionOptionsAll = useMemo(() => {
    const map = new Map<string, any>();
    for (const sec of sections) map.set(sec.id, { id: sec.id, name: sec.name, classId: sec.classId });
    for (const s of students) {
      if (s.sectionId) map.set(s.sectionId, { id: s.sectionId, name: s.sectionName || "Section", classId: s.classId });
    }
    return [...map.values()];
  }, [sections, students]);

  // ---- Dependent dropdown availability ----
  const availableCourses = useMemo(() => {
    if (deptFilter === "ALL") return courseOptionsAll;
    return courseOptionsAll.filter((c) => c.departmentId === deptFilter);
  }, [courseOptionsAll, deptFilter]);

  const availableClasses = useMemo(() => {
    const deptCourseIds = new Set(
      (deptFilter === "ALL" ? courseOptionsAll : courseOptionsAll.filter((c) => c.departmentId === deptFilter)).map((c) => c.id)
    );
    return classOptionsAll.filter((c) => {
      if (ayFilter !== "ALL" && c.academicYearId !== ayFilter) return false;
      if (deptFilter !== "ALL" && !deptCourseIds.has(c.courseId)) return false;
      if (courseFilter !== "ALL" && c.courseId !== courseFilter) return false;
      return true;
    });
  }, [classOptionsAll, courseOptionsAll, ayFilter, deptFilter, courseFilter]);

  const availableSections = useMemo(() => {
    const classIds = new Set(availableClasses.map((c) => c.id));
    if (classFilter === "ALL") {
      return sectionOptionsAll.filter((s) => classIds.has(s.classId));
    }
    return sectionOptionsAll.filter((s) => s.classId === classFilter);
  }, [sectionOptionsAll, availableClasses, classFilter]);

  // Reset invalid dependent selections when a parent filter changes.
  useEffect(() => {
    if (courseFilter !== "ALL" && !availableCourses.some((c) => c.id === courseFilter)) {
      setCourseFilter("ALL");
    }
  }, [availableCourses, courseFilter]);
  useEffect(() => {
    if (classFilter !== "ALL" && !availableClasses.some((c) => c.id === classFilter)) {
      setClassFilter("ALL");
    }
  }, [availableClasses, classFilter]);
  useEffect(() => {
    if (sectionFilter !== "ALL" && !availableSections.some((s) => s.id === sectionFilter)) {
      setSectionFilter("ALL");
    }
  }, [availableSections, sectionFilter]);

  // Apply search and academic placement filters before directory and KPI filters.
  const studentsMatchingFilters = useMemo(() => {
    const result = students.filter((s) => {
      const query = debouncedSearchQuery.toLowerCase();
      const matchesSearch =
        debouncedSearchQuery === "" ||
        s.fullName.toLowerCase().includes(query) ||
        s.studentId.toLowerCase().includes(query) ||
        s.admissionNumber.toLowerCase().includes(query) ||
        s.rollNumber.toLowerCase().includes(query) ||
        s.email.toLowerCase().includes(query) ||
        s.phone.includes(debouncedSearchQuery);

      const matchesAy = ayFilter === "ALL" || s.academicYearId === ayFilter;
      const selectedDept = departments.find((d) => d.id === deptFilter);
      const studentCourse = s.courseId ? courses.find((c) => c.id === s.courseId) : null;
      const effectiveDeptId = s.departmentId || studentCourse?.departmentId || "";
      const matchesDept =
        deptFilter === "ALL" ||
        effectiveDeptId === deptFilter ||
        (selectedDept &&
          s.departmentName &&
          (s.departmentName.toLowerCase() === selectedDept.name.toLowerCase() ||
            s.departmentName.toLowerCase() === selectedDept.code?.toLowerCase()));
      const matchesCourse = courseFilter === "ALL" || s.courseId === courseFilter;
      const matchesClass = classFilter === "ALL" || s.classId === classFilter;
      const matchesSection = sectionFilter === "ALL" || s.sectionId === sectionFilter;
      const matchesStatus =
        statusFilter === "ALL" ||
        String(s.status).toUpperCase() === statusFilter.toUpperCase();

      return (
        matchesSearch &&
        matchesAy &&
        matchesDept &&
        matchesCourse &&
        matchesClass &&
        matchesSection &&
        matchesStatus
      );
    });

    return result;
  }, [
    students,
    debouncedSearchQuery,
    ayFilter,
    deptFilter,
    courseFilter,
    classFilter,
    sectionFilter,
    statusFilter,
  ]);

  const admissionCycle = useMemo(() => {
    const cycleId = ayFilter !== "ALL" ? ayFilter : activeAcademicYear?.id;
    if (!cycleId) return null;
    return academicYears.find((year) => year.id === cycleId) ??
      (activeAcademicYear?.id === cycleId ? activeAcademicYear : null);
  }, [academicYears, activeAcademicYear, ayFilter]);

  const isNewAdmission = useCallback((student: StudentItem) => {
    const cycleId = ayFilter !== "ALL" ? ayFilter : activeAcademicYear?.id;
    if (!admissionCycle) return Boolean(cycleId && student.academicYearId === cycleId);
    if (!student.admissionDate) return false;
    const admissionTimestamp = new Date(student.admissionDate).getTime();
    const cycleStart = new Date(admissionCycle.startDate).getTime();
    const cycleEnd = new Date(admissionCycle.endDate).getTime();
    if (Number.isFinite(admissionTimestamp) && Number.isFinite(cycleStart) &&
      Number.isFinite(cycleEnd)) {
      return admissionTimestamp >= cycleStart && admissionTimestamp <= cycleEnd;
    }
    return Boolean(cycleId && student.academicYearId === cycleId);
  }, [activeAcademicYear, admissionCycle, ayFilter]);

  // Summary cards intentionally take precedence over the two directory tabs so their
  // result sets are not accidentally narrowed by whichever tab was previously selected.
  const filteredStudents = useMemo(() => {
    const result = studentsMatchingFilters.filter((student) => {
      if (summaryFilter === "all") return true;
      if (summaryFilter === "active") return student.status === "Active";
      if (summaryFilter === "inactive") return student.status === "Inactive" || student.status === "Suspended";
      if (summaryFilter === "newAdmissions") return isNewAdmission(student);
      if (directoryView === "active") return student.status === "Active";
      return student.status === "Inactive";
    });

    result.sort((a, b) => {
      if (sortBy === "name") {
        return a.fullName.localeCompare(b.fullName);
      } else if (sortBy === "roll") {
        return a.rollNumber.localeCompare(b.rollNumber);
      } else if (sortBy === "date") {
        return new Date(b.admissionDate).getTime() - new Date(a.admissionDate).getTime();
      }
      return 0;
    });

    return result;
  }, [
    studentsMatchingFilters,
    directoryView,
    summaryFilter,
    isNewAdmission,
    sortBy,
  ]);

  // KPI totals follow the ordinary filters, independent of directory and KPI selections.
  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let newlyAdmitted = 0;
    for (const s of studentsMatchingFilters) {
      if (s.status === "Active") active += 1;
      else if (s.status === "Inactive" || s.status === "Suspended") inactive += 1;
      if (isNewAdmission(s)) newlyAdmitted += 1;
    }
    return {
      total: studentsMatchingFilters.length,
      active,
      inactive,
      newlyAdmitted,
    };
  }, [studentsMatchingFilters, isNewAdmission]);

  const directoryCounts = useMemo(() => ({
    active: studentsMatchingFilters.filter((student) => student.status === "Active").length,
    deactivated: studentsMatchingFilters.filter((student) => student.status === "Inactive").length,
  }), [studentsMatchingFilters]);

  const guardiansById = useMemo(() => {
    const map = new Map<string, (typeof guardians)[number]>();
    for (const g of guardians) {
      map.set(g.id, g);
    }
    return map;
  }, [guardians]);

  const PAGE_SIZE = 50;
  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStudents = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredStudents.slice(start, start + PAGE_SIZE);
  }, [filteredStudents, safePage]);

  // ---- Section-wise grouping (Phase 4) ----
  const sectionKeyOf = (s: StudentItem): string => {
    if (!s.classId) return "NO_CLASS";
    if (!s.sectionId) return `UNASSIGNED::${s.classId}`;
    return `SEC::${s.sectionId}`;
  };
  const sectionLabelOf = (s: StudentItem): string => {
    const cls = s.className || "Class";
    if (!s.classId) return "Students without a class";
    if (!s.sectionId) return `Unassigned section — ${cls}`;
    return `${cls} — ${s.sectionName || "Section"}`;
  };

  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of filteredStudents) {
      const key = sectionKeyOf(s);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [filteredStudents]);

  const groupedPage = useMemo(() => {
    const entries: Array<
      | { type: "group"; key: string; label: string; count: number }
      | { type: "row"; student: StudentItem }
    > = [];
    const groups = new Map<string, { firstStudent: StudentItem; students: StudentItem[] }>();

    // Sorting can interleave students from the same section. Coalesce the page
    // by section before emitting headings so each section key appears once.
    for (const stu of paginatedStudents) {
      const key = sectionKeyOf(stu);
      const group = groups.get(key);
      if (group) {
        group.students.push(stu);
      } else {
        groups.set(key, { firstStudent: stu, students: [stu] });
      }
    }

    for (const [key, group] of groups) {
      entries.push({
        type: "group",
        key,
        label: sectionLabelOf(group.firstStudent),
        count: groupCounts.get(key) || 0,
      });
      for (const student of group.students) {
        entries.push({ type: "row", student });
      }
    }

    return entries;
  }, [paginatedStudents, groupCounts]);

  // Configured sections (institution-scoped) that currently have no matching students.
  const emptyConfiguredSections = useMemo(() => {
    const occupied = new Set(
      filteredStudents.map((s) => s.sectionId).filter((id): id is string => Boolean(id))
    );
    return availableSections
      .filter((sec) => !occupied.has(sec.id))
      .map((sec) => ({
        id: sec.id,
        label: sec.name,
        className: classOptionsAll.find((c) => c.id === sec.classId)?.name || "Class",
      }));
  }, [availableSections, filteredStudents, classOptionsAll]);

  // Export the current (filtered) student list via the central export API.
  const handleExport = async () => {
    setExporting(true);
    setExportMsg(null);
    try {
      await downloadCentralExport(
        "students",
        {
          search: debouncedSearchQuery || undefined,
          status: statusFilter !== "ALL" ? statusFilter : undefined,
          courseId: courseFilter !== "ALL" ? courseFilter : undefined,
          departmentId: deptFilter !== "ALL" ? deptFilter : undefined,
        },
        "students"
      );
      setExportMsg({ type: "success", text: "Export downloaded." });
    } catch (err: any) {
      setExportMsg({ type: "error", text: err?.message || "Export failed." });
    } finally {
      setExporting(false);
    }
  };

  // Open Add Student Modal
  const handleOpenAddModal = () => {
    setEditingStudent(null);
    setFirstName("");
    setLastName("");
    setDob("2006-05-10");
    setGender("Male");
    setBloodGroup("O+");
    setCategory("General");
    setEmail("");
    setPhone("+91 ");
    setAddressLine("");
    setCity("Bengaluru");
    setState("Karnataka");
    setPostalCode("560001");

    setSelectedAYId(activeAcademicYear?.id || academicYears[0]?.id || "");
    const firstDept = departments[0];
    setSelectedDeptId(firstDept?.id || "");
    const matchingCourses = courses.filter((c) => c.departmentId === firstDept?.id);
    const firstCourse = matchingCourses[0] || courses[0];
    setSelectedCourseId(firstCourse?.id || "");
    const matchingClasses = classes.filter((c) => c.courseId === firstCourse?.id);
    const firstClass = matchingClasses[0] || classes[0];
    setSelectedClassId(firstClass?.id || "");
    const matchingSections = sections.filter((s) => s.classId === firstClass?.id);
    setSelectedSectionId(matchingSections[0]?.id || "");

    setBatch("2026-2030");
    setRollNumber("");
    setAdmissionNumber("");
    setAdmissionDate(new Date().toISOString().split("T")[0]);
    setStatus("Active");
    setFormError("");
    setIsFormModalOpen(true);
  };

  // Open Edit Student Modal
  const handleOpenEditModal = (stu: StudentItem) => {
    setEditingStudent(stu);
    setFirstName(stu.firstName);
    setLastName(stu.lastName);
    setDob(stu.dob);
    setGender(stu.gender);
    setBloodGroup(stu.bloodGroup || "O+");
    setCategory(stu.category || "General");
    setEmail(stu.email);
    setPhone(stu.phone);
    setAddressLine(stu.addressLine);
    setCity(stu.city);
    setState(stu.state);
    setPostalCode(stu.postalCode);

    setSelectedAYId(stu.academicYearId);
    setSelectedDeptId(stu.departmentId);
    setSelectedCourseId(stu.courseId);
    setSelectedClassId(stu.classId);
    setSelectedSectionId(stu.sectionId || "");
    setBatch(stu.batch);
    setRollNumber(stu.rollNumber);
    setAdmissionNumber(stu.admissionNumber);
    setAdmissionDate(stu.admissionDate);
    setStatus(stu.status);
    setFormError("");
    setIsFormModalOpen(true);
  };

  // Open Profile View Modal
  const handleOpenProfile = (stu: StudentItem) => {
    setSelectedStudent(stu);
    setActiveTab("overview");
    setIsProfileModalOpen(true);
  };

  // Submit Student Form
  const [isSubmitting, setIsSubmitting] = useState(false);
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!firstName.trim() || !lastName.trim()) {
      setFormError("Student first name and last name are required.");
      return;
    }
    if (!email.trim() || !email.includes("@")) {
      setFormError("A valid email address is required.");
      return;
    }
    if (!phone.trim() || phone.trim() === "+91") {
      setFormError("Student contact phone number is required.");
      return;
    }

    setIsSubmitting(true);

    try {
      const deptObj = departments.find((d) => d.id === selectedDeptId);
      const courseObj = courses.find((c) => c.id === selectedCourseId);
      const classObj = classes.find((c) => c.id === selectedClassId);
      const secObj = sections.find((s) => s.id === selectedSectionId);
      const ayObj = academicYears.find((ay) => ay.id === selectedAYId);

      if (editingStudent) {
        const response = await adminFetch("/api/admin/students", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingStudent.id,
            fullName: `${firstName.trim()} ${lastName.trim()}`,
            email: email.trim(),
            phone: phone.trim(),
            gender,
            status,
            bloodGroup,
            category,
            addressLine: addressLine.trim(),
            city: city.trim(),
            state: state.trim(),
            postalCode: postalCode.trim(),
            academicYearId: selectedAYId || undefined,
            departmentId: selectedDeptId || undefined,
            courseId: selectedCourseId || undefined,
            classId: selectedClassId || undefined,
            sectionId: selectedSectionId || undefined,
            batch,
            rollNumber: rollNumber.trim() || editingStudent.rollNumber,
            admissionNumber: admissionNumber.trim() || editingStudent.admissionNumber,
            admissionDate,
          }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || !result.data) {
          throw new Error(result?.error || result?.message || "Student changes could not be saved.");
        }

        updateStudent(editingStudent.id, {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          dob,
          gender,
          bloodGroup,
          category,
          email: result.data.email ?? email.trim(),
          portalEmail: result.data.user?.email ?? result.data.email ?? email.trim(),
          phone: phone.trim(),
          addressLine: addressLine.trim(),
          city: city.trim(),
          state: state.trim(),
          postalCode: postalCode.trim(),
          academicYearId: selectedAYId,
          academicYearName: ayObj?.name || "2026-2027",
          departmentId: selectedDeptId,
          departmentName: deptObj?.name || "Department",
          courseId: selectedCourseId,
          courseName: courseObj?.name || "Course",
          classId: selectedClassId,
          className: classObj?.name || "Class",
          sectionId: selectedSectionId,
          sectionName: secObj?.name || "Section A",
          batch,
          rollNumber: rollNumber.trim() || editingStudent.rollNumber,
          admissionNumber: admissionNumber.trim() || editingStudent.admissionNumber,
          admissionDate,
          status,
        });
      } else {
        const nextIdx = students.length + 1;
        const deptPrefix = deptObj?.name ? deptObj.name.substring(0, 3).toUpperCase() : "GEN";
        const genRoll = rollNumber.trim() || `26${deptPrefix}${String(nextIdx).padStart(3, "0")}`;
        const genAdm = admissionNumber.trim() || `ADM-2026-${String(nextIdx + 100).padStart(4, "0")}`;

        const res = await adminFetch("/api/admin/students", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            fullName: `${firstName.trim()} ${lastName.trim()}`,
            email: email.trim(),
            rollNumber: genRoll,
            admissionNumber: genAdm,
            phone: phone.trim(),
            gender,
            dateOfBirth: dob,
            courseId: selectedCourseId || undefined,
            academicYearId: selectedAYId || undefined,
            classId: selectedClassId || undefined,
            sectionId: selectedSectionId || undefined,
            departmentId: selectedDeptId || undefined,
            bloodGroup,
            category,
            addressLine: addressLine.trim() || undefined,
            city: city.trim() || undefined,
            state: state.trim() || undefined,
            postalCode: postalCode.trim() || undefined,
            admissionDate: admissionDate || undefined,
            batch: batch || undefined,
            status: status || undefined,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || "Failed to create student on server.");
        }

        await refreshStudents();
        loadStudentsFromApi();
      }

      setIsFormModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || "Failed to save student.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Link Guardian Action
  const handleExecuteLinkGuardian = () => {
    if (!selectedStudent || !selectedGuardianToLink) return;

    linkGuardianToStudent(selectedStudent.id, selectedGuardianToLink);
    // Refresh local selectedStudent
    setSelectedStudent((prev) =>
      prev
        ? {
            ...prev,
            guardianIds: [...prev.guardianIds, selectedGuardianToLink],
          }
        : null
    );
    setIsLinkGuardianModalOpen(false);
    setSelectedGuardianToLink("");
  };

  // Helper Status Badge
  const getStudentStatusBadge = (st: StudentStatus) => {
    switch (String(st).toUpperCase()) {
      case "ACTIVE":
        return <Badge variant="success">Active</Badge>;
      case "INACTIVE":
        return <Badge variant="neutral">Inactive</Badge>;
      case "SUSPENDED":
        return <Badge variant="error">Suspended</Badge>;
      case "ALUMNI":
        return <Badge variant="navy">Alumni</Badge>;
      case "TRANSFERRED":
        return <Badge variant="warning">Transferred</Badge>;
      case "WITHDRAWN":
        return <Badge variant="error">Withdrawn</Badge>;
      case "GRADUATED":
        return <Badge variant="navy">Graduated</Badge>;
      case "ON LEAVE":
      case "ON_LEAVE":
        return <Badge variant="info">On Leave</Badge>;
      default:
        return <Badge variant="neutral">{st}</Badge>;
    }
  };

  const getStudentPortalBadge = (stu: StudentItem) => {
    const status = stu.portalStatus || (stu.portalAccess ? "ACTIVE" : "NOT_CREATED");
    switch (status) {
      case "ACTIVE":
        return <Badge variant="success" size="sm">Active Portal</Badge>;
      case "DISABLED":
        return <Badge variant="error" size="sm">Disabled</Badge>;
      case "NOT_CREATED":
      default:
        return <Badge variant="neutral" size="sm">No Account</Badge>;
    }
  };

  const handleOpenCredentialModal = (stu: StudentItem) => {
    setCredentialStudent(stu);
    setIsCredentialModalOpen(true);
  };

  const updateStudentRef = useRef(updateStudent);
  useEffect(() => {
    updateStudentRef.current = updateStudent;
  });

  const refreshBatchStatus = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/credentials?type=batch&entityType=STUDENT");
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && json.data) {
        Object.entries(json.data as Record<string, any>).forEach(([id, statusInfo]) => {
          updateStudentRef.current(id, {
            portalStatus: statusInfo.portalStatus,
            portalAccess: statusInfo.isActive,
            portalUserId: statusInfo.userId,
            portalEmail: statusInfo.email || undefined,
            lastLoginAt: statusInfo.lastLoginAt,
          });
        });
      }
    } catch (err) {
      console.warn("Failed to fetch batch student credential status:", err);
    }
  }, []);

  useEffect(() => {
    refreshBatchStatus();
  }, [refreshBatchStatus]);

  const loadStudentsFromApi = useCallback(async () => {
    try {
      await refreshStudents();
    } catch (err) {
      console.warn("Could not sync students from server:", err);
    }
  }, [refreshStudents]);

  useEffect(() => {
    loadStudentsFromApi();
  }, [loadStudentsFromApi]);

  useEffect(() => {
    const handleImportComplete = () => {
      void loadStudentsFromApi();
      void refreshBatchStatus();
    };
    window.addEventListener("sst:student-import-complete", handleImportComplete);
    return () => window.removeEventListener("sst:student-import-complete", handleImportComplete);
  }, [loadStudentsFromApi, refreshBatchStatus]);

  const handleCredentialStatusUpdated = (entityId: string, updatedStatus: PortalAccountStatus, userId?: string) => {
    updateStudent(entityId, {
      portalStatus: updatedStatus as any,
      portalAccess: updatedStatus === "ACTIVE",
      portalUserId: userId,
    });
    if (selectedStudent && selectedStudent.id === entityId) {
      setSelectedStudent((prev) =>
        prev
          ? {
              ...prev,
              portalStatus: updatedStatus as any,
              portalAccess: updatedStatus === "ACTIVE",
              portalUserId: userId,
            }
          : null
      );
    }
    if (credentialStudent && credentialStudent.id === entityId) {
      setCredentialStudent((prev) =>
        prev
          ? {
              ...prev,
              portalStatus: updatedStatus as any,
              portalAccess: updatedStatus === "ACTIVE",
              portalUserId: userId,
            }
          : null
      );
    }
    refreshBatchStatus();
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B]">
            Students
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Maintain student profiles, class cohort allocations, and academic histories.
          </p>
        </div>
      </div>

      <div role="group" aria-label="Student directory sections" className="flex w-full max-w-md rounded-lg border border-slate-200 bg-slate-50 p-1">
        <button
          type="button"
          aria-pressed={directorySection === "students"}
          onClick={() => setDirectorySection("students")}
          className={`flex-1 rounded-md px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A000] ${directorySection === "students" ? "bg-white text-[#123B5A] shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
        >
          Students
        </button>
        <button
          type="button"
          aria-pressed={directorySection === "guardians"}
          onClick={() => setDirectorySection("guardians")}
          className={`flex-1 rounded-md px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A000] ${directorySection === "guardians" ? "bg-white text-[#123B5A] shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
        >
          Guardians
        </button>
      </div>

      {directorySection === "students" ? (
      <>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <InteractiveSummaryCard
          label="Total Enrolled Students"
          value={stats.total}
          description="Across All Programs & Semesters"
          icon={<Users className="h-5 w-5" />}
          accent="navy"
          selected={summaryFilter === "all"}
          onClick={() => {
            setSummaryFilter("all");
            setCurrentPage(1);
          }}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Active Students"
          value={stats.active}
          description="Regularly Attending"
          icon={<UserCheck className="h-5 w-5" />}
          accent="green"
          selected={summaryFilter === "active"}
          onClick={() => {
            setSummaryFilter("active");
            setCurrentPage(1);
          }}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Inactive / On Leave"
          value={stats.inactive}
          description="Preserved Academic Records"
          icon={<UserX className="h-5 w-5" />}
          accent="slate"
          selected={summaryFilter === "inactive"}
          onClick={() => {
            setSummaryFilter("inactive");
            setCurrentPage(1);
          }}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label={admissionCycle ? `New Admissions (${admissionCycle.name})` : "New Admissions"}
          value={stats.newlyAdmitted}
          description={admissionCycle ? "Admitted during this academic year" : "No academic year configured"}
          icon={<Plus className="h-5 w-5" />}
          accent="teal"
          selected={summaryFilter === "newAdmissions"}
          onClick={() => {
            setSummaryFilter("newAdmissions");
            setCurrentPage(1);
          }}
          preventTextSelection
        />
      </div>
      {/* Search, Filter & Sort Controls */}
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8">
            <div className="relative min-w-0 sm:col-span-2 lg:col-span-2 2xl:col-span-2">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                placeholder="Search by student name, Student ID, Admission No, Roll No, or email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search Students"
                className="h-10 w-full rounded-md border border-[#E2E8F0] bg-white py-2 pl-10 pr-3 text-sm text-[#1E293B] placeholder:text-slate-400 focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              />
            </div>

            <select
                aria-label="Academic Year"
                value={ayFilter}
                onChange={(e) => setAyFilter(e.target.value)}
                className="h-10 w-full min-w-0 truncate rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Academic Years</option>
                {ayOptions.length === 0 && <option disabled>No academic years found</option>}
                {ayOptions.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name}
                  </option>
                ))}
            </select>

            <select
                aria-label="Department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="h-10 w-full min-w-0 truncate rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Departments</option>
                {deptOptions.length === 0 && <option disabled>No departments found</option>}
                {deptOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code || d.name}
                  </option>
                ))}
            </select>

            <select
                aria-label="Course"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="h-10 w-full min-w-0 truncate rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Courses</option>
                {availableCourses.length === 0 && <option disabled>No courses found</option>}
                {availableCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code || c.name}
                  </option>
                ))}
            </select>

            <select
                aria-label="Class"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="h-10 w-full min-w-0 truncate rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Classes</option>
                {availableClasses.length === 0 && <option disabled>No classes found</option>}
                {availableClasses.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
            </select>

            <select
                aria-label="Section"
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className="h-10 w-full min-w-0 truncate rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Sections</option>
                {availableSections.length === 0 && <option disabled>No sections found</option>}
                {availableSections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.name}
                  </option>
                ))}
            </select>

            <select
                aria-label="Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 w-full min-w-0 rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Suspended">Suspended</option>
                {isSchool && <option value="Transferred">Transferred</option>}
                {isSchool && <option value="Withdrawn">Withdrawn</option>}
                {isSchool && <option value="Graduated">Graduated / Alumni</option>}
                <option value="Alumni">Alumni</option>
            </select>
          </div>

          <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center">
            <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-600 sm:w-64">
              <ArrowUpDown className="h-4 w-4 shrink-0 text-[#64748B]" />
              <select
                aria-label="Sort students"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "name" | "roll" | "date")}
                className="h-10 w-full rounded-md border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="name">Sort: Name (A-Z)</option>
                <option value="roll">Sort: Roll No</option>
                <option value="date">Sort: Admission Date</option>
              </select>
            </label>
            <div className="flex flex-col gap-2 sm:ml-auto sm:flex-row sm:items-center">
              {(searchQuery ||
                ayFilter !== "ALL" ||
                deptFilter !== "ALL" ||
                courseFilter !== "ALL" ||
                classFilter !== "ALL" ||
                sectionFilter !== "ALL" ||
                statusFilter !== "ALL" ||
                summaryFilter !== null) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setAyFilter("ALL");
                    setDeptFilter("ALL");
                    setCourseFilter("ALL");
                    setClassFilter("ALL");
                    setSectionFilter("ALL");
                    setStatusFilter("ALL");
                    setSummaryFilter(null);
                    setCurrentPage(1);
                  }}
                  className="h-10 rounded-md px-4 text-sm text-[#DC2626]"
                >
                  Reset filters
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={exporting} onClick={handleExport} className="h-10 rounded-md px-4 text-sm">
                <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {exporting ? "Exporting…" : "Export CSV"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      {exportMsg && (
        <Alert variant={exportMsg.type === "error" ? "error" : "success"} className="mt-3">
          {exportMsg.text}
        </Alert>
      )}

      {/* Main Student Table */}
      <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
        <CardHeader className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <span>{summaryFilter === "all" ? "All Enrolled Students" : summaryFilter === "active" ? "Active Students" : summaryFilter === "inactive" ? "Inactive / On Leave" : summaryFilter === "newAdmissions" ? "New Admissions" : directoryView === "active" ? "Student Directory" : "Deactivated Students"}</span>
            <span className="text-xs font-normal text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
              {filteredStudents.length} students
            </span>
          </CardTitle>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <StudentPdfImport />
            <div role="group" aria-label="Student directory views" className="inline-flex w-full rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs sm:w-auto">
              <button
                type="button"
                aria-pressed={directoryView === "active" && summaryFilter === null}
                onClick={() => {
                  setDirectoryView("active");
                  setSummaryFilter(null);
                  setCurrentPage(1);
                }}
                className={`flex-1 rounded-md px-3 py-1 font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A000] focus-visible:ring-offset-1 sm:flex-none ${
                  directoryView === "active" && summaryFilter === null
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Active Students ({directoryCounts.active})
              </button>
              <button
                type="button"
                aria-pressed={directoryView === "deactivated" && summaryFilter === null}
                onClick={() => {
                  setDirectoryView("deactivated");
                  setSummaryFilter(null);
                  setCurrentPage(1);
                }}
                className={`flex-1 rounded-md px-3 py-1 font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A000] focus-visible:ring-offset-1 sm:flex-none ${
                  directoryView === "deactivated" && summaryFilter === null
                    ? "bg-slate-800 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Deactivated Students ({directoryCounts.deactivated})
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Admission No / Student ID</TableHead>
                <TableHead>Student Name</TableHead>
                <TableHead>Cohort Placement</TableHead>
                <TableHead>Linked Guardians</TableHead>
                <TableHead>Portal Access</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isStudentsLoading && students.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-xs text-slate-500">
                    Loading student directory...
                  </TableCell>
                </TableRow>
              ) : studentsError ? (
                <TableEmpty
                  colSpan={7}
                  message={studentsError || "Unable to load student records."}
                />
              ) : paginatedStudents.length === 0 ? (
                <TableEmpty
                  colSpan={7}
                  message="No students found matching your search and filter criteria."
                />
              ) : (
                groupedPage.map((entry) => {
                  if (entry.type === "group") {
                    return (
                      <TableRow key={`grp-${entry.key}`} className="bg-slate-50">
                        <TableCell colSpan={7} className="py-1.5 px-4">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                              {entry.label}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500 bg-slate-200 px-2 py-0.5 rounded-full">
                              {entry.count} student{entry.count === 1 ? "" : "s"}
                            </span>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  }
                  const stu = entry.student;
                  const linkedGuardianList = stu.guardianIds
                    .map((gid) => guardiansById.get(gid))
                    .filter((g): g is NonNullable<typeof g> => Boolean(g));

                  return (
                    <TableRow key={stu.id}>
                      {/* Prefer admission number; fall back to student ID, then roll number. */}
                      <TableCell>
                        <button
                          type="button"
                          data-button-style="preserve"
                          onClick={() => handleOpenProfile(stu)}
                          className="font-mono text-xs font-bold text-[#123B5A] bg-[#EFF6FF] hover:bg-sky-100 px-2 py-0.5 rounded-[6px] border border-[#BFDBFE] whitespace-nowrap inline-block cursor-pointer"
                        >
                          {stu.admissionNumber?.trim() || stu.studentId?.trim() || stu.rollNumber?.trim() || "—"}
                        </button>
                        <span className="text-[10px] text-[#94A3B8] block whitespace-nowrap">Admitted: {stu.admissionDate}</span>
                      </TableCell>

                      {/* Name & Contact */}
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-[#123B5A] text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {stu.firstName[0]}
                            {stu.lastName[0]}
                          </div>
                          <div>
                            <button
                              type="button"
                              data-button-style="preserve"
                              onClick={() => handleOpenProfile(stu)}
                              className="font-semibold text-[#1E293B] hover:text-[#123B5A] hover:underline block text-left cursor-pointer"
                            >
                              {stu.fullName}
                            </button>
                            <span className="text-[11px] text-[#64748B] block truncate max-w-[180px]">
                              {stu.email}
                            </span>
                          </div>
                        </div>
                      </TableCell>

                      {/* Cohort Placement */}
                      <TableCell>
                        <span className="font-semibold text-[#1E293B] text-xs block truncate max-w-[200px]">
                          {stu.className} {stu.sectionName ? `(${stu.sectionName})` : ""}
                        </span>
                        <span className="text-[11px] text-[#64748B] block truncate max-w-[200px]">
                          {stu.courseName} • {stu.batch}
                        </span>
                      </TableCell>

                      {/* Guardians */}
                      <TableCell>
                        {linkedGuardianList.length > 0 ? (
                          <div className="flex flex-col gap-0.5">
                            {linkedGuardianList.map((g) => (
                              <span
                                key={g.id}
                                className="text-[11px] text-[#1E293B] font-medium flex items-center gap-1"
                              >
                                <HeartHandshake className="w-3 h-3 text-[#14B8A6]" />
                                <span>{g.fullName} ({g.relationship})</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#94A3B8] italic">No guardian linked</span>
                        )}
                      </TableCell>

                      {/* Portal Access */}
                      <TableCell>{getStudentPortalBadge(stu)}</TableCell>

                      {/* Status */}
                      <TableCell>{getStudentStatusBadge(stu.status)}</TableCell>

                      {/* Actions */}
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2 whitespace-nowrap">
                          <button data-icon-only="true"
                            type="button"
                            onClick={() => handleOpenCredentialModal(stu)}
                            className="inline-flex shrink-0 items-center justify-center text-[#64748B] hover:text-[#123B5A] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                            title="Manage Portal Credentials & Access"
                          >
                            <KeyRound className="w-4 h-4 text-[#F5A000]" />
                          </button>

                          <button data-icon-only="true"
                            type="button"
                            onClick={() => {
                              setEmailStudent(stu);
                              setIsEmailModalOpen(true);
                            }}
                            className="inline-flex shrink-0 items-center justify-center text-[#64748B] hover:text-[#123B5A] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                            title="Send Direct Email / Onboarding Invitation"
                          >
                            <Mail className="w-4 h-4 text-[#123B5A]" />
                          </button>

                          <button data-icon-only="true"
                            type="button"
                            onClick={() => handleOpenProfile(stu)}
                            className="inline-flex shrink-0 items-center justify-center text-[#64748B] hover:text-[#F5A000] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                            title="View Full Profile"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          <button data-icon-only="true"
                            type="button"
                            onClick={() => handleOpenEditModal(stu)}
                            className="inline-flex shrink-0 items-center justify-center text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                            title="Edit Student"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>

                          <button data-icon-only="true"
                            type="button"
                            onClick={async () => {
                              if (stu.status === "Active") {
                                if (!confirm(`Deactivate student ${stu.fullName} (${stu.studentId})? Academic records will be safely preserved.`)) return;
                                const result = await deactivateStudent(stu.id);
                                if (!result.success) {
                                  alert(result.message || "Failed to deactivate student.");
                                }
                              } else if (stu.status === "Inactive") {
                                if (!confirm(`Reactivate student ${stu.fullName} (${stu.studentId})? This will restore portal login access.`)) return;
                                const result = await reactivateStudent(stu.id);
                                if (!result.success) {
                                  alert(result.message || "Failed to reactivate student.");
                                }
                              }
                            }}
                            disabled={stu.status !== "Active" && stu.status !== "Inactive"}
                            className={`inline-flex shrink-0 items-center justify-center transition-colors ${
                              stu.status === "Active"
                                ? "text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                                : stu.status === "Inactive"
                                  ? "text-[#16A34A] hover:bg-[#DCFCE7] cursor-pointer"
                                  : "text-slate-300 cursor-not-allowed"
                            }`}
                            title={
                              stu.status === "Active"
                                ? "Deactivate Student (Preserve Records)"
                                : stu.status === "Inactive" ? "Reactivate Student (Restore Portal Access)" : "No lifecycle action available"
                            }
                          >
                            {stu.status === "Active" ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                          </button>

                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
          {emptyConfiguredSections.length > 0 && (
            <div className="px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC]">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                Empty configured sections ({emptyConfiguredSections.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {emptyConfiguredSections.map((sec) => (
                  <span
                    key={sec.id}
                    className="text-[11px] text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded"
                  >
                    {sec.className} — {sec.label} (0)
                  </span>
                ))}
              </div>
            </div>
          )}
          {filteredStudents.length > PAGE_SIZE && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B]">
              <span>
                Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredStudents.length)} of {filteredStudents.length} students
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span className="font-semibold text-[#1E293B]">
                  Page {safePage} / {totalPages}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* 1. STUDENT FULL PROFILE VIEW MODAL                                */}
      {/* ================================================================= */}
      <Modal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        title={selectedStudent ? `${selectedStudent.fullName} (${selectedStudent.studentId})` : "Student Profile"}
        description="Comprehensive 360-degree academic and personal record."
        maxWidth="2xl"
        footer={
          selectedStudent ? (
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsProfileModalOpen(false);
                    handleOpenEditModal(selectedStudent);
                  }}
                  leftIcon={<Edit2 className="w-3.5 h-3.5" />}
                >
                  Edit Profile
                </Button>
                <Button
                  variant={selectedStudent.status === "Active" ? "outline" : "primary"}
                  size="sm"
                  onClick={async () => {
                    if (selectedStudent.status === "Active") {
                      if (
                        !confirm(
                          `Deactivate student ${selectedStudent.fullName} (${selectedStudent.studentId})? Academic records will be safely preserved.`
                        )
                      )
                        return;
                      const result = await deactivateStudent(selectedStudent.id);
                      if (!result.success) {
                        alert(result.message || "Failed to deactivate student.");
                        return;
                      }
                    } else if (selectedStudent.status === "Inactive") {
                      if (
                        !confirm(
                          `Reactivate student ${selectedStudent.fullName} (${selectedStudent.studentId})? This will restore portal login access.`
                        )
                      )
                        return;
                      const result = await reactivateStudent(selectedStudent.id);
                      if (!result.success) {
                        alert(result.message || "Failed to reactivate student.");
                        return;
                      }
                    } else {
                      return;
                    }
                    setIsProfileModalOpen(false);
                  }}
                  disabled={selectedStudent.status !== "Active" && selectedStudent.status !== "Inactive"}
                  className={
                    selectedStudent.status === "Active"
                      ? "text-[#DC2626] border-[#DC2626]/30 hover:bg-[#FEE2E2]"
                      : "text-[#16A34A] border-[#16A34A]/30 hover:bg-[#DCFCE7]"
                  }
                >
                  {selectedStudent.status === "Active"
                    ? "Deactivate Student"
                    : "Reactivate Student"}
                </Button>
                {isSchool && selectedStudent.status !== "Archived" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsWithdrawalModalOpen(true)}
                  >
                    Transfer / Withdrawal &amp; TC
                  </Button>
                )}
              </div>
              <Button variant="outline" size="sm" onClick={() => setIsProfileModalOpen(false)}>
                Close
              </Button>
            </div>
          ) : undefined
        }
      >
        {selectedStudent && (
          <div className="space-y-5">
            {/* Top Identity Banner */}
            <div className="p-4 rounded-xl bg-gradient-to-r from-[#123B5A] to-[#1E4D82] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-[#F5A000] text-white font-black text-lg flex items-center justify-center shadow-xs">
                  {selectedStudent.firstName[0]}
                  {selectedStudent.lastName[0]}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">{selectedStudent.fullName}</h3>
                  <p className="text-xs text-[#93C5FD]">
                    Roll: <strong className="text-white">{selectedStudent.rollNumber}</strong> • Adm: {selectedStudent.admissionNumber}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {getStudentStatusBadge(selectedStudent.status)}
              </div>
            </div>

            {/* Profile Navigation Tabs */}
            <div className="flex gap-4 overflow-x-auto text-xs font-bold border-b border-[#E2E8F0]">
              <button
                onClick={() => setActiveTab("overview")}
                className={`shrink-0 whitespace-nowrap pb-2.5 transition-colors cursor-pointer border-b-2 ${
                  activeTab === "overview"
                    ? "border-[#F5A000] text-[#F5A000]"
                    : "border-transparent text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                Personal & Contact
              </button>
              <button
                onClick={() => setActiveTab("academics")}
                className={`shrink-0 whitespace-nowrap pb-2.5 transition-colors cursor-pointer border-b-2 ${
                  activeTab === "academics"
                    ? "border-[#F5A000] text-[#F5A000]"
                    : "border-transparent text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                Academic Placement
              </button>
              <button
                onClick={() => setActiveTab("guardians")}
                className={`shrink-0 whitespace-nowrap pb-2.5 transition-colors cursor-pointer border-b-2 ${
                  activeTab === "guardians"
                    ? "border-[#F5A000] text-[#F5A000]"
                    : "border-transparent text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                Linked Guardians ({selectedStudent.guardianIds.length})
              </button>
              {isSchool && (
                <button
                  onClick={() => setActiveTab("documents")}
                  className={`shrink-0 whitespace-nowrap pb-2.5 transition-colors cursor-pointer border-b-2 ${
                    activeTab === "documents"
                      ? "border-[#F5A000] text-[#F5A000]"
                      : "border-transparent text-[#64748B] hover:text-[#1E293B]"
                  }`}
                >
                  Documents
                </button>
              )}
              <button
                onClick={() => setActiveTab("history")}
                className={`shrink-0 whitespace-nowrap pb-2.5 transition-colors cursor-pointer border-b-2 ${
                  activeTab === "history"
                    ? "border-[#F5A000] text-[#F5A000]"
                    : "border-transparent text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                Enrollment History
              </button>
              <button
                onClick={() => setActiveTab("credentials")}
                className={`shrink-0 whitespace-nowrap pb-2.5 transition-colors cursor-pointer border-b-2 ${
                  activeTab === "credentials"
                    ? "border-[#F5A000] text-[#F5A000]"
                    : "border-transparent text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                Portal Credentials
              </button>
            </div>

            {/* Tab 1: Personal & Contact */}
            {activeTab === "overview" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2">
                  <h5 className="font-bold text-[#123B5A] uppercase tracking-wider pb-1.5 border-b border-[#F1F5F9]">
                    Personal Information
                  </h5>
                  <p><span className="text-[#64748B] font-medium">Full Name:</span> {selectedStudent.fullName}</p>
                  <p><span className="text-[#64748B] font-medium">Date of Birth:</span> {selectedStudent.dob}</p>
                  <p><span className="text-[#64748B] font-medium">Gender:</span> {selectedStudent.gender}</p>
                  <p><span className="text-[#64748B] font-medium">Blood Group:</span> {selectedStudent.bloodGroup || "Not specified"}</p>
                  <p><span className="text-[#64748B] font-medium">Category / Quota:</span> {selectedStudent.category || "General"}</p>
                </div>

                <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2">
                  <h5 className="font-bold text-[#123B5A] uppercase tracking-wider pb-1.5 border-b border-[#F1F5F9]">
                    Contact & Address
                  </h5>
                  <p className="flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-[#64748B]" /> <span className="text-[#64748B]">Personal:</span> {selectedStudent.email}</p>
                  <p className="flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-[#F5A000]" /> <span className="text-[#64748B]">Institutional:</span> {selectedStudent.institutionalEmail}</p>
                  <p className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-[#64748B]" /> <span className="text-[#64748B]">Phone:</span> {selectedStudent.phone}</p>
                  <p className="flex items-start gap-1.5"><MapPin className="w-3.5 h-3.5 text-[#64748B] shrink-0 mt-0.5" /> <span className="text-[#64748B]">Address:</span> {selectedStudent.addressLine}, {selectedStudent.city}, {selectedStudent.state} - {selectedStudent.postalCode}</p>
                </div>
              </div>
            )}

            {/* Tab 2: Academic Placement */}
            {activeTab === "academics" && (
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Academic Year</span>
                    <strong className="text-[#1E293B]">{selectedStudent.academicYearName}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Department</span>
                    <strong className="text-[#1E293B]">{selectedStudent.departmentName}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Course / Program</span>
                    <strong className="text-[#123B5A]">{selectedStudent.courseName}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Class & Cohort</span>
                    <strong className="text-[#1E293B]">{selectedStudent.className}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Section Batch</span>
                    <strong className="text-[#1E293B]">{selectedStudent.sectionName || "Section A"}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Batch Window</span>
                    <strong className="text-[#1E293B]">{selectedStudent.batch}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Linked Guardians */}
            {activeTab === "guardians" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#64748B]">
                    Primary contacts authorized for communication & emergencies.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsLinkGuardianModalOpen(true)}
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                  >
                    Link Another Guardian
                  </Button>
                </div>

                {selectedStudent.guardianIds.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-[#CBD5E1] text-xs text-[#64748B]">
                    No guardians currently linked to this student.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {guardians
                      .filter((g) => selectedStudent.guardianIds.includes(g.id))
                      .map((g) => (
                        <div
                          key={g.id}
                          className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2 text-xs relative"
                        >
                          <div className="flex items-center justify-between">
                            <h5 className="font-bold text-[#1E293B] flex items-center gap-1.5">
                              <HeartHandshake className="w-4 h-4 text-[#14B8A6]" />
                              <span>{g.fullName}</span>
                            </h5>
                            <button
                              onClick={() => {
                                if (confirm(`Unlink guardian ${g.fullName} from ${selectedStudent.fullName}?`)) {
                                  unlinkGuardianFromStudent(selectedStudent.id, g.id);
                                  setSelectedStudent((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          guardianIds: prev.guardianIds.filter((id) => id !== g.id),
                                        }
                                      : null
                                  );
                                }
                              }}
                              className="text-[11px] text-[#DC2626] hover:underline cursor-pointer"
                            >
                              Unlink
                            </button>
                          </div>
                          <p className="text-[#64748B]">
                            Relation: <strong>{g.relationship}</strong> • {g.occupation}
                          </p>
                          <p className="flex items-center gap-1 text-[#1E293B]">
                            <Phone className="w-3 h-3 text-[#64748B]" /> {g.phone}
                          </p>
                          <p className="flex items-center gap-1 text-[#1E293B]">
                            <Mail className="w-3 h-3 text-[#64748B]" /> {g.email || "No email"}
                          </p>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3B: Student Documents Vault */}
            {isSchool && activeTab === "documents" && (
              <StudentDocumentsPanel studentId={selectedStudent.id} />
            )}

            {/* Tab 4: Enrollment History */}
            {activeTab === "history" && (
              <div className="space-y-3">
                <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
                  <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 pb-2 border-b border-[#F1F5F9]">
                    <History className="w-4 h-4 text-[#F5A000]" />
                    <span>Academic Progression Log</span>
                  </h5>
                  <div className="space-y-2 text-xs">
                    {selectedStudent.enrollmentHistory?.map((h) => (
                      <div key={h.id} className="flex items-start gap-2.5 p-2.5 rounded-lg bg-[#F8FAFC]">
                        <div className="w-2 h-2 rounded-full bg-[#F5A000] mt-1.5 shrink-0" />
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[#1E293B]">
                              {h.className} {h.sectionName ? `(${h.sectionName})` : ""}
                            </span>
                            <span className="text-[10px] text-[#94A3B8]">{h.enrolledAt}</span>
                          </div>
                          <p className="text-[11px] text-[#64748B]">
                            Academic Year: {h.academicYearName} • Status: {h.status}
                          </p>
                          {h.remarks && (
                            <p className="text-[11px] text-[#123B5A] italic mt-0.5">
                              Note: {h.remarks}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 5: Portal Credentials */}
            {activeTab === "credentials" && (
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-[#F1F5F9]">
                  <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-[#F5A000]" />
                    <span>Student Portal Access & Security</span>
                  </h5>
                  {getStudentPortalBadge(selectedStudent)}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[#64748B] font-medium block">Portal Username / Email:</span>
                    <span className="font-semibold text-[#1E293B]">{selectedStudent.email || "No email registered"}</span>
                  </div>
                  <div>
                    <span className="text-[#64748B] font-medium block">Portal Destination:</span>
                    <span className="font-semibold text-[#1E293B]">/student/dashboard (via /login?role=student)</span>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[#64748B]">Account Status:</span>
                    <span className="font-bold text-[#1E293B]">
                      {selectedStudent.portalStatus === "ACTIVE"
                        ? "Active & Authorized"
                        : selectedStudent.portalStatus === "DISABLED"
                        ? "Portal Access Suspended"
                        : "Account Not Yet Created"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-2">
                    <span className="text-[#64748B]">Password Policy:</span>
                    <span className="text-[#123B5A] font-medium">Mandatory change on first login</span>
                  </div>
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleOpenCredentialModal(selectedStudent)}
                    leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                  >
                    Manage Portal Credentials
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEmailStudent(selectedStudent);
                      setIsEmailModalOpen(true);
                    }}
                    leftIcon={<Mail className="w-3.5 h-3.5 text-[#123B5A]" />}
                  >
                    Send Email / Setup Link
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ================================================================= */}
      {/* 2. LINK GUARDIAN MODAL                                            */}
      {/* ================================================================= */}
      <Modal
        isOpen={isLinkGuardianModalOpen}
        onClose={() => setIsLinkGuardianModalOpen(false)}
        title="Link Registered Guardian"
        description="Select an existing guardian from the institutional registry to link to this student."
        maxWidth="md"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setIsLinkGuardianModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleExecuteLinkGuardian}
              disabled={!selectedGuardianToLink}
            >
              Link Guardian
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
              Select Guardian *
            </label>
            <select
              value={selectedGuardianToLink}
              onChange={(e) => setSelectedGuardianToLink(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
            >
              <option value="">-- Choose Guardian --</option>
              {guardians
                .filter((g) => selectedStudent && !selectedStudent.guardianIds.includes(g.id))
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.fullName} ({g.relationship}) • {g.phone}
                  </option>
                ))}
            </select>
          </div>
          <p className="text-xs text-[#64748B]">
            Linking associates the guardian record bidirectionally, allowing both parties to view synchronized contact channels.
          </p>
        </div>
      </Modal>

      {/* ================================================================= */}
      {/* 3. ADD / EDIT STUDENT MODAL                                       */}
      {/* ================================================================= */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        title={editingStudent ? `Edit Student: ${editingStudent.fullName}` : "Add New Student"}
        description="Configure student demographic records, academic placement, and cohort section."
        maxWidth="2xl"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setIsFormModalOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSubmitForm} disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : (editingStudent ? "Save Changes" : "Create Student Record")}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmitForm} className="space-y-5">
          {formError && (
            <Alert variant="error" title="Validation Incomplete">
              {formError}
            </Alert>
          )}

          {/* Section 1: Demographics */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              1. Personal & Contact Details
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="First Name *"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="e.g. Aarav"
              />
              <Input
                label="Last Name *"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="e.g. Sharma"
              />
              <Input
                label="Date of Birth *"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
              />
              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Gender *
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as "Male" | "Female" | "Other")}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Blood Group
                </label>
                <select
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  <option value="A+">A+</option>
                  <option value="A-">A-</option>
                  <option value="B+">B+</option>
                  <option value="B-">B-</option>
                  <option value="O+">O+</option>
                  <option value="O-">O-</option>
                  <option value="AB+">AB+</option>
                  <option value="AB-">AB-</option>
                </select>
              </div>
              <Input
                label="Category / Quota"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="General / Management / OBC"
              />
              <Input
                label="Email Address *"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@example.com"
              />
              <Input
                label="Phone Number *"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98450 11223"
              />
              <div className="sm:col-span-2">
                <Input
                  label="Address Line"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  placeholder="Street and building"
                />
              </div>
              <Input
                label="City"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
              <Input
                label="Postal Code"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
              />
            </div>
          </div>

          {/* Section 2: Academic Placement */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              2. Academic Placement & Cohort
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Academic Year *
                </label>
                <select
                  value={selectedAYId}
                  onChange={(e) => setSelectedAYId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  {academicYears.map((ay) => (
                    <option key={ay.id} value={ay.id}>
                      AY {ay.name} {ay.isActive ? "(Active)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Department *
                </label>
                <select
                  value={selectedDeptId}
                  onChange={(e) => setSelectedDeptId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} - {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Degree Course *
                </label>
                <select
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Class & Cohort *
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Section *
                </label>
                <select
                  value={selectedSectionId}
                  onChange={(e) => setSelectedSectionId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  {sections
                    .filter((s) => !selectedClassId || s.classId === selectedClassId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.batchName})
                      </option>
                    ))}
                </select>
              </div>

              <Input
                label="Batch Window *"
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                placeholder="2026-2030"
              />

              <Input
                label="Roll Number"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="Auto-generated if left blank"
              />

              <Input
                label="Admission Number"
                value={admissionNumber}
                onChange={(e) => setAdmissionNumber(e.target.value)}
                placeholder="Auto-generated if left blank"
              />

              <Input
                label="Admission Date *"
                type="date"
                value={admissionDate}
                onChange={(e) => setAdmissionDate(e.target.value)}
              />

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Student Status *
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as StudentStatus)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Suspended">Suspended</option>
                  <option value="Alumni">Alumni</option>
                </select>
              </div>
            </div>
          </div>
        </form>
      </Modal>

      {/* ================================================================= */}
      {/* 4. STUDENT PORTAL CREDENTIAL MANAGEMENT MODAL                    */}
      {/* ================================================================= */}
      {isCredentialModalOpen && (
        <CredentialManagementModal
          isOpen={isCredentialModalOpen}
          onClose={() => setIsCredentialModalOpen(false)}
          entityType="STUDENT"
          entity={credentialStudent ? {
            id: credentialStudent.id,
            fullName: credentialStudent.fullName,
            email: credentialStudent.email,
            rollNumber: credentialStudent.rollNumber,
            admissionNumber: credentialStudent.admissionNumber,
            departmentName: credentialStudent.departmentName,
            userId: credentialStudent.portalUserId,
            portalStatus: credentialStudent.portalStatus,
            portalAccess: credentialStudent.portalAccess,
            lastLoginAt: credentialStudent.lastLoginAt,
          } : null}
          onStatusUpdated={handleCredentialStatusUpdated}
        />
      )}

      {/* 5. EMAIL DISPATCH MODAL */}
      {isEmailModalOpen && (
        <EmailDispatchModal
          isOpen={isEmailModalOpen}
          onClose={() => {
            setIsEmailModalOpen(false);
            setEmailStudent(null);
          }}
          initialRole="STUDENT"
          allowedRoles={["STUDENT"]}
          lockRole={true}
          preselectedRecipients={
            emailStudent
              ? [
                  {
                    id: emailStudent.portalUserId || emailStudent.id,
                    name: emailStudent.fullName,
                    email: emailStudent.email,
                    role: "STUDENT",
                  },
                ]
              : []
          }
        />
      )}
      {/* 6. STUDENT WITHDRAWAL / TRANSFER / TC MODAL */}
      {isSchool && (
        <StudentWithdrawalModal
          isOpen={isWithdrawalModalOpen}
          onClose={() => setIsWithdrawalModalOpen(false)}
          student={
            selectedStudent
              ? {
                  id: selectedStudent.id,
                  fullName: selectedStudent.fullName,
                  admissionNumber: selectedStudent.admissionNumber,
                }
              : null
          }
          onCompleted={() => {
            setIsWithdrawalModalOpen(false);
            setIsProfileModalOpen(false);
            void loadStudentsFromApi();
          }}
        />
      )}
      </>
      ) : (
        <StudentsGuardianManager />
      )}
    </div>
  );
}
async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: init?.credentials ?? "include" });
}
