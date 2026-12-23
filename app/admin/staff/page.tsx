"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useInstitution } from "@/lib/store";
import { useDebounce } from "@/lib/hooks/use-debounce";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isRoleAllowedForInstitutionType } from "@/lib/security/rbac";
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
  Users,
  Plus,
  Search,
  UserCheck,
  UserX,
  Eye,
  Edit2,
  Phone,
  Mail,
  Briefcase,
  Building,
  ShieldCheck,
  GraduationCap,
  Clock,
  CheckCircle2,
  X,
  Award,
  KeyRound,
  RotateCcw,
} from "lucide-react";
import { StaffItem, StaffEmploymentType, StaffStatus } from "@/types/institution";
import { CredentialManagementModal } from "@/components/admin/CredentialManagementModal";
import { EmailDispatchModal } from "@/components/admin/EmailDispatchModal";
import { TeacherDivisionProfileFields } from "@/components/admin/TeacherDivisionProfileFields";
import { isTeachingFacultyTitle, PortalAccountStatus } from "@/lib/utils/credential-helpers";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import {
  getStaffSummaryCounts,
  matchesStaffDirectoryView,
  matchesStaffSummaryFilter,
  type StaffDirectoryView,
  type StaffSummaryFilter,
} from "@/lib/staff-directory";

