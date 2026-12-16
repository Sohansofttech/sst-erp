"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useInstitution } from "@/lib/store";
import { useDebounce } from "@/lib/hooks/use-debounce";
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
  Archive,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import { StaffItem, StaffEmploymentType, StaffStatus } from "@/types/institution";
import { CredentialManagementModal } from "@/components/admin/CredentialManagementModal";
import { EmailDispatchModal } from "@/components/admin/EmailDispatchModal";
import { isTeachingFacultyTitle, PortalAccountStatus } from "@/lib/utils/credential-helpers";

export default function StaffPage() {
  const {
    staff,
    isStaffLoading,
    staffError,
    refreshStaff,
    addStaff,
    updateStaff,
    deactivateStaff,
    archiveStaff,
    restoreStaff,
    departments,
    roles,
  } = useInstitution();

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
  const [directoryView, setDirectoryView] = useState<"active" | "archived">("active");

  // Modals
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffItem | null>(null);
  const [viewingStaff, setViewingStaff] = useState<StaffItem | null>(null);

  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [archivingStaff, setArchivingStaff] = useState<StaffItem | null>(null);
  const [archivingDependencies, setArchivingDependencies] = useState<any | null>(null);
  const [isLoadingDependencies, setIsLoadingDependencies] = useState(false);
  const [isArchivingSubmitting, setIsArchivingSubmitting] = useState(false);

  const [isCredentialModalOpen, setIsCredentialModalOpen] = useState(false);
  const [credentialStaff, setCredentialStaff] = useState<StaffItem | null>(null);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailStaff, setEmailStaff] = useState<StaffItem | null>(null);

  const getStaffPortalBadge = (st: StaffItem) => {
    const roleUpper = ((st as any).role || st.assignedRoleName || "").toUpperCase();
    const isDepartmentalStaff = [
      "PRINCIPAL",
      "VICE_PRINCIPAL",
      "ADMISSIONS_OFFICER",
      "ACCOUNTANT",
      "HOSTEL_WARDEN",
      "TRANSPORT_OFFICER",
      "LIBRARIAN",
      "INVENTORY_STAFF",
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

  // KPI Calculations
  const stats = useMemo(() => {
    const total = staff.length;
    const active = staff.filter((s) => s.status === "Active").length;
    const onLeave = staff.filter((s) => s.status === "On Leave").length;
    const archived = staff.filter((s) => s.status === "Archived").length;
    const fullTime = staff.filter((s) => s.employmentType === "Full-Time").length;

    return { total, active, onLeave, archived, fullTime };
  }, [staff]);

  // Filtered Staff
  const filteredStaff = useMemo(() => {
    return staff.filter((st) => {
      // Filter by directory view (Active vs Archived)
      if (directoryView === "active" && st.status === "Archived") return false;
      if (directoryView === "archived" && st.status !== "Archived") return false;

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

      const matchesDept = deptFilter === "ALL" || st.departmentId === deptFilter;
      const matchesType = typeFilter === "ALL" || st.employmentType === typeFilter;
      const matchesStatus = statusFilter === "ALL" || st.status === statusFilter;
      const matchesRole = roleFilter === "ALL" || st.assignedRoleId === roleFilter;

      return matchesSearch && matchesDept && matchesType && matchesStatus && matchesRole;
    });
  }, [staff, directoryView, debouncedSearchQuery, deptFilter, typeFilter, statusFilter, roleFilter]);

  const handleOpenArchiveModal = async (st: StaffItem) => {
    setArchivingStaff(st);
    setArchivingDependencies(null);
    setIsArchiveModalOpen(true);
    setIsLoadingDependencies(true);
    try {
      const res = await fetch(`/api/admin/staff?id=${encodeURIComponent(st.id)}&dependencies=true`);
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          setArchivingDependencies(json.data);
        }
      }
    } catch (err) {
      console.warn("Failed to fetch teacher dependencies:", err);
    } finally {
      setIsLoadingDependencies(false);
    }
  };

  const handleConfirmArchive = async (force: boolean = false) => {
    if (!archivingStaff) return;
    setIsArchivingSubmitting(true);
    try {
      const res = await archiveStaff(archivingStaff.id, force);
      if (!res.success) {
        showToast("error", res.message);
        return;
      }
      showToast("success", res.message);
      setIsArchiveModalOpen(false);
      setArchivingStaff(null);
      setArchivingDependencies(null);
    } catch (err: any) {
      showToast("error", err?.message || "Failed to archive staff member.");
    } finally {
      setIsArchivingSubmitting(false);
    }
  };

  const handleConfirmRestore = async (st: StaffItem) => {
    if (
      !confirm(
        `Restore teacher "${st.fullName}" (${st.employeeId}) to the active Staff Directory?\n\nHistorical academic, attendance, and exam records will remain intact. Portal access remains dormant until fresh credentials are setup.`
      )
    ) {
      return;
    }
    const res = await restoreStaff(st.id);
    if (!res.success) {
      showToast("error", res.message);
      return;
    }
    showToast("success", res.message);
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
    employmentType: "Full-Time" as StaffEmploymentType,
    joiningDate: new Date().toISOString().split("T")[0],
    qualification: "",
    specialization: "",
    assignedRoleId: roles[0]?.id || "role-faculty",
    status: "Active" as StaffStatus,
    addressLine: "",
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
      PRINCIPAL: "Principal",
      VICE_PRINCIPAL: "Vice Principal",
      ADMISSIONS_OFFICER: "Admissions Officer",
      ACCOUNTANT: "Accountant",
      HOSTEL_WARDEN: "Hostel Warden",
      TRANSPORT_OFFICER: "Transport Officer",
      LIBRARIAN: "Librarian",
      INVENTORY_STAFF: "Inventory Staff",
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
          "PRINCIPAL",
          "VICE_PRINCIPAL",
          "ADMISSIONS_OFFICER",
          "ACCOUNTANT",
          "HOSTEL_WARDEN",
          "TRANSPORT_OFFICER",
          "LIBRARIAN",
          "INVENTORY_STAFF",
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
      showToast("success", `Staff record for "${formData.firstName} ${formData.lastName}" updated.`);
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

      showToast("success", `Staff member provisioned with Employee ID: ${created.employeeId}`);
    }

    setIsFormModalOpen(false);
  };

  const handleToggleStatus = (st: StaffItem) => {
    deactivateStaff(st.id);
    const nextStatus = st.status === "Active" ? "Inactive" : "Active";
    showToast("info", `Staff member "${st.fullName}" status updated to ${nextStatus}.`);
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

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1 flex items-center gap-2.5">
            <Briefcase className="h-6 w-6 text-[#123B5A]" />
            Staff & Faculty
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Maintain institutional faculty directory, department appointments, and employee records.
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
            Add Staff Member
          </Button>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 shadow-sm bg-white hover:border-slate-300 transition-colors">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Total Staff
              </p>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">{stats.total}</h3>
              <p className="text-xs text-slate-500 mt-0.5">Faculty & administrative personnel</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Users className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm bg-white hover:border-slate-300 transition-colors">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Active Staff
              </p>
              <h3 className="text-2xl font-bold text-teal-600 mt-1">{stats.active}</h3>
              <p className="text-xs text-slate-500 mt-0.5">Currently on duty</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <CheckCircle2 className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm bg-white hover:border-slate-300 transition-colors">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Full-Time Staff
              </p>
              <h3 className="text-2xl font-bold text-indigo-600 mt-1">{stats.fullTime}</h3>
              <p className="text-xs text-slate-500 mt-0.5">Permanent institutional faculty</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Award className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm bg-white hover:border-slate-300 transition-colors">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                On Leave / Inactive
              </p>
              <h3 className="text-2xl font-bold text-amber-600 mt-1">
                {stats.onLeave + (stats.total - stats.active - stats.onLeave)}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Sabbatical or inactive status</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter and Search Bar */}
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search staff by name, employee ID, email, designation, qualification, or domain..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 bg-slate-50 border-slate-200 focus:bg-white text-sm"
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
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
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
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="ALL">All Employment Types</option>
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Visiting">Visiting</option>
              </select>

              {/* Assigned Role */}
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="ALL">All Access Roles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
                <option value="PRINCIPAL">Principal (School Leadership)</option>
                <option value="VICE_PRINCIPAL">Vice Principal (School Leadership)</option>
                <option value="ADMISSIONS_OFFICER">Admissions Officer (Departmental)</option>
                <option value="ACCOUNTANT">Accountant (Departmental)</option>
                <option value="HOSTEL_WARDEN">Hostel Warden (Departmental)</option>
                <option value="TRANSPORT_OFFICER">Transport Officer (Departmental)</option>
                <option value="LIBRARIAN">Librarian (Departmental)</option>
                <option value="INVENTORY_STAFF">Inventory Staff (Departmental)</option>
              </select>

              {/* Status */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="ALL">All Status</option>
                <option value="Active">Active Only</option>
                <option value="On Leave">On Leave</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          {/* Active filters pill display */}
          {(searchQuery ||
            deptFilter !== "ALL" ||
            typeFilter !== "ALL" ||
            statusFilter !== "ALL" ||
            roleFilter !== "ALL") && (
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
              <span className="font-semibold">Filtered results: {filteredStaff.length}</span>
              <span className="text-slate-300">•</span>
              <button
                onClick={() => {
                  setSearchQuery("");
                  setDeptFilter("ALL");
                  setTypeFilter("ALL");
                  setStatusFilter("ALL");
                  setRoleFilter("ALL");
                }}
                className="text-blue-600 hover:underline font-medium"
              >
                Reset All Filters
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Staff Master Directory Table */}
      <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
        <CardHeader className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <span>{directoryView === "active" ? "Staff Directory" : "Archived Staff Directory"}</span>
            <span className="text-xs font-normal text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
              {filteredStaff.length} personnel
            </span>
          </CardTitle>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDirectoryView("active")}
                className={`px-3 py-1 font-medium rounded-md transition-all cursor-pointer ${
                  directoryView === "active"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Active Staff ({stats.total - stats.archived})
              </button>
              <button
                type="button"
                onClick={() => setDirectoryView("archived")}
                className={`px-3 py-1 font-medium rounded-md transition-all cursor-pointer ${
                  directoryView === "archived"
                    ? "bg-slate-800 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Archived Records ({stats.archived})
              </button>
            </div>
          </div>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/80">
                <TableHead className="w-[120px]">Employee ID</TableHead>
                <TableHead>Staff Member</TableHead>
                <TableHead>Designation & Department</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Assigned Role</TableHead>
                <TableHead>Contact Details</TableHead>
                <TableHead>Joining Date</TableHead>
                <TableHead className="text-center">Portal Access</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredStaff.length === 0 ? (
                <TableEmpty colSpan={10} message="No staff records match your criteria." />
              ) : (
                filteredStaff.map((st) => (
                  <TableRow key={st.id} className="hover:bg-slate-50/60 transition-colors">
                    {/* ID */}
                    <TableCell className="font-mono text-xs font-semibold text-[#123B5A] whitespace-nowrap">
                      {st.employeeId}
                    </TableCell>

                    {/* Name & Initials */}
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-full bg-[#123B5A]/10 text-[#123B5A] font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200">
                          {st.firstName[0]}
                          {st.lastName[0]}
                        </div>
                        <div>
                          <button
                            onClick={() => setViewingStaff(st)}
                            className="font-medium text-slate-900 text-sm hover:text-blue-600 transition-colors text-left"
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
                    <TableCell>
                      <div className="text-xs font-medium text-slate-800">
                        {st.designation}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <Building className="h-3 w-3 text-slate-400" />
                        <span className="truncate max-w-[170px]" title={st.departmentName}>
                          {st.departmentName}
                        </span>
                      </div>
                    </TableCell>

                    {/* Type */}
                    <TableCell>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                          st.employmentType === "Full-Time"
                            ? "bg-blue-50 text-blue-700 border border-blue-200"
                            : st.employmentType === "Visiting"
                            ? "bg-purple-50 text-purple-700 border border-purple-200"
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        {st.employmentType}
                      </span>
                    </TableCell>

                    {/* Assigned Role */}
                    <TableCell>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200">
                        <ShieldCheck className="h-3 w-3 text-[#123B5A]" />
                        {st.assignedRoleName}
                      </span>
                    </TableCell>

                    {/* Contact */}
                    <TableCell>
                      <div className="space-y-0.5 text-xs">
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <Phone className="h-3 w-3 text-slate-400" />
                          <span>{st.phone}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-500">
                          <Mail className="h-3 w-3 text-slate-400" />
                          <span className="truncate max-w-[160px]" title={st.email}>
                            {st.email}
                          </span>
                        </div>
                      </div>
                    </TableCell>

                    {/* Joining Date */}
                    <TableCell className="text-xs text-slate-600">
                      {new Date(st.joiningDate).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </TableCell>

                    {/* Portal Access */}
                    <TableCell className="text-center">
                      {getStaffPortalBadge(st)}
                    </TableCell>

                    {/* Status */}
                    <TableCell className="text-center">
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
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenCredentialModal(st)}
                          title="Manage Portal Credentials & Access"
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
                          className="h-8 w-8 p-0 text-[#123B5A] hover:bg-[#EFF6FF]"
                        >
                          <Mail className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setViewingStaff(st)}
                          title="View Full Profile"
                          className="h-8 w-8 p-0 text-slate-600 hover:text-blue-600"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(st)}
                          title="Edit Details"
                          className="h-8 w-8 p-0 text-slate-600 hover:text-slate-900"
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleStatus(st)}
                          title={st.status === "Active" ? "Deactivate / Set Inactive" : "Set Active"}
                          className={`h-8 w-8 p-0 ${
                            st.status === "Active"
                              ? "text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                              : "text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          {st.status === "Active" ? (
                            <UserX className="h-4 w-4" />
                          ) : (
                            <UserCheck className="h-4 w-4" />
                          )}
                        </Button>

                        {st.status !== "Archived" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenArchiveModal(st)}
                            title="Archive Teacher / Staff (Preserve Records)"
                            className="h-8 w-8 p-0 text-slate-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Archive className="h-4 w-4" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleConfirmRestore(st)}
                            title="Restore Teacher / Staff Record"
                            className="h-8 w-8 p-0 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </Button>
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
          MODAL 1: ADD / EDIT STAFF MEMBER
      ========================================================================= */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        title={editingStaff ? `Edit Staff Member (${editingStaff.employeeId})` : "Add Staff Member"}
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
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
                <option value="PRINCIPAL">Principal (School Leadership)</option>
                <option value="VICE_PRINCIPAL">Vice Principal (School Leadership)</option>
                <option value="ADMISSIONS_OFFICER">Admissions Officer (Departmental)</option>
                <option value="ACCOUNTANT">Accountant (Departmental)</option>
                <option value="HOSTEL_WARDEN">Hostel Warden (Departmental)</option>
                <option value="TRANSPORT_OFFICER">Transport Officer (Departmental)</option>
                <option value="LIBRARIAN">Librarian (Departmental)</option>
                <option value="INVENTORY_STAFF">Inventory Staff (Departmental)</option>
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
              {editingStaff ? "Save Changes" : "Register Staff Member"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* =========================================================================
          MODAL 2: 360-DEGREE STAFF PROFILE VIEW
      ========================================================================= */}
      {viewingStaff && (
        <Modal
          isOpen={true}
          onClose={() => setViewingStaff(null)}
          title={`Staff Profile: ${viewingStaff.fullName}`}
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
                Edit Staff Details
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
      {/* TEACHER / STAFF ARCHIVE CONFIRMATION MODAL                        */}
      {/* ================================================================= */}
      {archivingStaff && (
        <Modal
          isOpen={isArchiveModalOpen}
          onClose={() => {
            if (!isArchivingSubmitting) {
              setIsArchiveModalOpen(false);
              setArchivingStaff(null);
              setArchivingDependencies(null);
            }
          }}
          title={`Archive Staff Member: ${archivingStaff.fullName}`}
          description="Soft-archive teacher profile and safely revoke login access."
          maxWidth="md"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsArchiveModalOpen(false);
                  setArchivingStaff(null);
                  setArchivingDependencies(null);
                }}
                disabled={isArchivingSubmitting}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => handleConfirmArchive(archivingDependencies?.hasActiveAssignments || false)}
                disabled={isArchivingSubmitting || isLoadingDependencies}
              >
                {isArchivingSubmitting
                  ? "Archiving..."
                  : archivingDependencies?.hasActiveAssignments
                  ? "Reassign & Confirm Archive"
                  : "Confirm Archive"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-sm text-slate-700">
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1 text-xs">
              <div><span className="font-semibold text-slate-900">Name:</span> {archivingStaff.fullName}</div>
              <div><span className="font-semibold text-slate-900">Employee ID:</span> {archivingStaff.employeeId}</div>
              <div><span className="font-semibold text-slate-900">Designation:</span> {archivingStaff.designation}</div>
              <div><span className="font-semibold text-slate-900">Department:</span> {archivingStaff.departmentName}</div>
              <div><span className="font-semibold text-slate-900">Email:</span> {archivingStaff.email}</div>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5 text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                Archival Impact & Security Safeguards:
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-amber-800">
                <li>Teacher login and portal access will be deactivated immediately.</li>
                <li>All historical attendance logs, grading, and timetable history will be permanently preserved.</li>
                <li>Teacher will be moved to the Archived Records view.</li>
              </ul>
            </div>

            {isLoadingDependencies ? (
              <div className="text-xs text-slate-500 italic py-2 text-center">
                Checking active timetable allocations & teaching dependencies...
              </div>
            ) : archivingDependencies?.hasActiveAssignments ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-900 text-xs space-y-2">
                <div className="font-semibold text-red-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  Active Teaching Assignments Detected ({archivingDependencies.activeSlots.length}):
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                  {archivingDependencies.activeSlots.map((slot: any) => (
                    <div key={slot.id} className="bg-white p-1.5 rounded border border-red-100 flex justify-between items-center text-[11px]">
                      <div>
                        <span className="font-bold text-slate-800">{slot.subjectName}</span> ({slot.courseName} - Sec {slot.section})
                      </div>
                      <div className="text-slate-500 font-mono">
                        {slot.dayOfWeek} {slot.startTime}-{slot.endTime} {slot.roomNumber ? `(${slot.roomNumber})` : ""}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-red-700">
                  Completing archival will require resolving or reassigning these active periods.
                </p>
              </div>
            ) : (
              <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 p-2 rounded flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                No active timetable assignments detected. Safe to archive immediately.
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
