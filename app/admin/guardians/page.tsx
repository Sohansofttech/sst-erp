"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useInstitution } from "@/lib/store";
import { useDebounce } from "@/lib/hooks/use-debounce";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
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
  HeartHandshake,
  Plus,
  Search,
  UserCheck,
  UserX,
  Eye,
  Edit2,
  Phone,
  Mail,
  MapPin,
  Briefcase,
  ShieldAlert,
  UserPlus,
  X,
  CheckCircle2,
  GraduationCap,
  Building,
  Users,
  KeyRound,
  Archive,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import { GuardianItem, GuardianRelationship } from "@/types/institution";
import { CredentialManagementModal } from "@/components/admin/CredentialManagementModal";
import { EmailDispatchModal } from "@/components/admin/EmailDispatchModal";
import { PortalAccountStatus } from "@/lib/utils/credential-helpers";

export default function GuardiansPage() {
  const {
    guardians,
    isGuardiansLoading,
    guardiansError,
    refreshGuardians,
    students,
    addGuardian,
    updateGuardian,
    deactivateGuardian,
    archiveGuardian,
    restoreGuardian,
    linkStudentToGuardian,
    unlinkStudentFromGuardian,
  } = useInstitution();

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    if (typeof window !== "undefined") {
      const qParam = new URLSearchParams(window.location.search).get("search");
      if (qParam) setSearchQuery(qParam);
    }
    refreshGuardians();
  }, [refreshGuardians]);

  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [relationshipFilter, setRelationshipFilter] = useState("ALL");
  const [emergencyFilter, setEmergencyFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [multiChildOnly, setMultiChildOnly] = useState(false);
  const [directoryView, setDirectoryView] = useState<"active" | "archived">("active");
  const [portalStatusOverrides, setPortalStatusOverrides] = useState<Record<string, any>>({});

  // Modals
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingGuardian, setEditingGuardian] = useState<GuardianItem | null>(null);
  const [viewingGuardian, setViewingGuardian] = useState<GuardianItem | null>(null);
  const [linkingGuardian, setLinkingGuardian] = useState<GuardianItem | null>(null);
  const [selectedStudentToLink, setSelectedStudentToLink] = useState("");

  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [archivingGuardian, setArchivingGuardian] = useState<GuardianItem | null>(null);
  const [archivingDependencies, setArchivingDependencies] = useState<any | null>(null);
  const [isLoadingDependencies, setIsLoadingDependencies] = useState(false);
  const [isArchivingSubmitting, setIsArchivingSubmitting] = useState(false);

  const [isCredentialModalOpen, setIsCredentialModalOpen] = useState(false);
  const [credentialGuardian, setCredentialGuardian] = useState<GuardianItem | null>(null);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailGuardian, setEmailGuardian] = useState<GuardianItem | null>(null);

  const getGuardianPortalBadge = (g: GuardianItem) => {
    if (!g.studentIds || g.studentIds.length === 0) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
          No Children
        </span>
      );
    }
    const overlay = portalStatusOverrides[g.id];
    const status = overlay?.portalStatus || g.portalStatus || (overlay?.portalAccess ?? g.portalAccess ? "ACTIVE" : "NOT_CREATED");
    switch (status) {
      case "ACTIVE":
        return <Badge variant="success" size="sm">Active Portal</Badge>;
      case "PENDING_SETUP":
        return <Badge variant="warning" size="sm">Pending Setup</Badge>;
      case "DISABLED":
        return <Badge variant="error" size="sm">Disabled</Badge>;
      case "UNVERIFIED":
        return <Badge variant="warning" size="sm">Unverified</Badge>;
      case "NOT_CREATED":
      default:
        return <Badge variant="neutral" size="sm">No Account</Badge>;
    }
  };

  const handleOpenCredentialModal = (g: GuardianItem) => {
    setCredentialGuardian(g);
    setIsCredentialModalOpen(true);
  };

  const updateGuardianRef = useRef(updateGuardian);
  useEffect(() => {
    updateGuardianRef.current = updateGuardian;
  });

  const refreshBatchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/credentials?type=batch&entityType=PARENT", {
        credentials: "include",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && json.data) {
        const nextMap: Record<string, any> = {};
        Object.entries(json.data as Record<string, any>).forEach(([id, statusInfo]) => {
          nextMap[id] = {
            portalStatus: statusInfo.portalStatus,
            portalAccess: statusInfo.isActive,
            hasVerifiedRelationship: statusInfo.hasVerifiedRelationship,
            portalUserId: statusInfo.userId,
            portalEmail: statusInfo.email || undefined,
            lastLoginAt: statusInfo.lastLoginAt,
          };
        });
        setPortalStatusOverrides(nextMap);
      }
    } catch (err) {
      console.warn("Failed to fetch batch guardian credential status:", err);
    }
  }, []);

  useEffect(() => {
    refreshBatchStatus();
  }, [refreshBatchStatus]);

  const handleCredentialStatusUpdated = (entityId: string, updatedStatus: PortalAccountStatus, userId?: string) => {
    updateGuardian(entityId, {
      portalStatus: updatedStatus as any,
      portalAccess: updatedStatus === "ACTIVE",
      portalUserId: userId,
    });
    if (viewingGuardian && viewingGuardian.id === entityId) {
      setViewingGuardian((prev) =>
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
    if (credentialGuardian && credentialGuardian.id === entityId) {
      setCredentialGuardian((prev) =>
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

  // Notification feedback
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
    const total = guardians.length;
    const active = guardians.filter((g) => g.status === "Active").length;
    const emergency = guardians.filter((g) => g.isEmergencyContact).length;
    const multiChild = guardians.filter((g) => g.studentIds && g.studentIds.length > 1).length;
    const archived = guardians.filter((g) => g.status === "Archived").length;

    return { total, active, emergency, multiChild, archived };
  }, [guardians]);

  // Filtered Guardians List
  const filteredGuardians = useMemo(() => {
    const studentMap = new Map<string, string>();
    for (const s of students) {
      const text = `${s.fullName} ${s.rollNumber}`.toLowerCase();
      studentMap.set(s.id, text);
      studentMap.set(s.studentId, text);
    }
    const query = debouncedSearchQuery.toLowerCase();

    return guardians.filter((g) => {
      // Filter by directory view (Active vs Archived)
      if (directoryView === "active" && g.status === "Archived") return false;
      if (directoryView === "archived" && g.status !== "Archived") return false;

      let linkedStudentMatches = false;
      if (query !== "") {
        for (const sid of g.studentIds) {
          const studentInfo = studentMap.get(sid);
          if (studentInfo && studentInfo.includes(query)) {
            linkedStudentMatches = true;
            break;
          }
        }
      }

      const matchesSearch =
        query === "" ||
        g.fullName.toLowerCase().includes(query) ||
        g.guardianId.toLowerCase().includes(query) ||
        g.phone.includes(debouncedSearchQuery) ||
        g.email.toLowerCase().includes(query) ||
        g.occupation.toLowerCase().includes(query) ||
        linkedStudentMatches;

      const matchesRelationship =
        relationshipFilter === "ALL" || g.relationship === relationshipFilter;

      const matchesEmergency =
        emergencyFilter === "ALL" ||
        (emergencyFilter === "YES" && g.isEmergencyContact) ||
        (emergencyFilter === "NO" && !g.isEmergencyContact);

      const matchesStatus = statusFilter === "ALL" || g.status === statusFilter;
      const matchesMultiChild = !multiChildOnly || (g.studentIds && g.studentIds.length > 1);

      return matchesSearch && matchesRelationship && matchesEmergency && matchesStatus && matchesMultiChild;
    });
  }, [guardians, students, directoryView, debouncedSearchQuery, relationshipFilter, emergencyFilter, statusFilter, multiChildOnly]);

  const handleOpenArchiveModal = async (g: GuardianItem) => {
    setArchivingGuardian(g);
    setArchivingDependencies(null);
    setIsArchiveModalOpen(true);
    setIsLoadingDependencies(true);
    try {
      const res = await fetch(`/api/admin/guardians?id=${encodeURIComponent(g.id)}&dependencies=true`);
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          setArchivingDependencies(json.data);
        }
      }
    } catch (err) {
      console.warn("Failed to fetch guardian dependencies:", err);
    } finally {
      setIsLoadingDependencies(false);
    }
  };

  const handleConfirmArchive = async (force: boolean = false) => {
    if (!archivingGuardian) return;
    setIsArchivingSubmitting(true);
    try {
      const res = await archiveGuardian(archivingGuardian.id, force);
      if (!res.success) {
        showToast("error", res.message);
        return;
      }
      showToast("success", res.message);
      setIsArchiveModalOpen(false);
      setArchivingGuardian(null);
      setArchivingDependencies(null);
    } catch (err: any) {
      showToast("error", err?.message || "Failed to archive guardian.");
    } finally {
      setIsArchivingSubmitting(false);
    }
  };

  const handleConfirmRestore = async (g: GuardianItem) => {
    if (
      !confirm(
        `Restore guardian "${g.fullName}" (${g.guardianId}) to active directory?\n\nLinked student relationships will remain intact. Portal access remains dormant until fresh administrator credentials or verification is completed.`
      )
    ) {
      return;
    }
    const res = await restoreGuardian(g.id);
    if (!res.success) {
      showToast("error", res.message);
      return;
    }
    showToast("success", res.message);
  };

  // Form State
  const initialFormData = {
    fullName: "",
    relationship: "Father" as GuardianRelationship,
    phone: "",
    alternatePhone: "",
    email: "",
    addressLine: "",
    city: "",
    state: "Tamil Nadu",
    postalCode: "",
    occupation: "",
    company: "",
    isEmergencyContact: false,
    status: "Active" as "Active" | "Inactive" | "Archived",
    initialStudentId: "",
  };

  const [formData, setFormData] = useState(initialFormData);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const openAddModal = () => {
    setEditingGuardian(null);
    setFormData(initialFormData);
    setFormErrors({});
    setIsFormModalOpen(true);
  };

  const openEditModal = (g: GuardianItem) => {
    setEditingGuardian(g);
    setFormData({
      fullName: g.fullName,
      relationship: g.relationship,
      phone: g.phone,
      alternatePhone: g.alternatePhone || "",
      email: g.email,
      addressLine: g.addressLine,
      city: g.city,
      state: g.state,
      postalCode: g.postalCode,
      occupation: g.occupation,
      company: g.company || "",
      isEmergencyContact: g.isEmergencyContact,
      status: g.status,
      initialStudentId: "",
    });
    setFormErrors({});
    setIsFormModalOpen(true);
  };

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.fullName.trim()) errors.fullName = "Full name is required";
    if (!formData.phone.trim()) errors.phone = "Primary phone number is required";
    else if (!/^\+?[0-9\s-]{10,15}$/.test(formData.phone.trim())) {
      errors.phone = "Enter a valid 10-15 digit phone number";
    }
    if (!formData.email.trim()) errors.email = "Email address is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(formData.email.trim())) {
      errors.email = "Enter a valid email address";
    }
    if (!formData.addressLine.trim()) errors.addressLine = "Residential address is required";
    if (!formData.city.trim()) errors.city = "City is required";
    if (!formData.occupation.trim()) errors.occupation = "Occupation is required";

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveGuardian = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    if (editingGuardian) {
      try {
        const res = await fetch("/api/admin/guardians", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingGuardian.id,
            fullName: formData.fullName.trim(),
            relationship: formData.relationship,
            phone: formData.phone.trim(),
            alternatePhone: formData.alternatePhone.trim() || undefined,
            email: formData.email.trim().toLowerCase(),
            addressLine: formData.addressLine.trim(),
            city: formData.city.trim(),
            state: formData.state.trim(),
            postalCode: formData.postalCode.trim(),
            occupation: formData.occupation.trim(),
            company: formData.company.trim() || undefined,
            isEmergencyContact: formData.isEmergencyContact,
            status: formData.status,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update guardian details.");
        }

        updateGuardian(editingGuardian.id, {
          fullName: formData.fullName.trim(),
          relationship: formData.relationship,
          phone: formData.phone.trim(),
          alternatePhone: formData.alternatePhone.trim() || undefined,
          email: formData.email.trim().toLowerCase(),
          addressLine: formData.addressLine.trim(),
          city: formData.city.trim(),
          state: formData.state.trim(),
          postalCode: formData.postalCode.trim(),
          occupation: formData.occupation.trim(),
          company: formData.company.trim() || undefined,
          isEmergencyContact: formData.isEmergencyContact,
          status: formData.status,
        });

        await refreshGuardians();
        showToast("success", `Guardian "${formData.fullName}" updated successfully.`);
      } catch (err: any) {
        showToast("error", err.message || "Failed to update guardian.");
        return;
      }
    } else {
      try {
        const res = await fetch("/api/admin/guardians", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            fullName: formData.fullName.trim(),
            relationship: formData.relationship,
            phone: formData.phone.trim(),
            email: formData.email.trim().toLowerCase(),
            occupation: formData.occupation.trim(),
            studentId: formData.initialStudentId || undefined,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          showToast("error", json?.error || "Failed to register guardian on server.");
          return;
        }
        await refreshGuardians();
        showToast("success", `Guardian "${formData.fullName.trim()}" registered successfully.`);
      } catch (err: any) {
        showToast("error", err?.message || "Network error registering guardian.");
        return;
      }
    }

    setIsFormModalOpen(false);
  };

  const handleToggleStatus = (g: GuardianItem) => {
    deactivateGuardian(g.id);
    const action = g.status === "Active" ? "deactivated" : "activated";
    showToast("info", `Guardian "${g.fullName}" ${action}. Associated student records are preserved.`);
  };

  const handleOpenLinkModal = (g: GuardianItem) => {
    setLinkingGuardian(g);
    setSelectedStudentToLink("");
  };

  const handleConfirmLinkStudent = () => {
    if (!linkingGuardian || !selectedStudentToLink) return;

    // Check duplicate
    const alreadyLinked = linkingGuardian.studentIds.includes(selectedStudentToLink);
    if (alreadyLinked) {
      showToast("error", "This student is already linked to this guardian.");
      return;
    }

    const studentObj = students.find(
      (s) => s.id === selectedStudentToLink || s.studentId === selectedStudentToLink
    );
    linkStudentToGuardian(linkingGuardian.id, selectedStudentToLink);

    showToast(
      "success",
      `Student ${studentObj?.fullName || selectedStudentToLink} linked to guardian ${linkingGuardian.fullName}.`
    );
    setLinkingGuardian(null);
  };

  const handleUnlinkStudent = (guardianId: string, studentId: string, studentName: string) => {
    if (
      window.confirm(
        `Are you sure you want to unlink student "${studentName}" from this guardian?`
      )
    ) {
      unlinkStudentFromGuardian(guardianId, studentId);
      showToast("info", `Unlinked student "${studentName}" from guardian.`);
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
            <HeartHandshake className="h-6 w-6 text-[#123B5A]" />
            Guardians & Parents
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Maintain verified parent, emergency contact, and legal guardian relationships.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link href="/admin/students">
            <Button variant="outline" size="sm" className="gap-2">
              <GraduationCap className="h-4 w-4 text-slate-600" />
              View Students
            </Button>
          </Link>
          <Button
            onClick={() => {
              setEmailGuardian(null);
              setIsEmailModalOpen(true);
            }}
            variant="outline"
            size="sm"
            className="gap-2 border-[#123B5A]/30 text-[#123B5A] hover:bg-[#123B5A]/5"
          >
            <Mail className="h-4 w-4 text-[#123B5A]" />
            Send Email / Invitations
          </Button>
          <Button
            onClick={openAddModal}
            className="gap-2 bg-[#F5A000] hover:bg-[#F5A000]/90 text-white shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Register Guardian
          </Button>
        </div>
      </div>

      {/* Interactive KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InteractiveSummaryCard
          label="Total Guardians"
          value={stats.total}
          description="Registered family contacts"
          icon={<Users className="h-5 w-5" />}
          accent="navy"
          selected={statusFilter === "ALL" && emergencyFilter === "ALL" && !multiChildOnly}
          onClick={() => {
            setStatusFilter("ALL");
            setEmergencyFilter("ALL");
            setMultiChildOnly(false);
          }}
          ariaLabel="Show all guardians"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Active Contacts"
          value={stats.active}
          description="Verified active status"
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="teal"
          selected={statusFilter === "Active" && !multiChildOnly && emergencyFilter === "ALL"}
          onClick={() => {
            setMultiChildOnly(false);
            setEmergencyFilter("ALL");
            setStatusFilter((prev) => (prev === "Active" ? "ALL" : "Active"));
          }}
          ariaLabel="Filter guardians to active contacts"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Emergency Contacts"
          value={stats.emergency}
          description="Designated urgent responders"
          icon={<ShieldAlert className="h-5 w-5" />}
          accent="amber"
          selected={emergencyFilter === "YES"}
          onClick={() => {
            setMultiChildOnly(false);
            setEmergencyFilter((prev) => (prev === "YES" ? "ALL" : "YES"));
          }}
          ariaLabel="Filter guardians to emergency contacts"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Multi-Child Guardians"
          value={stats.multiChild}
          description="2+ enrolled siblings linked"
          icon={<HeartHandshake className="h-5 w-5" />}
          accent="indigo"
          selected={multiChildOnly}
          onClick={() => setMultiChildOnly((prev) => !prev)}
          ariaLabel="Filter guardians with multiple linked students"
          className="rounded-[6px]"
        />
      </div>

      {/* Filter and Search Bar */}
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search guardian by name, ID, phone, email, occupation, or student name..."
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

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <select
                value={relationshipFilter}
                onChange={(e) => setRelationshipFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="ALL">All Relationships</option>
                <option value="Father">Father</option>
                <option value="Mother">Mother</option>
                <option value="Local Guardian">Local Guardian</option>
                <option value="Legal Guardian">Legal Guardian</option>
              </select>

              <select
                value={emergencyFilter}
                onChange={(e) => setEmergencyFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="ALL">All Emergency Roles</option>
                <option value="YES">Emergency Contact (Yes)</option>
                <option value="NO">Standard Contact (No)</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#F5A000] col-span-2 sm:col-span-1"
              >
                <option value="ALL">All Status</option>
                <option value="Active">Active Only</option>
                <option value="Inactive">Inactive Only</option>
              </select>
            </div>
          </div>

          {/* Active filters pill display */}
          {(searchQuery ||
            relationshipFilter !== "ALL" ||
            emergencyFilter !== "ALL" ||
            statusFilter !== "ALL" ||
            multiChildOnly) && (
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
              <span className="font-semibold">Filtered results: {filteredGuardians.length}</span>
              <span className="text-slate-300">•</span>
              <button
                type="button"
                data-button-style="preserve"
                onClick={() => {
                  setSearchQuery("");
                  setRelationshipFilter("ALL");
                  setEmergencyFilter("ALL");
                  setStatusFilter("ALL");
                  setMultiChildOnly(false);
                }}
                className="text-blue-600 hover:underline font-medium cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Guardians Master Table */}
      <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
        <CardHeader className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <span>{directoryView === "active" ? "Guardian Directory" : "Archived Guardian Directory"}</span>
            <span className="text-xs font-normal text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
              {filteredGuardians.length} records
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
                Active Guardians ({stats.total - stats.archived})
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
                <TableHead className="w-[120px]">Guardian ID</TableHead>
                <TableHead>Full Name</TableHead>
                <TableHead>Relationship</TableHead>
                <TableHead>Contact Information</TableHead>
                <TableHead>Occupation & Company</TableHead>
                <TableHead>Linked Students</TableHead>
                <TableHead className="text-center">Emergency</TableHead>
                <TableHead className="text-center">Portal Access</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isGuardiansLoading && guardians.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-8 text-xs text-slate-500">
                    Loading guardians...
                  </TableCell>
                </TableRow>
              ) : guardiansError ? (
                <TableEmpty colSpan={10} message={guardiansError || "Unable to load guardians."} />
              ) : filteredGuardians.length === 0 ? (
                <TableEmpty colSpan={10} message="No guardian records match your query." />
              ) : (
                filteredGuardians.map((g) => {
                  const linkedStudentList = students.filter(
                    (s) => g.studentIds.includes(s.id) || g.studentIds.includes(s.studentId)
                  );

                  return (
                    <TableRow key={g.id} className="hover:bg-slate-50/60 transition-colors">
                      {/* ID */}
                      <TableCell className="font-mono text-xs font-semibold text-[#123B5A] whitespace-nowrap">
                        <button
                          type="button"
                          data-button-style="preserve"
                          onClick={() => setViewingGuardian(g)}
                          className="hover:underline cursor-pointer"
                        >
                          {g.guardianId}
                        </button>
                      </TableCell>

                      {/* Name & Initials */}
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 rounded-full bg-slate-100 text-[#123B5A] font-bold text-xs flex items-center justify-center border border-slate-200 shrink-0">
                            {g.fullName
                              .split(" ")
                              .map((n) => n[0])
                              .join("")
                              .slice(0, 2)
                              .toUpperCase()}
                          </div>
                          <div>
                            <button
                              onClick={() => setViewingGuardian(g)}
                              className="font-medium text-slate-900 text-sm hover:text-blue-600 transition-colors text-left"
                            >
                              {g.fullName}
                            </button>
                            <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <MapPin className="h-3 w-3 text-slate-400" />
                              <span>{g.city}, {g.state}</span>
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      {/* Relationship */}
                      <TableCell>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                            g.relationship === "Father"
                              ? "bg-blue-50 text-blue-700 border border-blue-200"
                              : g.relationship === "Mother"
                              ? "bg-purple-50 text-purple-700 border border-purple-200"
                              : g.relationship === "Legal Guardian"
                              ? "bg-amber-50 text-amber-700 border border-amber-200"
                              : "bg-slate-100 text-slate-700 border border-slate-200"
                          }`}
                        >
                          {g.relationship}
                        </span>
                      </TableCell>

                      {/* Contact */}
                      <TableCell>
                        <div className="space-y-0.5 text-xs">
                          <div className="flex items-center gap-1.5 text-slate-700">
                            <Phone className="h-3 w-3 text-slate-400" />
                            <span>{g.phone}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-500">
                            <Mail className="h-3 w-3 text-slate-400" />
                            <span className="truncate max-w-[170px]" title={g.email}>
                              {g.email}
                            </span>
                          </div>
                        </div>
                      </TableCell>

                      {/* Occupation */}
                      <TableCell>
                        <div className="text-xs text-slate-800 font-medium">
                          {g.occupation}
                        </div>
                        {g.company && (
                          <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                            <Building className="h-3 w-3 text-slate-400" />
                            <span className="truncate max-w-[150px]">{g.company}</span>
                          </div>
                        )}
                      </TableCell>

                      {/* Linked Students */}
                      <TableCell>
                        {linkedStudentList.length === 0 ? (
                          <span className="text-xs text-slate-400 italic">No students linked</span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-[200px]">
                            {linkedStudentList.map((st) => (
                              <Link
                                key={st.id}
                                href={`/admin/students?search=${encodeURIComponent(st.rollNumber || st.studentId || st.fullName)}`}
                                title={`Open ${st.fullName} (${st.rollNumber}) in Students Directory`}
                                className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs px-2 py-0.5 rounded-[6px] transition-colors"
                              >
                                <GraduationCap className="h-3 w-3 text-slate-500" />
                                <span className="font-medium truncate max-w-[120px]">{st.fullName}</span>
                              </Link>
                            ))}
                          </div>
                        )}
                      </TableCell>

                      {/* Emergency */}
                      <TableCell className="text-center">
                        {g.isEmergencyContact ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                            <ShieldAlert className="h-3 w-3 text-red-600" />
                            Primary
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Secondary</span>
                        )}
                      </TableCell>

                      {/* Portal Access */}
                      <TableCell className="text-center">
                        {getGuardianPortalBadge(g)}
                      </TableCell>

                      {/* Status */}
                      <TableCell className="text-center">
                        <Badge variant={g.status === "Active" ? "success" : "neutral"}>
                          {g.status}
                        </Badge>
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenCredentialModal(g)}
                            title="Manage Portal Credentials & Access"
                            className="h-8 w-8 p-0 text-amber-500 hover:text-amber-600 hover:bg-amber-50"
                          >
                            <KeyRound className="h-4 w-4" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEmailGuardian(g);
                              setIsEmailModalOpen(true);
                            }}
                            title="Send Email or Credential Invitation"
                            className="h-8 w-8 p-0 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                          >
                            <Mail className="h-4 w-4" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setViewingGuardian(g)}
                            title="View Full Profile"
                            className="h-8 w-8 p-0 text-slate-600 hover:text-blue-600"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenLinkModal(g)}
                            title="Link Student"
                            className="h-8 w-8 p-0 text-teal-600 hover:text-teal-700 hover:bg-teal-50"
                          >
                            <UserPlus className="h-4 w-4" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(g)}
                            title="Edit Details"
                            className="h-8 w-8 p-0 text-slate-600 hover:text-slate-900"
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleStatus(g)}
                            title={g.status === "Active" ? "Deactivate Guardian" : "Activate Guardian"}
                            className={`h-8 w-8 p-0 ${
                              g.status === "Active"
                                ? "text-slate-400 hover:text-amber-600 hover:bg-amber-50"
                                : "text-teal-600 hover:text-teal-700 hover:bg-teal-50"
                            }`}
                          >
                            {g.status === "Active" ? (
                              <UserX className="h-4 w-4" />
                            ) : (
                              <UserCheck className="h-4 w-4" />
                            )}
                          </Button>

                          {g.status !== "Archived" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenArchiveModal(g)}
                              title="Archive Guardian (Preserve Student Links)"
                              className="h-8 w-8 p-0 text-slate-400 hover:text-red-600 hover:bg-red-50"
                            >
                              <Archive className="h-4 w-4" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleConfirmRestore(g)}
                              title="Restore Guardian Record"
                              className="h-8 w-8 p-0 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* =========================================================================
          MODAL 1: ADD / EDIT GUARDIAN
      ========================================================================= */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        title={editingGuardian ? `Edit Guardian (${editingGuardian.guardianId})` : "Register New Guardian"}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveGuardian} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Full Legal Name <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="e.g. Ramesh Krishnan"
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className={formErrors.fullName ? "border-red-500" : ""}
              />
              {formErrors.fullName && (
                <p className="text-xs text-red-500 mt-1">{formErrors.fullName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Relationship to Student <span className="text-red-500">*</span>
              </label>
              <select
                value={formData.relationship}
                onChange={(e) =>
                  setFormData({ ...formData, relationship: e.target.value as GuardianRelationship })
                }
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                <option value="Father">Father</option>
                <option value="Mother">Mother</option>
                <option value="Local Guardian">Local Guardian</option>
                <option value="Legal Guardian">Legal Guardian</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Primary Phone Number <span className="text-red-500">*</span>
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

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Alternate Phone Number
              </label>
              <Input
                placeholder="+91 98765 00000"
                value={formData.alternatePhone}
                onChange={(e) => setFormData({ ...formData, alternatePhone: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email Address <span className="text-red-500">*</span>
            </label>
            <Input
              type="email"
              placeholder="ramesh.krishnan@example.com"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className={formErrors.email ? "border-red-500" : ""}
            />
            {formErrors.email && (
              <p className="text-xs text-red-500 mt-1">{formErrors.email}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Occupation / Profession <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="e.g. Senior Software Architect"
                value={formData.occupation}
                onChange={(e) => setFormData({ ...formData, occupation: e.target.value })}
                className={formErrors.occupation ? "border-red-500" : ""}
              />
              {formErrors.occupation && (
                <p className="text-xs text-red-500 mt-1">{formErrors.occupation}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Employer / Organization Name
              </label>
              <Input
                placeholder="e.g. Tata Consultancy Services"
                value={formData.company}
                onChange={(e) => setFormData({ ...formData, company: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Residential Street Address <span className="text-red-500">*</span>
            </label>
            <Input
              placeholder="e.g. 142 Anna Salai, Guindy"
              value={formData.addressLine}
              onChange={(e) => setFormData({ ...formData, addressLine: e.target.value })}
              className={formErrors.addressLine ? "border-red-500" : ""}
            />
            {formErrors.addressLine && (
              <p className="text-xs text-red-500 mt-1">{formErrors.addressLine}</p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                City <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="Chennai"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                className={formErrors.city ? "border-red-500" : ""}
              />
              {formErrors.city && (
                <p className="text-xs text-red-500 mt-1">{formErrors.city}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
              <Input
                value={formData.state}
                onChange={(e) => setFormData({ ...formData, state: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Postal Code</label>
              <Input
                placeholder="600032"
                value={formData.postalCode}
                onChange={(e) => setFormData({ ...formData, postalCode: e.target.value })}
              />
            </div>
          </div>

          {/* Initial Student Link (when adding new guardian) */}
          {!editingGuardian && (
            <div className="pt-2 border-t border-slate-100">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Link to Student (Optional)
              </label>
              <select
                value={formData.initialStudentId}
                onChange={(e) => setFormData({ ...formData, initialStudentId: e.target.value })}
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                <option value="">-- Do not link right now (link later) --</option>
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.rollNumber}) — {st.className}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 mt-1">
                You can link one or more students at any time after registration.
              </p>
            </div>
          )}

          {/* Checkboxes for Emergency & Status */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.isEmergencyContact}
                onChange={(e) =>
                  setFormData({ ...formData, isEmergencyContact: e.target.checked })
                }
                className="rounded border-slate-300 text-[#123B5A] focus:ring-[#F5A000] h-4 w-4"
              />
              <span className="text-xs font-semibold text-slate-800">
                Designate as Primary Emergency Contact for automated notifications & campus alerts
              </span>
            </label>

            {editingGuardian && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.status === "Active"}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      status: e.target.checked ? "Active" : "Inactive",
                    })
                  }
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600 h-4 w-4"
                />
                <span className="text-xs font-medium text-slate-700">
                  Guardian status is Active
                </span>
              </label>
            )}
          </div>

          {/* Modal Actions */}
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
              {editingGuardian ? "Update Guardian" : "Register Guardian"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* =========================================================================
          MODAL 2: 360-DEGREE GUARDIAN PROFILE VIEW
      ========================================================================= */}
      {viewingGuardian && (
        <Modal
          isOpen={true}
          onClose={() => setViewingGuardian(null)}
          title={`Guardian Profile: ${viewingGuardian.fullName}`}
          maxWidth="lg"
        >
          <div className="space-y-6">
            {/* Header Card */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-xl bg-[#123B5A] text-white font-bold text-base flex items-center justify-center shrink-0">
                  {viewingGuardian.fullName
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">{viewingGuardian.fullName}</h3>
                  <div className="flex items-center gap-2 text-xs text-slate-600 mt-0.5">
                    <span className="font-mono text-[#123B5A] font-semibold">
                      {viewingGuardian.guardianId}
                    </span>
                    <span>•</span>
                    <span className="font-medium text-slate-700">{viewingGuardian.relationship}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {viewingGuardian.isEmergencyContact && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-red-100 text-red-800 border border-red-200">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Emergency Contact
                  </span>
                )}
                <Badge variant={viewingGuardian.status === "Active" ? "success" : "neutral"}>
                  {viewingGuardian.status}
                </Badge>
              </div>
            </div>

            {/* Details Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Contact Information */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-white">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" />
                  Contact Information
                </h4>
                <div className="space-y-2">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Primary Phone:</span>
                    <span className="font-medium text-slate-800">{viewingGuardian.phone}</span>
                  </div>
                  {viewingGuardian.alternatePhone && (
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500">Alternate Phone:</span>
                      <span className="font-medium text-slate-800">{viewingGuardian.alternatePhone}</span>
                    </div>
                  )}
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Email Address:</span>
                    <span className="font-medium text-slate-800">{viewingGuardian.email}</span>
                  </div>
                  <div className="py-1">
                    <span className="text-slate-500 block mb-0.5">Address:</span>
                    <span className="font-medium text-slate-800 leading-relaxed">
                      {viewingGuardian.addressLine}, {viewingGuardian.city}, {viewingGuardian.state} - {viewingGuardian.postalCode}
                    </span>
                  </div>
                </div>
              </div>

              {/* Professional & Registry Info */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-white">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                  <Briefcase className="h-3.5 w-3.5" />
                  Professional Profile
                </h4>
                <div className="space-y-2">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Occupation:</span>
                    <span className="font-medium text-slate-800">{viewingGuardian.occupation}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Employer / Org:</span>
                    <span className="font-medium text-slate-800">{viewingGuardian.company || "Self-Employed / Independent"}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Relationship:</span>
                    <span className="font-medium text-slate-800">{viewingGuardian.relationship}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Registered On:</span>
                    <span className="font-medium text-slate-800">
                      {new Date(viewingGuardian.createdAt).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Linked Students Section */}
            <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5" />
                  Linked Students & Wards ({viewingGuardian.studentIds.length})
                </h4>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    handleOpenLinkModal(viewingGuardian);
                  }}
                  className="text-xs h-7 gap-1 border-teal-300 text-teal-700 hover:bg-teal-50"
                >
                  <Plus className="h-3 w-3" />
                  Link Student
                </Button>
              </div>

              {viewingGuardian.studentIds.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  No students are currently linked to this guardian record.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {students
                    .filter(
                      (s) =>
                        viewingGuardian.studentIds.includes(s.id) ||
                        viewingGuardian.studentIds.includes(s.studentId)
                    )
                    .map((child) => (
                      <div
                        key={child.id}
                        className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-bold text-[#123B5A]">
                              {child.rollNumber}
                            </span>
                            <Badge variant={child.status === "Active" ? "success" : "neutral"}>
                              {child.status}
                            </Badge>
                          </div>
                          <h5 className="font-semibold text-slate-900 text-sm mt-1">
                            {child.fullName}
                          </h5>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {child.className} {child.sectionName ? `(${child.sectionName})` : ""}
                          </p>
                          <p className="text-xs text-slate-500">
                            {child.departmentName}
                          </p>
                        </div>

                        <div className="mt-3 pt-2 border-t border-slate-200/80 flex items-center justify-between">
                          <span className="text-[11px] text-slate-500">
                            Adm: {child.admissionNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleUnlinkStudent(viewingGuardian.id, child.id, child.fullName)
                            }
                            className="text-xs text-red-600 hover:text-red-800 font-medium hover:underline"
                          >
                            Unlink Student
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* Parent Portal Access & Security Card */}
            <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wider text-[11px] text-[#123B5A] flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[#F5A000]" />
                  Parent Portal Access & Authentication Status
                </h4>
                {getGuardianPortalBadge(viewingGuardian)}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500 block mb-0.5">Parent Portal Username / Email:</span>
                  <span className="font-semibold text-slate-800">
                    {viewingGuardian.email || "No email registered"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">Portal Destination:</span>
                  <span className="font-semibold text-slate-800">
                    /dashboard (Parent Dashboard via /login)
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-slate-600 text-[11px] leading-relaxed">
                Parents share the unified <span className="font-bold">/login</span> portal and access
                the Parent Dashboard at <span className="font-bold">/dashboard</span>. They can seamlessly
                switch between their verified linked children.
              </div>

              <div className="pt-1 flex items-center justify-between">
                <span className="text-slate-500 text-[11px]">
                  Requires verified relationship before credentials can be generated.
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const g = viewingGuardian;
                    setViewingGuardian(null);
                    handleOpenCredentialModal(g);
                  }}
                  leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                >
                  Manage Credentials
                </Button>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-200">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const g = viewingGuardian;
                  setViewingGuardian(null);
                  openEditModal(g);
                }}
                className="gap-1.5"
              >
                <Edit2 className="h-3.5 w-3.5" />
                Edit Guardian
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewingGuardian(null)}
              >
                Close Profile
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* =========================================================================
          MODAL 3: LINK STUDENT TO GUARDIAN
      ========================================================================= */}
      {linkingGuardian && (
        <Modal
          isOpen={true}
          onClose={() => setLinkingGuardian(null)}
          title={`Link Student to Guardian: ${linkingGuardian.fullName}`}
          maxWidth="md"
        >
          <div className="space-y-4">
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800">
              Select an enrolled student to establish a verified guardian-student relationship. A guardian can be linked to multiple children/wards.
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Select Student <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedStudentToLink}
                onChange={(e) => setSelectedStudentToLink(e.target.value)}
                className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#F5A000]"
              >
                <option value="">-- Choose student from active directory --</option>
                {students
                  .filter(
                    (st) =>
                      !linkingGuardian.studentIds.includes(st.id) &&
                      !linkingGuardian.studentIds.includes(st.studentId)
                  )
                  .map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.rollNumber}) — {st.className} ({st.departmentName})
                    </option>
                  ))}
              </select>
            </div>

            {students.filter(
              (st) =>
                !linkingGuardian.studentIds.includes(st.id) &&
                !linkingGuardian.studentIds.includes(st.studentId)
            ).length === 0 && (
              <p className="text-xs text-amber-600 bg-amber-50 p-2.5 rounded border border-amber-200">
                All currently registered students are already linked to this guardian.
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
              <Button
                variant="outline"
                onClick={() => setLinkingGuardian(null)}
              >
                Cancel
              </Button>
              <Button
                onClick={handleConfirmLinkStudent}
                disabled={!selectedStudentToLink}
                className="bg-[#F5A000] hover:bg-[#F5A000]/90 text-white"
              >
                Confirm Link
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* =========================================================================
          MODAL 4: PARENT PORTAL CREDENTIAL MANAGEMENT
      ========================================================================= */}
      <CredentialManagementModal
        isOpen={isCredentialModalOpen}
        onClose={() => setIsCredentialModalOpen(false)}
        entityType="PARENT"
        entity={credentialGuardian ? {
          id: credentialGuardian.id,
          fullName: credentialGuardian.fullName,
          email: credentialGuardian.email,
          guardianUniqueId: credentialGuardian.guardianId,
          relationship: credentialGuardian.relationship,
          userId: credentialGuardian.portalUserId,
          portalStatus: credentialGuardian.portalStatus,
          portalAccess: credentialGuardian.portalAccess,
          lastLoginAt: credentialGuardian.lastLoginAt,
          linkedChildren: (credentialGuardian.studentIds || []).map((sid) => {
            const stu = students.find((s) => s.id === sid || s.studentId === sid);
            return {
              id: stu?.id || sid,
              fullName: stu?.fullName || `Student ${sid}`,
              rollNumber: stu?.rollNumber,
              isVerified: true,
            };
          }),
        } : null}
        onStatusUpdated={handleCredentialStatusUpdated}
      />

      {/* =========================================================================
          MODAL 5: GUARDIAN EMAIL DISPATCHER MODAL
      ========================================================================= */}
      <EmailDispatchModal
        isOpen={isEmailModalOpen}
        onClose={() => {
          setIsEmailModalOpen(false);
          setEmailGuardian(null);
        }}
        initialRole="PARENT"
        allowedRoles={["PARENT"]}
        lockRole={true}
        preselectedRecipients={
          emailGuardian
            ? [
                {
                  id: emailGuardian.portalUserId || emailGuardian.id,
                  name: emailGuardian.fullName,
                  email: emailGuardian.email,
                  role: "PARENT",
                },
              ]
            : []
        }
      />

      {/* =========================================================================
          MODAL 6: GUARDIAN ARCHIVE CONFIRMATION MODAL
      ========================================================================= */}
      {archivingGuardian && (
        <Modal
          isOpen={isArchiveModalOpen}
          onClose={() => {
            if (!isArchivingSubmitting) {
              setIsArchiveModalOpen(false);
              setArchivingGuardian(null);
              setArchivingDependencies(null);
            }
          }}
          title={`Archive Guardian: ${archivingGuardian.fullName}`}
          description="Safely archive guardian profile and revoke access to student records."
          maxWidth="md"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsArchiveModalOpen(false);
                  setArchivingGuardian(null);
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
                onClick={() => handleConfirmArchive(archivingDependencies?.hasActiveStudents || false)}
                disabled={isArchivingSubmitting || isLoadingDependencies}
              >
                {isArchivingSubmitting
                  ? "Archiving..."
                  : archivingDependencies?.hasActiveStudents
                  ? "Acknowledge Links & Confirm Archive"
                  : "Confirm Archive"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-sm text-slate-700">
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1 text-xs">
              <div><span className="font-semibold text-slate-900">Name:</span> {archivingGuardian.fullName}</div>
              <div><span className="font-semibold text-slate-900">Guardian ID:</span> {archivingGuardian.guardianId}</div>
              <div><span className="font-semibold text-slate-900">Relationship:</span> {archivingGuardian.relationship}</div>
              <div><span className="font-semibold text-slate-900">Phone:</span> {archivingGuardian.phone}</div>
              <div><span className="font-semibold text-slate-900">Email:</span> {archivingGuardian.email || "N/A"}</div>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5 text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                Archival Safeguards & Privacy Enforcements:
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-amber-800">
                <li>Guardian portal login will be disabled immediately.</li>
                <li>Access to linked student academic records will be revoked.</li>
                <li>Student records and historical relationship links are permanently preserved.</li>
                <li>Guardian will be moved to the Archived Records view.</li>
              </ul>
            </div>

            {isLoadingDependencies ? (
              <div className="text-xs text-slate-500 italic py-2 text-center">
                Checking active student relationship safeguards...
              </div>
            ) : archivingDependencies?.hasActiveStudents ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-900 text-xs space-y-2">
                <div className="font-semibold text-red-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  Active Linked Students Detected ({archivingDependencies.activeStudents.length}):
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                  {archivingDependencies.activeStudents.map((child: any) => (
                    <div key={child.studentId} className="bg-white p-1.5 rounded border border-red-100 flex justify-between items-center text-[11px]">
                      <div>
                        <span className="font-bold text-slate-800">{child.fullName}</span> ({child.rollNumber})
                      </div>
                      <div className="text-slate-500 font-mono text-[10px]">
                        Relation: {child.relationship} | Adm: {child.admissionNumber}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-red-700">
                  Archiving this guardian will revoke their portal access while safely preserving the students and relationship history.
                </p>
              </div>
            ) : (
              <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 p-2 rounded flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                No active student links detected. Safe to archive immediately.
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