export default function StaffPage() {
  const {
    staff,
    isStaffLoading,
    staffError,
    refreshStaff,
    addStaff,
    updateStaff,
    departments,
    roles,
    institutionKind,
  } = useInstitution();
  const isSchool = isSchoolInstitution(institutionKind);
  const visibleRoles = useMemo(
    () => roles.filter((r) => isRoleAllowedForInstitutionType(r.code, institutionKind)),
    [roles, institutionKind]
  );

  useEffect(() => {
    refreshStaff();
  }, [refreshStaff]);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [directoryView, setDirectoryView] = useState<StaffDirectoryView>("active");
  const [summaryFilter, setSummaryFilter] = useState<StaffSummaryFilter>("ALL");

  // Modals
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffItem | null>(null);
  const [viewingStaff, setViewingStaff] = useState<StaffItem | null>(null);

  const [staffPendingDeactivation, setStaffPendingDeactivation] = useState<StaffItem | null>(null);
  const [isSavingActivation, setIsSavingActivation] = useState(false);

  const [isCredentialModalOpen, setIsCredentialModalOpen] = useState(false);
  const [credentialStaff, setCredentialStaff] = useState<StaffItem | null>(null);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailStaff, setEmailStaff] = useState<StaffItem | null>(null);

  const getStaffPortalBadge = (st: StaffItem) => {
    const roleUpper = ((st as any).role || st.assignedRoleName || "").toUpperCase();
    const isDepartmentalStaff = [
      ...(isSchool ? ["PRINCIPAL", "VICE_PRINCIPAL"] : []),
      "ADMISSIONS_OFFICER",
      "ACCOUNTANT",
      "HOSTEL_WARDEN",
      "TRANSPORT_OFFICER",
      ...(isSchool ? ["LIBRARIAN", "INVENTORY_STAFF"] : []),
    ].includes(roleUpper);
    const isEligible =
      isDepartmentalStaff ||
      (st.isTeachingFaculty !== undefined ? st.isTeachingFaculty : isTeachingFacultyTitle(st.designation, st.assignedRoleName));

    if (!isEligible || st.portalStatus === "INELIGIBLE") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
          Ineligible (Non-Teaching)
        </span>
      );
    }

    if (st.status === "Inactive" || st.portalStatus === "DISABLED") {
      return <Badge variant="error" size="sm">Inactive</Badge>;
    }

    const status = (st.portalStatus || (st.portalAccess ? "ACTIVE" : "NOT_CREATED")) as string;
    switch (status) {
      case "ACTIVE":
        return <Badge variant="success" size="sm">Active</Badge>;
      case "PENDING_SETUP":
        return (
          <Badge variant="warning" size="sm">
            {isDepartmentalStaff ? "Password Setup Pending" : "Pending Setup"}
          </Badge>
        );
      case "INVITATION_PENDING":
        return <Badge variant="warning" size="sm">Invitation Pending</Badge>;
      case "NOT_CREATED":
      default:
        return (
          <Badge variant="neutral" size="sm">
            {isDepartmentalStaff ? "Revoked / Unassigned" : "No Account"}
          </Badge>
        );
    }
  };

  const handleOpenCredentialModal = (st: StaffItem) => {
    setCredentialStaff(st);
    setIsCredentialModalOpen(true);
  };

  const updateStaffRef = useRef(updateStaff);
  useEffect(() => {
    updateStaffRef.current = updateStaff;
  });

  const refreshBatchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/credentials?type=batch&entityType=TEACHER");
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && json.data) {
        Object.entries(json.data as Record<string, any>).forEach(([id, statusInfo]) => {
          updateStaffRef.current(id, {
            portalStatus: statusInfo.portalStatus,
            portalAccess: statusInfo.isActive,
            isTeachingFaculty: statusInfo.isTeachingFaculty,
            portalUserId: statusInfo.userId,
            portalEmail: statusInfo.email || undefined,
            lastLoginAt: statusInfo.lastLoginAt,
          });
        });
      }
    } catch (err) {
      console.warn("Failed to fetch batch staff credential status:", err);
    }
  }, []);

  useEffect(() => {
    refreshBatchStatus();
  }, [refreshBatchStatus]);

  const handleCredentialStatusUpdated = (entityId: string, updatedStatus: PortalAccountStatus, userId?: string) => {
    updateStaff(entityId, {
      portalStatus: updatedStatus as any,
      portalAccess: updatedStatus === "ACTIVE",
      portalUserId: userId,
    });
    if (viewingStaff && viewingStaff.id === entityId) {
      setViewingStaff((prev) =>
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
    if (credentialStaff && credentialStaff.id === entityId) {
      setCredentialStaff((prev) =>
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

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const showToast = (type: "success" | "error" | "info", text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 4500);
  };

  // KPI counts derive from the institution-scoped staff records already loaded by the provider.
  const stats = useMemo(() => getStaffSummaryCounts(staff), [staff]);

  // Filtered Staff
  const filteredStaff = useMemo(() => {
    return staff.filter((st) => {
      if (!matchesStaffDirectoryView(st, directoryView)) return false;
      if (!matchesStaffSummaryFilter(st, summaryFilter)) return false;

      const query = debouncedSearchQuery.toLowerCase();
      const matchesSearch =
        debouncedSearchQuery === "" ||
        st.fullName.toLowerCase().includes(query) ||
        st.employeeId.toLowerCase().includes(query) ||
        st.email.toLowerCase().includes(query) ||
        st.phone.includes(debouncedSearchQuery) ||
        st.designation.toLowerCase().includes(query) ||
        st.qualification.toLowerCase().includes(query) ||
        (st.specialization && st.specialization.toLowerCase().includes(query));

      const selectedDepartmentName = departments.find((department) => department.id === deptFilter)?.name;
      const matchesDept = deptFilter === "ALL" || st.departmentId === deptFilter ||
        (!!selectedDepartmentName && st.departmentName.toLowerCase() === selectedDepartmentName.toLowerCase());
      const matchesType = typeFilter === "ALL" || st.employmentType === typeFilter;
      const matchesStatus = statusFilter === "ALL" || st.status === statusFilter;
      const matchesRole = roleFilter === "ALL" || st.assignedRoleId === roleFilter ||
        st.assignedRoleIds?.includes(roleFilter) || st.assignedRoleCodes?.includes(roleFilter);

      return matchesSearch && matchesDept && matchesType && matchesStatus && matchesRole;
    });
  }, [staff, departments, directoryView, summaryFilter, debouncedSearchQuery, deptFilter, typeFilter, statusFilter, roleFilter]);

  const hasAppliedFilters = Boolean(
    searchQuery.trim() ||
    deptFilter !== "ALL" ||
    typeFilter !== "ALL" ||
    statusFilter !== "ALL" ||
    roleFilter !== "ALL" ||
    summaryFilter !== "ALL" ||
    directoryView === "all"
  );

  const saveStaffActivation = async (st: StaffItem, isActive: boolean) => {
    setIsSavingActivation(true);
    try {
      const userId = st.portalUserId || st.id;
      const response = await fetch("/api/admin/staff", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: userId, isActive }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Could not ${isActive ? "activate" : "deactivate"} staff member.`);
      }

      const refreshedStaff = await refreshStaff();
      const refreshed = refreshedStaff.find((item) => item.id === st.id || item.portalUserId === userId);
      if (viewingStaff?.id === st.id && refreshed) setViewingStaff(refreshed);
      showToast("success", `Teacher "${st.fullName}" ${isActive ? "activated" : "deactivated"}.`);
      setStaffPendingDeactivation(null);
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Staff status could not be updated.");
      await refreshStaff();
    } finally {
      setIsSavingActivation(false);
    }
  };

  const requestStaffActivationChange = (st: StaffItem) => {
    if (st.status === "Active" || st.status === "On Leave") {
      setStaffPendingDeactivation(st);
    } else if (st.status === "Inactive") {
      void saveStaffActivation(st, true);
    }
  };

  // Form State
  const initialFormData = {
    employeeId: "",
    firstName: "",
    lastName: "",
    gender: "Male" as "Male" | "Female" | "Other",
    dob: "1988-06-15",
    email: "",
    phone: "",
    designation: "Assistant Professor",
    departmentId: departments[0]?.id || "dept-cse",
    employmentType: "Full-Time" as StaffEmploymentType | "Unspecified",
    joiningDate: new Date().toISOString().split("T")[0],
    qualification: "",
    specialization: "",
    assignedRoleId: roles[0]?.id || "role-faculty",
    status: "Active" as StaffStatus,
    addressLine: "",
    divisionProfile: {} as Record<string, any>,
  };

  const [formData, setFormData] = useState(initialFormData);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const openAddModal = () => {
    setEditingStaff(null);
    setFormData(initialFormData);
    setFormErrors({});
    setIsFormModalOpen(true);
  };

  const openEditModal = (st: StaffItem) => {
    setEditingStaff(st);
    setFormData({
      employeeId: st.employeeId,
      firstName: st.firstName,
      lastName: st.lastName,
      gender: st.gender,
      dob: st.dob || "1988-06-15",
      email: st.email,
      phone: st.phone,
      designation: st.designation,
      departmentId: st.departmentId,
      employmentType: st.employmentType,
      joiningDate: st.joiningDate,
      qualification: st.qualification,
      specialization: st.specialization || "",
      assignedRoleId: st.assignedRoleId,
      status: st.status,
      addressLine: st.addressLine || "",
      divisionProfile: (st as any).divisionProfile || {},
    });
    setFormErrors({});
    setIsFormModalOpen(true);
  };

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.firstName.trim()) errors.firstName = "First name is required";
    if (!formData.lastName.trim()) errors.lastName = "Last name is required";
    if (!formData.email.trim()) errors.email = "Email address is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      errors.email = "Enter a valid email address";
    }
    if (!formData.phone.trim()) errors.phone = "Phone number is required";
    if (!formData.designation.trim()) errors.designation = "Designation is required";
    if (!formData.qualification.trim()) errors.qualification = "Highest qualification is required";
    if (!formData.joiningDate) errors.joiningDate = "Joining date is required";

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const deptObj = departments.find((d) => d.id === formData.departmentId);
    const roleObj = roles.find((r) => r.id === formData.assignedRoleId);

    const deptName = deptObj ? deptObj.name : "General Department";
    const DEPT_ROLE_OPTIONS: Record<string, string> = {
      ...(isSchool ? { PRINCIPAL: "Principal", VICE_PRINCIPAL: "Vice Principal" } : {}),
      ADMISSIONS_OFFICER: "Admissions Officer",
      ACCOUNTANT: "Accountant",
      HOSTEL_WARDEN: "Hostel Warden",
      TRANSPORT_OFFICER: "Transport Officer",
      ...(isSchool ? { LIBRARIAN: "Librarian", INVENTORY_STAFF: "Inventory Staff" } : {}),
    };
    const isDirectDeptCode = Boolean(DEPT_ROLE_OPTIONS[formData.assignedRoleId]);
    const roleName = isDirectDeptCode
      ? DEPT_ROLE_OPTIONS[formData.assignedRoleId]
      : roleObj
      ? roleObj.name
      : "Faculty Member";
    const resolvedServerRole = isDirectDeptCode
      ? formData.assignedRoleId
      : roleObj?.code &&
        [
          "TEACHER",
          "ADMIN",
          "STAFF",
          "HOD",
          ...(isSchool ? ["PRINCIPAL", "VICE_PRINCIPAL"] : []),
          "ADMISSIONS_OFFICER",
          "ACCOUNTANT",
          "HOSTEL_WARDEN",
          "TRANSPORT_OFFICER",
          ...(isSchool ? ["LIBRARIAN", "INVENTORY_STAFF"] : []),
        ].includes(
          roleObj.code.toUpperCase()
        )
      ? roleObj.code.toUpperCase()
      : "TEACHER";
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const roleIds = roleObj?.id && uuidRegex.test(roleObj.id) ? [roleObj.id] : undefined;

    if (editingStaff) {
      try {
        await fetch("/api/admin/staff", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingStaff.portalUserId || editingStaff.id,
            fullName: `${formData.firstName.trim()} ${formData.lastName.trim()}`,
            phone: formData.phone.trim(),
            role: resolvedServerRole,
            roleIds,
            isActive: formData.status === "Active",
            designation: formData.designation.trim(),
            departmentId: formData.departmentId,
            department: deptName,
            employeeId: formData.employeeId.trim(),
            ...formData.divisionProfile,
          }),
        });
      } catch (err) {
        console.warn("PUT /api/admin/staff error:", err);
      }

      updateStaff(editingStaff.id, {
        employeeId: formData.employeeId.trim(),
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        fullName: `${formData.firstName.trim()} ${formData.lastName.trim()}`,
        gender: formData.gender,
        dob: formData.dob,
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim(),
        designation: formData.designation.trim(),
        departmentId: formData.departmentId,
        departmentName: deptName,
        employmentType: formData.employmentType,
        joiningDate: formData.joiningDate,
        qualification: formData.qualification.trim(),
        specialization: formData.specialization.trim() || undefined,
        assignedRoleId: formData.assignedRoleId,
        assignedRoleName: roleName,
        status: formData.status,
        addressLine: formData.addressLine.trim() || undefined,
        isTeachingFaculty: isTeachingFacultyTitle(formData.designation.trim(), roleName),
      });
      showToast("success", `Teacher record for "${formData.firstName} ${formData.lastName}" updated.`);
    } else {
      let createdServerStaff: any = null;
      try {
        const res = await fetch("/api/admin/staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: `${formData.firstName.trim()} ${formData.lastName.trim()}`,
            email: formData.email.trim().toLowerCase(),
            phone: formData.phone.trim(),
            role: resolvedServerRole,
            roleIds,
            designation: formData.designation.trim(),
            departmentId: formData.departmentId,
            employeeId: formData.employeeId.trim(),
            ...formData.divisionProfile,
          }),
        });
        const json = await res.json();
        if (res.ok && json.success) {
          createdServerStaff = json.data;
        }
      } catch (err) {
        console.warn("POST /api/admin/staff error:", err);
      }

      const realStaffId = createdServerStaff?.teacher?.id || createdServerStaff?.id;
      const realUserId = createdServerStaff?.user?.id || createdServerStaff?.id;

      const created = addStaff({
        id: realStaffId,
        employeeId: formData.employeeId.trim(),
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        fullName: `${formData.firstName.trim()} ${formData.lastName.trim()}`,
        gender: formData.gender,
        dob: formData.dob,
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim(),
        designation: formData.designation.trim(),
        departmentId: formData.departmentId,
        departmentName: deptName,
        employmentType: formData.employmentType,
        joiningDate: formData.joiningDate,
        qualification: formData.qualification.trim(),
        specialization: formData.specialization.trim() || undefined,
        assignedRoleId: formData.assignedRoleId,
        assignedRoleName: roleName,
        status: formData.status,
        addressLine: formData.addressLine.trim() || undefined,
      });

      if (realUserId) {
        updateStaff(created.id, {
          portalUserId: realUserId,
          portalStatus: "PENDING_SETUP",
          portalAccess: false,
        });
      }

      showToast("success", `Teacher profile created with Employee ID: ${created.employeeId}`);
    }

    setIsFormModalOpen(false);
  };

  const handleSetStatus = (stId: string, status: StaffStatus) => {
    updateStaff(stId, { status });
    showToast("info", `Status updated to ${status}.`);
    if (viewingStaff && viewingStaff.id === stId) {
      setViewingStaff({ ...viewingStaff, status });
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 max-w-md animate-in fade-in slide-in-from-top-4 duration-200">
          <Alert
            variant={
              toastMessage.type === "success"
                ? "success"
                : toastMessage.type === "error"
                ? "error"
                : "info"
            }
          >
            {toastMessage.text}
          </Alert>
        </div>
      )}
      {staffError && (
        <Alert variant="error">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{staffError}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void refreshStaff()}>
              Retry loading teachers
            </Button>
          </div>
        </Alert>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1 flex items-center gap-2.5">
            <Briefcase className="h-6 w-6 text-[#123B5A]" />
            Teachers
          </h1>
          <p className="text-sm text-slate-600 mt-1 select-none">
            Maintain teacher records, department appointments, and employee information.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link href="/admin/roles-permissions">
            <Button variant="outline" size="sm" className="gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-600" />
              Roles & Permissions
            </Button>
          </Link>
          <Button
            onClick={openAddModal}
            className="gap-2 bg-[#F5A000] hover:bg-[#F5A000]/90 text-white shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Add Teacher
          </Button>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <InteractiveSummaryCard
          label="Total Teachers"
          value={stats.total}
          description="Teachers and institution personnel"
          icon={<Users className="h-5 w-5" />}
          accent="navy"
          selected={summaryFilter === "ALL" && directoryView === "all"}
          onClick={() => {
            setSummaryFilter("ALL");
            setDirectoryView("all");
          }}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Active Teachers"
          value={stats.active}
          description="Currently on duty"
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="teal"
          selected={summaryFilter === "ACTIVE"}
          onClick={() => {
            setDirectoryView("all");
            setSummaryFilter((current) => current === "ACTIVE" ? "ALL" : "ACTIVE");
          }}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Full-Time Teachers"
          value={stats.fullTime}
          description="Full-time teaching and institutional personnel"
          icon={<Award className="h-5 w-5" />}
          accent="indigo"
          selected={summaryFilter === "FULL_TIME"}
          onClick={() => {
            setDirectoryView("all");
            setSummaryFilter((current) => current === "FULL_TIME" ? "ALL" : "FULL_TIME");
          }}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="On Leave / Inactive"
          value={stats.onLeaveOrInactive}
          description="Sabbatical or inactive status"
          icon={<Clock className="h-5 w-5" />}
          accent="amber"
          selected={summaryFilter === "ON_LEAVE_INACTIVE"}
          onClick={() => {
            setDirectoryView("all");
            setSummaryFilter((current) => current === "ON_LEAVE_INACTIVE" ? "ALL" : "ON_LEAVE_INACTIVE");
          }}
          preventTextSelection
        />
      </div>
      {/* Filter and Search Bar */}
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search teachers by name, employee ID, email, designation, qualification, or domain..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 bg-slate-50 border-slate-200 focus:bg-white text-sm select-text"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {/* Department */}
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000] select-none"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} - {d.name}
                  </option>
                ))}
              </select>

              {/* Employment Type */}
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000] select-none"
              >
                <option value="ALL">All Employment Types</option>
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Visiting">Visiting</option>
                <option value="Unspecified">Not specified</option>
              </select>

              {/* Assigned Role */}
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000] select-none"
              >
                <option value="ALL">All Access Roles</option>
                {visibleRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
                {isSchool && <option value="PRINCIPAL">Principal (School Leadership)</option>}
                {isSchool && <option value="VICE_PRINCIPAL">Vice Principal (School Leadership)</option>}
                <option value="ADMISSIONS_OFFICER">Admissions Officer (Departmental)</option>
                <option value="ACCOUNTANT">Accountant (Departmental)</option>
                <option value="HOSTEL_WARDEN">Hostel Warden (Departmental)</option>
                <option value="TRANSPORT_OFFICER">Transport Officer (Departmental)</option>
                {isSchool && <option value="LIBRARIAN">Librarian (Departmental)</option>}
                {isSchool && <option value="INVENTORY_STAFF">Inventory Staff (Departmental)</option>}
              </select>

              {/* Status */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000] select-none"
              >
                <option value="ALL">All Status</option>
                <option value="Active">Active Only</option>
                <option value="On Leave">On Leave</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          {/* Active filters pill display */}
          {hasAppliedFilters && (
            <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
              <span className="font-semibold">Filtered results: {filteredStaff.length}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setDeptFilter("ALL");
                  setTypeFilter("ALL");
                  setStatusFilter("ALL");
                  setRoleFilter("ALL");
                  setSummaryFilter("ALL");
                  setDirectoryView((current) => current === "all" ? "active" : current);
                }}
                className="h-9 gap-2 self-start border-slate-300 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-[#F5A000] sm:self-auto"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset All Filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Staff Master Directory Table */}
      <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
        <CardHeader className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2 select-none">
            <span>{directoryView === "deactivated" ? "Deactivated Teachers Directory" : "Teachers Directory"}</span>
            <span className="text-xs font-normal text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
              {filteredStaff.length} personnel
            </span>
          </CardTitle>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs" role="group" aria-label="Staff directory views">
              <button
                type="button"
                aria-pressed={directoryView === "active"}
                onClick={() => { setDirectoryView("active"); setSummaryFilter("ALL"); }}
                className={`px-3 py-1 font-medium rounded-md transition-all cursor-pointer select-none ${
                  directoryView === "active"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Active Teachers ({stats.active + staff.filter((item) => item.status === "On Leave").length})
              </button>
              <button
                type="button"
                aria-pressed={directoryView === "deactivated"}
                onClick={() => { setDirectoryView("deactivated"); setSummaryFilter("ALL"); }}
                className={`px-3 py-1 font-medium rounded-md transition-all cursor-pointer select-none ${
                  directoryView === "deactivated"
                    ? "bg-slate-800 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Deactivated Teachers ({stats.deactivated})
              </button>
            </div>
          </div>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table className="min-w-[1565px] table-fixed">
            <TableHeader>
              <TableRow className="bg-slate-50/80">
                <TableHead className="w-[112px]">Employee ID</TableHead>
                <TableHead className="w-[210px]">Teacher</TableHead>
                <TableHead className="w-[200px] whitespace-normal leading-4">Designation & Department</TableHead>
                <TableHead className="w-[145px]">Employment Type</TableHead>
                <TableHead className="w-[160px]">Assigned Role</TableHead>
                <TableHead className="w-[210px]">Contact Details</TableHead>
                <TableHead className="w-[112px]">Joining Date</TableHead>
                <TableHead className="w-[150px] text-center">Portal Access</TableHead>
                <TableHead className="w-[110px] text-center">Status</TableHead>
                <TableHead className="w-[156px] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredStaff.length === 0 ? (
                <TableEmpty colSpan={10} message={staffError ? "Teacher records could not be loaded." : "No teacher records match your criteria."} />
              ) : (
                filteredStaff.map((st) => (
                  <TableRow key={st.id} className="hover:bg-slate-50/60 transition-colors">
                    {/* ID */}
                    <TableCell className="whitespace-nowrap px-3 py-3 font-mono text-xs font-semibold text-[#123B5A]">
                      {st.employeeId}
                    </TableCell>

                    {/* Name & Initials */}
                    <TableCell className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 self-center rounded-full bg-[#123B5A]/10 text-[#123B5A] font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200">
                          {st.firstName[0]}
                          {st.lastName[0]}
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setViewingStaff(st)}
                            title={st.fullName}
                            aria-label={`View teacher profile for ${st.fullName}`}
                            className="block max-w-[138px] appearance-none border-0 bg-transparent p-0 font-sans line-clamp-2 break-words text-left text-sm font-semibold leading-5 text-slate-900 no-underline hover:text-slate-950 hover:no-underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] focus-visible:ring-offset-1"
                          >
                            {st.fullName}
                          </button>
                          <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span className="truncate max-w-[200px]" title={st.qualification}>
                              {st.qualification}
                            </span>
                          </div>
                        </div>
                      </div>
                    </TableCell>

                    {/* Designation & Dept */}
                    <TableCell className="px-3 py-3">
                      <div className="max-w-[165px] truncate text-xs font-medium text-slate-800" title={st.designation}>
                        {st.designation}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <Building className="h-3 w-3 text-slate-400" />
                        <span className="max-w-[145px] truncate" title={st.departmentName}>
                          {st.departmentName}
                        </span>
                      </div>
                    </TableCell>

                    {/* Type */}
                    <TableCell className="px-3 py-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                          st.employmentType === "Full-Time"
                            ? "bg-blue-50 text-blue-700 border border-blue-200"
                            : st.employmentType === "Visiting"
                            ? "bg-purple-50 text-purple-700 border border-purple-200"
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        {st.employmentType === "Unspecified" ? "Not specified" : st.employmentType}
                      </span>
                    </TableCell>

                    {/* Assigned Role */}
                    <TableCell className="px-3 py-3">
                      <span className="inline-flex max-w-full items-center gap-1 truncate rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800" title={st.assignedRoleName}>
                        <ShieldCheck className="h-3 w-3 text-[#123B5A]" />
                        <span className="truncate">{st.assignedRoleName}</span>
                      </span>
                    </TableCell>

                    {/* Contact */}
                    <TableCell className="px-3 py-3">
                      <div className="space-y-0.5 text-xs">
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <Phone className="h-3 w-3 text-slate-400" />
                          <span className="whitespace-nowrap" title={st.phone}>{st.phone || "—"}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-500">
                          <Mail className="h-3 w-3 text-slate-400" />
                          <span className="max-w-[155px] truncate" title={st.email}>
                            {st.email}
                          </span>
                        </div>
                      </div>
                    </TableCell>

                    {/* Joining Date */}
                    <TableCell className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                      {new Date(st.joiningDate).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </TableCell>

                    {/* Portal Access */}
                    <TableCell className="px-3 py-3 text-center">
                      {getStaffPortalBadge(st)}
                    </TableCell>

                    {/* Status */}
                    <TableCell className="px-3 py-3 text-center">
                      <Badge
                        variant={
                          st.status === "Active"
                            ? "success"
                            : st.status === "On Leave"
                            ? "warning"
                            : "neutral"
                        }
                      >
                        {st.status}
                      </Badge>
                    </TableCell>

                    {/* Actions */}
                    <TableCell className="whitespace-nowrap px-3 py-3 text-right">
                      <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenCredentialModal(st)}
                          title="Manage Portal Credentials & Access"
                          aria-label={`Manage portal access for ${st.fullName}`}
                          className="h-8 w-8 p-0 text-amber-500 hover:text-amber-600 hover:bg-amber-50"
                        >
                          <KeyRound className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEmailStaff(st);
                            setIsEmailModalOpen(true);
                          }}
                          title="Send Direct Email / Onboarding Invitation"
                          aria-label={`Send email to ${st.fullName}`}
                          className="h-8 w-8 p-0 text-[#123B5A] hover:bg-[#EFF6FF]"
                        >
                          <Mail className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setViewingStaff(st)}
                          title="View Full Profile"
                          aria-label={`View ${st.fullName}`}
                          className="h-8 w-8 p-0 text-slate-600 hover:text-blue-600"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(st)}
                          title="Edit Details"
                          aria-label={`Edit ${st.fullName}`}
                          className="h-8 w-8 p-0 text-slate-600 hover:text-slate-900"
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>

                        {st.status === "Active" || st.status === "On Leave" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => requestStaffActivationChange(st)}
                            title={`Deactivate ${st.fullName}`}
                            aria-label={`Deactivate ${st.fullName}`}
                            className="h-8 w-8 p-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <UserX className="h-4 w-4" />
                          </Button>
                        ) : st.status === "Inactive" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => requestStaffActivationChange(st)}
                            title={`Activate ${st.fullName}`}
                            aria-label={`Activate ${st.fullName}`}
                            disabled={isSavingActivation}
                            className="h-8 w-8 p-0 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
                          >
                            <UserCheck className="h-4 w-4" />
                          </Button>
                        ) : (
                          <span className="px-2 text-xs font-medium text-slate-500">Archived</span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* =========================================================================
          MODAL 1: ADD / EDIT TEACHER
      ========================================================================= */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        title={editingStaff ? `Edit Teacher (${editingStaff.employeeId})` : "Add Teacher"}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveStaff} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Employee ID
              </label>
              <Input
                placeholder="Auto-generated if empty"
                value={formData.employeeId}
                onChange={(e) => setFormData({ ...formData, employeeId: e.target.value })}
                className="font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                First Name <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="e.g. Rameshwar"
                value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                className={formErrors.firstName ? "border-red-500" : ""}
              />
              {formErrors.firstName && (
                <p className="text-xs text-red-500 mt-1">{formErrors.firstName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Last Name <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="e.g. Sharma"
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                className={formErrors.lastName ? "border-red-500" : ""}
              />
              {formErrors.lastName && (
                <p className="text-xs text-red-500 mt-1">{formErrors.lastName}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
              <select
                value={formData.gender}
                onChange={(e) =>
                  setFormData({ ...formData, gender: e.target.value as "Male" | "Female" | "Other" })
                }
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
              <Input
                type="date"
                value={formData.dob}
                onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Joining Date <span className="text-red-500">*</span>
              </label>
              <Input
                type="date"
                value={formData.joiningDate}
                onChange={(e) => setFormData({ ...formData, joiningDate: e.target.value })}
                className={formErrors.joiningDate ? "border-red-500" : ""}
              />
              {formErrors.joiningDate && (
                <p className="text-xs text-red-500 mt-1">{formErrors.joiningDate}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Institutional Email Address <span className="text-red-500">*</span>
              </label>
              <Input
                type="email"
                placeholder="faculty.name@sohansoft.in"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className={formErrors.email ? "border-red-500" : ""}
              />
              {formErrors.email && (
                <p className="text-xs text-red-500 mt-1">{formErrors.email}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Contact Phone Number <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="+91 98765 43210"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className={formErrors.phone ? "border-red-500" : ""}
              />
              {formErrors.phone && (
                <p className="text-xs text-red-500 mt-1">{formErrors.phone}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Department <span className="text-red-500">*</span>
              </label>
              <select
                value={formData.departmentId}
                onChange={(e) => setFormData({ ...formData, departmentId: e.target.value })}
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Designation <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="e.g. Associate Professor & Lab Head"
                value={formData.designation}
                onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                className={formErrors.designation ? "border-red-500" : ""}
              />
              {formErrors.designation && (
                <p className="text-xs text-red-500 mt-1">{formErrors.designation}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Employment Type
              </label>
              <select
                value={formData.employmentType}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    employmentType: e.target.value as StaffEmploymentType,
                  })
                }
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Visiting">Visiting</option>
                <option value="Unspecified">Not specified</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assigned Access Role
              </label>
              <select
                value={formData.assignedRoleId}
                onChange={(e) => setFormData({ ...formData, assignedRoleId: e.target.value })}
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                {visibleRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
                {isSchool && <option value="PRINCIPAL">Principal (School Leadership)</option>}
                {isSchool && <option value="VICE_PRINCIPAL">Vice Principal (School Leadership)</option>}
                <option value="ADMISSIONS_OFFICER">Admissions Officer (Departmental)</option>
                <option value="ACCOUNTANT">Accountant (Departmental)</option>
                <option value="HOSTEL_WARDEN">Hostel Warden (Departmental)</option>
                <option value="TRANSPORT_OFFICER">Transport Officer (Departmental)</option>
                {isSchool && <option value="LIBRARIAN">Librarian (Departmental)</option>}
                {isSchool && <option value="INVENTORY_STAFF">Inventory Staff (Departmental)</option>}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Status
              </label>
              <select
                value={formData.status}
                onChange={(e) =>
                  setFormData({ ...formData, status: e.target.value as StaffStatus })
                }
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                <option value="Active">Active</option>
                <option value="On Leave">On Leave</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Highest Qualification <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="e.g. Ph.D. in Computer Science (IIT Bombay)"
                value={formData.qualification}
                onChange={(e) => setFormData({ ...formData, qualification: e.target.value })}
                className={formErrors.qualification ? "border-red-500" : ""}
              />
              {formErrors.qualification && (
                <p className="text-xs text-red-500 mt-1">{formErrors.qualification}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Specialization / Domain
              </label>
              <Input
                placeholder="e.g. Cloud Computing, Distributed Systems"
                value={formData.specialization}
                onChange={(e) => setFormData({ ...formData, specialization: e.target.value })}
              />
            </div>
          </div>

          <div className="border rounded p-3 bg-slate-50">
            <TeacherDivisionProfileFields
              divisionType={isSchool ? "SCHOOL" : "COLLEGE"}
              value={formData.divisionProfile || {}}
              onChange={(next) => setFormData({ ...formData, divisionProfile: next })}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Residential / Campus Address
            </label>
            <Input
              placeholder="e.g. Faculty Quarters, Block B, Tech Campus, Whitefield"
              value={formData.addressLine}
              onChange={(e) => setFormData({ ...formData, addressLine: e.target.value })}
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsFormModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-[#F5A000] hover:bg-[#F5A000]/90 text-white"
            >
              {editingStaff ? "Save Changes" : "Register Teacher"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* =========================================================================
          MODAL 2: TEACHER PROFILE VIEW
      ========================================================================= */}
      {viewingStaff && (
        <Modal
          isOpen={true}
          onClose={() => setViewingStaff(null)}
          title={`Teacher Profile: ${viewingStaff.fullName}`}
          maxWidth="lg"
        >
          <div className="space-y-6">
            {/* Header Banner */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-xl bg-[#123B5A] text-white font-bold text-base flex items-center justify-center shrink-0">
                  {viewingStaff.firstName[0]}
                  {viewingStaff.lastName[0]}
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">{viewingStaff.fullName}</h3>
                  <div className="flex items-center gap-2 text-xs text-slate-600 mt-0.5">
                    <span className="font-mono text-[#123B5A] font-semibold">
                      {viewingStaff.employeeId}
                    </span>
                    <span>•</span>
                    <span className="font-medium text-slate-700">{viewingStaff.designation}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {viewingStaff.assignedRoleName}
                </span>
                <Badge
                  variant={
                    viewingStaff.status === "Active"
                      ? "success"
                      : viewingStaff.status === "On Leave"
                      ? "warning"
                      : "neutral"
                  }
                >
                  {viewingStaff.status}
                </Badge>
              </div>
            </div>

            {/* Quick Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50/80 rounded-lg border border-slate-200 text-xs">
              <span className="text-slate-600 font-medium">Quick Status Adjustment:</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSetStatus(viewingStaff.id, "Active")}
                  className={`px-2.5 py-1 rounded font-medium transition-colors ${
                    viewingStaff.status === "Active"
                      ? "bg-teal-600 text-white"
                      : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Active
                </button>
                <button
                  type="button"
                  onClick={() => handleSetStatus(viewingStaff.id, "On Leave")}
                  className={`px-2.5 py-1 rounded font-medium transition-colors ${
                    viewingStaff.status === "On Leave"
                      ? "bg-amber-600 text-white"
                      : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  On Leave
                </button>
                <button
                  type="button"
                  onClick={() => handleSetStatus(viewingStaff.id, "Inactive")}
                  className={`px-2.5 py-1 rounded font-medium transition-colors ${
                    viewingStaff.status === "Inactive"
                      ? "bg-slate-700 text-white"
                      : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Inactive
                </button>
              </div>
            </div>

            {/* Details Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Academic Placement */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-white">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                  <Building className="h-3.5 w-3.5" />
                  Academic & Institutional Placement
                </h4>
                <div className="space-y-2">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Department:</span>
                    <span className="font-medium text-slate-800 text-right">{viewingStaff.departmentName}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Designation:</span>
                    <span className="font-medium text-slate-800">{viewingStaff.designation}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Employment Type:</span>
                    <span className="font-medium text-slate-800">{viewingStaff.employmentType}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Joining Date:</span>
                    <span className="font-medium text-slate-800">
                      {new Date(viewingStaff.joiningDate).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Security Role:</span>
                    <span className="font-medium text-slate-800">{viewingStaff.assignedRoleName}</span>
                  </div>
                </div>
              </div>

              {/* Qualifications & Specialization */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-white">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5" />
                  Qualifications & Domain Expertise
                </h4>
                <div className="space-y-2">
                  <div className="py-1 border-b border-slate-100">
                    <span className="text-slate-500 block mb-0.5">Highest Qualification:</span>
                    <span className="font-medium text-slate-800 leading-relaxed">
                      {viewingStaff.qualification}
                    </span>
                  </div>
                  <div className="py-1 border-b border-slate-100">
                    <span className="text-slate-500 block mb-0.5">Domain / Specialization:</span>
                    <span className="font-medium text-slate-800">
                      {viewingStaff.specialization || "General Academic Teaching"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Gender:</span>
                    <span className="font-medium text-slate-800">{viewingStaff.gender}</span>
                  </div>
                  {viewingStaff.dob && (
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500">Date of Birth:</span>
                      <span className="font-medium text-slate-800">{viewingStaff.dob}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Contact Details */}
            <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-3 text-xs">
              <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5" />
                Contact & Address
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Institutional Email:</span>
                    <span className="font-medium text-slate-800">{viewingStaff.email}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Phone Number:</span>
                    <span className="font-medium text-slate-800">{viewingStaff.phone}</span>
                  </div>
                </div>

                <div>
                  <span className="text-slate-500 block mb-1">Campus / Residential Address:</span>
                  <span className="font-medium text-slate-800 leading-relaxed block bg-slate-50 p-2.5 rounded border border-slate-200">
                    {viewingStaff.addressLine || "No campus quarters registered"}
                  </span>
                </div>
              </div>
            </div>

            {/* Portal Access & Security Card */}
            <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[#F5A000]" />
                  Portal Access & Authentication Status
                </h4>
                {getStaffPortalBadge(viewingStaff)}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500 block mb-0.5">Faculty Teaching Eligibility:</span>
                  <span className="font-semibold text-slate-800">
                    {isTeachingFacultyTitle(viewingStaff.designation, viewingStaff.assignedRoleName)
                      ? "Eligible Teaching Faculty (TEACHER Role)"
                      : "Non-Teaching Staff (Portal Ineligible)"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">Portal Destination:</span>
                  <span className="font-semibold text-slate-800">
                    /campus/[slug]/teacher (Faculty Portal)
                  </span>
                </div>
              </div>

              <div className="pt-1 flex items-center justify-between">
                <span className="text-slate-500 text-[11px]">
                  Requires mandatory password change on initial login.
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const st = viewingStaff;
                      setViewingStaff(null);
                      handleOpenCredentialModal(st);
                    }}
                    leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                  >
                    Manage Credentials
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const st = viewingStaff;
                      setViewingStaff(null);
                      setEmailStaff(st);
                      setIsEmailModalOpen(true);
                    }}
                    leftIcon={<Mail className="h-3.5 w-3.5 text-[#123B5A]" />}
                  >
                    Send Email / Invitation
                  </Button>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-200">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const st = viewingStaff;
                  setViewingStaff(null);
                  openEditModal(st);
                }}
                className="gap-1.5"
              >
                <Edit2 className="h-3.5 w-3.5" />
                Edit Teacher Details
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewingStaff(null)}
              >
                Close Profile
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ================================================================= */}
      {/* FACULTY PORTAL CREDENTIAL MANAGEMENT MODAL                       */}
      {/* ================================================================= */}
      <CredentialManagementModal
        isOpen={isCredentialModalOpen}
        onClose={() => setIsCredentialModalOpen(false)}
        entityType="TEACHER"
        entity={credentialStaff ? {
          id: credentialStaff.id,
          fullName: credentialStaff.fullName,
          email: credentialStaff.email,
          employeeId: credentialStaff.employeeId,
          designation: credentialStaff.designation,
          departmentName: credentialStaff.departmentName,
          role: credentialStaff.assignedRoleName,
          userId: credentialStaff.portalUserId,
          portalStatus: credentialStaff.portalStatus,
          portalAccess: credentialStaff.portalAccess,
          lastLoginAt: credentialStaff.lastLoginAt,
        } : null}
        onStatusUpdated={handleCredentialStatusUpdated}
      />

      {/* Staff Email Dispatcher Modal */}
      <EmailDispatchModal
        isOpen={isEmailModalOpen}
        onClose={() => {
          setIsEmailModalOpen(false);
          setEmailStaff(null);
        }}
        initialRole="TEACHER"
        allowedRoles={["TEACHER"]}
        lockRole={true}
        preselectedRecipients={
          emailStaff
            ? [
                {
                  id: emailStaff.portalUserId || emailStaff.id,
                  name: emailStaff.fullName,
                  email: emailStaff.email,
                  role: emailStaff.assignedRoleName || "TEACHER",
                },
              ]
            : []
        }
      />

      {/* ================================================================= */}
      {staffPendingDeactivation && (
        <Modal
          isOpen={true}
          onClose={() => { if (!isSavingActivation) setStaffPendingDeactivation(null); }}
          title="Deactivate teacher?"
          description="This disables the teacher account while preserving the employee record and its history."
          maxWidth="md"
          footer={
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setStaffPendingDeactivation(null)} disabled={isSavingActivation}>
                Cancel
              </Button>
              <Button
                type="button"
                className="bg-rose-600 text-white hover:bg-rose-700"
                onClick={() => void saveStaffActivation(staffPendingDeactivation, false)}
                disabled={isSavingActivation}
              >
                {isSavingActivation ? "Deactivating..." : "Confirm Deactivation"}
              </Button>
            </div>
          }
        >
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            <p><span className="font-semibold text-slate-900">Teacher:</span> {staffPendingDeactivation.fullName}</p>
            <p><span className="font-semibold text-slate-900">Employee ID:</span> {staffPendingDeactivation.employeeId}</p>
            <p><span className="font-semibold text-slate-900">Designation:</span> {staffPendingDeactivation.designation}</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
