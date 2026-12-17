"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Barcode,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Plus,
  QrCode,
  RefreshCw,
  RotateCw,
  ScanLine,
  Search,
  Settings,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Modal } from "@/components/shared/Modal";
import { useAdminPermissions, useAdminRole } from "@/components/layout/AdminLayout";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { ALL_DIVISIONS_ID, useDivision } from "@/lib/division-store";

interface LibraryBookCopy {
  id: string;
  accessionNumber: string;
  barcode?: string | null;
  qrCode?: string | null;
  condition: string;
  status: string;
  rackLocation?: string | null;
  notes?: string | null;
}

interface LibraryBookItem {
  id: string;
  title: string;
  isbn: string;
  author: string;
  category: string;
  publisher?: string;
  edition?: string;
  publicationYear?: number | null;
  callNumber?: string | null;
  price?: number | null;
  totalCopies: number;
  availableCopies: number;
  shelfLocation?: string;
  description?: string;
  copies?: LibraryBookCopy[];
}

interface BookIssueItem {
  id: string;
  bookId: string;
  copyId?: string | null;
  accessionNumber?: string | null;
  barcode?: string | null;
  bookTitle: string;
  isbn: string;
  borrowerUserId: string;
  borrowerName: string;
  borrowerRole: "STUDENT" | "TEACHER" | "STAFF";
  borrowerIdentifier?: string;
  issueDate: string;
  dueDate: string;
  returnDate?: string;
  renewalCount: number;
  status: string;
  fineAmount: number;
  estimatedFine?: number;
  isOverdue?: boolean;
  daysOverdue?: number;
  finePaid?: boolean;
  fineWaived?: boolean;
  remarks?: string;
}

interface ReservationItem {
  id: string;
  bookId: string;
  copyId?: string | null;
  accessionNumber?: string | null;
  bookTitle: string;
  isbn: string;
  requesterUserId: string;
  requesterRole: string;
  requesterName: string;
  requesterIdentifier?: string | null;
  status: string;
  queuePosition: number;
  reservedAt: string;
  expiresAt?: string | null;
}

interface LibraryPolicyState {
  studentMaxBooks: number;
  studentLoanDays: number;
  staffMaxBooks: number;
  staffLoanDays: number;
  maxRenewals: number;
  renewalDays: number;
  dailyOverdueFine: number;
  graceDays: number;
  lostBookFineMultiplier: number;
  lostBookProcessingFee: number;
  reservationExpiryHours: number;
  allowSelfReservation: boolean;
}

interface BorrowerOption {
  userId: string;
  name: string;
  identifier: string;
  role: "STUDENT" | "TEACHER";
  department?: string;
}

type AdminLibraryTab = "catalog" | "circulation" | "reservations" | "policy";

export default function AdminLibraryPage() {
  const role = useAdminRole();
  const permissions = useAdminPermissions();
  const canWrite = hasPermission(permissions, PERMISSIONS.LIBRARY_WRITE, role);
  const { activeDivisionId } = useDivision();
  const divisionParam =
    activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID ? activeDivisionId : "";

  const [tab, setTab] = useState<AdminLibraryTab>("catalog");
  const [books, setBooks] = useState<LibraryBookItem[]>([]);
  const [issues, setIssues] = useState<BookIssueItem[]>([]);
  const [reservations, setReservations] = useState<ReservationItem[]>([]);
  const [policy, setPolicy] = useState<LibraryPolicyState>({
    studentMaxBooks: 3,
    studentLoanDays: 14,
    staffMaxBooks: 5,
    staffLoanDays: 30,
    maxRenewals: 2,
    renewalDays: 7,
    dailyOverdueFine: 5,
    graceDays: 0,
    lostBookFineMultiplier: 1,
    lostBookProcessingFee: 100,
    reservationExpiryHours: 48,
    allowSelfReservation: true,
  });
  const [borrowers, setBorrowers] = useState<{ students: BorrowerOption[]; staff: BorrowerOption[] }>({
    students: [],
    staff: [],
  });

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [issueStatusFilter, setIssueStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick scan/lookup
  const [scanInput, setScanInput] = useState("");
  const [scanResult, setScanResult] = useState<{
    copy: LibraryBookCopy;
    book: LibraryBookItem;
    activeIssue: BookIssueItem | null;
  } | null>(null);

  // Add/Edit book modal
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<LibraryBookItem | null>(null);
  const [bookForm, setBookForm] = useState({
    title: "",
    isbn: "",
    author: "",
    category: "General",
    publisher: "",
    edition: "",
    publicationYear: "",
    callNumber: "",
    shelfLocation: "Main Stack",
    price: "",
    totalCopies: "1",
    accessionPrefix: "",
    description: "",
  });

  // Copies modal
  const [copiesModalBook, setCopiesModalBook] = useState<LibraryBookItem | null>(null);
  const [addCopiesCount, setAddCopiesCount] = useState("1");

  // Issue modal
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueForm, setIssueForm] = useState({
    bookId: "",
    copyId: "",
    borrowerRole: "STUDENT" as "STUDENT" | "TEACHER",
    borrowerUserId: "",
    dueDateDays: "",
    remarks: "",
  });

  // Reserve modal (for Librarian to queue a reservation for a member)
  const [reserveModalBook, setReserveModalBook] = useState<LibraryBookItem | null>(null);
  const [reserveForm, setReserveForm] = useState({
    requesterRole: "STUDENT" as "STUDENT" | "TEACHER",
    requesterUserId: "",
  });

  // Return modal
  const [returnModalIssue, setReturnModalIssue] = useState<BookIssueItem | null>(null);
  const [returnForm, setReturnForm] = useState({
    conditionOnReturn: "GOOD" as "GOOD" | "FAIR" | "DAMAGED" | "LOST",
    fineWaived: false,
    remarks: "",
  });

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const bookParams = new URLSearchParams();
      if (search.trim()) bookParams.set("search", search.trim());
      if (categoryFilter !== "ALL") bookParams.set("category", categoryFilter);
      if (divisionParam) bookParams.set("divisionId", divisionParam);

      const issueParams = new URLSearchParams({ view: "issues" });
      if (issueStatusFilter !== "ALL") issueParams.set("status", issueStatusFilter);

      const [booksRes, issuesRes, resvRes, policyRes, borrowersRes] = await Promise.all([
        fetch(`/api/admin/library?${bookParams.toString()}`, { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/admin/library?${issueParams.toString()}`, { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/admin/library?view=reservations`, { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/admin/library?view=policy${divisionParam ? `&divisionId=${divisionParam}` : ""}`, {
          cache: "no-store",
        }).then((r) => r.json()),
        fetch(`/api/admin/library?view=borrowers`, { cache: "no-store" }).then((r) => r.json()),
      ]);

      if (!booksRes.success) throw new Error(booksRes.error || "Failed to load library catalog.");
      setBooks(Array.isArray(booksRes.data) ? booksRes.data : []);
      if (issuesRes.success) setIssues(Array.isArray(issuesRes.data) ? issuesRes.data : []);
      if (resvRes.success) setReservations(Array.isArray(resvRes.data) ? resvRes.data : []);
      if (policyRes.success && policyRes.data) setPolicy(policyRes.data);
      if (borrowersRes.success && borrowersRes.data) setBorrowers(borrowersRes.data);
    } catch (err: any) {
      setError(err?.message || "Failed to load library workspace.");
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, divisionParam, issueStatusFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const categories = useMemo(() => {
    const s = new Set<string>();
    for (const b of books) if (b.category) s.add(b.category);
    return ["ALL", ...Array.from(s).sort()];
  }, [books]);

  const kpis = useMemo(() => {
    const totalTitles = books.length;
    const totalCopies = books.reduce((a, b) => a + b.totalCopies, 0);
    const availableCopies = books.reduce((a, b) => a + b.availableCopies, 0);
    const activeIssues = issues.filter((i) => i.status === "ISSUED" || i.status === "OVERDUE");
    const overdueCount = activeIssues.filter((i) => i.isOverdue).length;
    const pendingRes = reservations.filter((r) => r.status === "PENDING" || r.status === "READY").length;
    const finesTotal = issues.reduce((a, i) => a + Number(i.fineAmount || 0), 0);
    return {
      totalTitles,
      totalCopies,
      availableCopies,
      activeCount: activeIssues.length,
      overdueCount,
      pendingRes,
      finesTotal,
    };
  }, [books, issues, reservations]);

  const handleLookupScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    try {
      setSubmitting(true);
      const res = await fetch(
        `/api/admin/library?view=lookup&code=${encodeURIComponent(scanInput.trim())}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Code not found.");
      }
      setScanResult(json.data);
      toast.success(`Found ${json.data.copy.accessionNumber} (${json.data.copy.status})`);
    } catch (err: any) {
      setScanResult(null);
      toast.error(err?.message || "Lookup failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const openAddBook = () => {
    setEditingBook(null);
    setBookForm({
      title: "",
      isbn: "",
      author: "",
      category: "General",
      publisher: "",
      edition: "",
      publicationYear: "",
      callNumber: "",
      shelfLocation: "Main Stack",
      price: "",
      totalCopies: "1",
      accessionPrefix: "",
      description: "",
    });
    setBookModalOpen(true);
  };

  const openEditBook = (book: LibraryBookItem) => {
    setEditingBook(book);
    setBookForm({
      title: book.title,
      isbn: book.isbn,
      author: book.author,
      category: book.category,
      publisher: book.publisher || "",
      edition: book.edition || "",
      publicationYear: book.publicationYear ? String(book.publicationYear) : "",
      callNumber: book.callNumber || "",
      shelfLocation: book.shelfLocation || "Main Stack",
      price: book.price !== null && book.price !== undefined ? String(book.price) : "",
      totalCopies: String(book.totalCopies),
      accessionPrefix: "",
      description: book.description || "",
    });
    setBookModalOpen(true);
  };

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const method = editingBook ? "PUT" : "POST";
      const payload = {
        ...(editingBook ? { id: editingBook.id } : {}),
        title: bookForm.title,
        isbn: bookForm.isbn,
        author: bookForm.author,
        category: bookForm.category || "General",
        publisher: bookForm.publisher || undefined,
        edition: bookForm.edition || undefined,
        publicationYear: bookForm.publicationYear ? Number(bookForm.publicationYear) : null,
        callNumber: bookForm.callNumber || undefined,
        shelfLocation: bookForm.shelfLocation || undefined,
        price: bookForm.price ? Number(bookForm.price) : null,
        totalCopies: Number(bookForm.totalCopies || 1),
        accessionPrefix: bookForm.accessionPrefix || undefined,
        description: bookForm.description || undefined,
        divisionId: divisionParam || null,
      };
      const res = await fetch("/api/admin/library", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to save book.");
      toast.success(json.message || "Saved book.");
      setBookModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save book.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveBook = async (book: LibraryBookItem) => {
    if (!window.confirm(`Archive '${book.title}' from the active library catalogue?`)) return;
    try {
      const res = await fetch(`/api/admin/library?id=${encodeURIComponent(book.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Unable to archive book.");
      toast.success(json.message || "Book archived.");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Unable to archive book.");
    }
  };

  const handleAddCopies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copiesModalBook) return;
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "ADD_COPIES",
          bookId: copiesModalBook.id,
          count: Number(addCopiesCount || 1),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to add copies.");
      toast.success(json.message);
      await loadAll();
      const updatedRes = await fetch(`/api/admin/library?view=copies&bookId=${copiesModalBook.id}`);
      const updatedJson = await updatedRes.json();
      if (updatedJson.success) {
        setCopiesModalBook({ ...copiesModalBook, copies: updatedJson.data });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to add copies.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkCopyCondition = async (copyId: string, condition: "LOST" | "DAMAGED") => {
    const reason = window.prompt(`Enter reason for marking copy ${condition}:`) || condition;
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "MARK_LOST_OR_DAMAGED", copyId, condition, reason }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to update copy.");
      toast.success(`Copy marked ${condition}.`);
      await loadAll();
      if (copiesModalBook) {
        const updatedRes = await fetch(`/api/admin/library?view=copies&bookId=${copiesModalBook.id}`);
        const updatedJson = await updatedRes.json();
        if (updatedJson.success) setCopiesModalBook({ ...copiesModalBook, copies: updatedJson.data });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to update copy.");
    } finally {
      setSubmitting(false);
    }
  };

  const openIssueModal = (prefillBookId = "", prefillCopyId = "") => {
    setIssueForm({
      bookId: prefillBookId || books[0]?.id || "",
      copyId: prefillCopyId,
      borrowerRole: "STUDENT",
      borrowerUserId: borrowers.students[0]?.userId || "",
      dueDateDays: "",
      remarks: "",
    });
    setIssueModalOpen(true);
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const list = issueForm.borrowerRole === "STUDENT" ? borrowers.students : borrowers.staff;
    const borrower = list.find((b) => b.userId === issueForm.borrowerUserId);
    if (!borrower) {
      toast.error("Please select a valid borrower.");
      return;
    }
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "ISSUE_BOOK",
          bookId: issueForm.bookId,
          copyId: issueForm.copyId || undefined,
          borrowerUserId: borrower.userId,
          borrowerRole: borrower.role,
          borrowerName: borrower.name,
          borrowerIdentifier: borrower.identifier,
          dueDateDays: issueForm.dueDateDays ? Number(issueForm.dueDateDays) : undefined,
          remarks: issueForm.remarks || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to issue book.");
      toast.success(json.message);
      setIssueModalOpen(false);
      setScanResult(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to issue book.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnModalIssue) return;
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "RETURN_BOOK",
          issueId: returnModalIssue.id,
          conditionOnReturn: returnForm.conditionOnReturn,
          fineWaived: returnForm.fineWaived,
          remarks: returnForm.remarks || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to return book.");
      toast.success(json.message);
      setReturnModalIssue(null);
      setScanResult(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to return book.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRenewIssue = async (issueId: string) => {
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "RENEW_BOOK", issueId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to renew loan.");
      toast.success(json.message);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to renew loan.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReserveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reserveModalBook || !reserveForm.requesterUserId) return;
    const pool = reserveForm.requesterRole === "STUDENT" ? borrowers.students : borrowers.staff;
    const member = pool.find((b) => b.userId === reserveForm.requesterUserId);
    if (!member) {
      toast.error("Please select a valid member.");
      return;
    }
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "RESERVE_BOOK",
          bookId: reserveModalBook.id,
          requesterUserId: member.userId,
          requesterRole: member.role,
          requesterName: member.name,
          requesterIdentifier: member.identifier,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to create reservation.");
      toast.success(json.message || "Reservation created.");
      setReserveModalBook(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create reservation.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettleFine = async (issueId: string, action: "PAID" | "WAIVED") => {
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "SETTLE_FINE", issueId, action }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to settle fine.");
      toast.success(json.message);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to settle fine.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFulfillReservation = async (resv: ReservationItem) => {
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "ISSUE_BOOK",
          bookId: resv.bookId,
          copyId: resv.copyId || undefined,
          borrowerUserId: resv.requesterUserId,
          borrowerRole: resv.requesterRole,
          borrowerName: resv.requesterName,
          borrowerIdentifier: resv.requesterIdentifier || undefined,
          remarks: `Fulfilled reservation ${resv.id}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to issue reservation.");
      toast.success(json.message);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to issue reservation.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelReservation = async (reservationId: string) => {
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "CANCEL_RESERVATION", reservationId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to cancel reservation.");
      toast.success("Reservation cancelled.");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to cancel reservation.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/library", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "UPDATE_POLICY",
          ...policy,
          divisionId: divisionParam || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to save policy.");
      toast.success("Library policy saved.");
      setPolicy(json.data);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save policy.");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedBookForIssue = books.find((b) => b.id === issueForm.bookId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#123B5A] flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-[#F5A000]" />
            Library Management &amp; Circulation
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Relational catalogue with accession numbers, barcodes/QR, borrowing limits, reservations, and overdue fines.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/reports?type=library">
            <Button variant="outline" size="sm">
              <BarChart3 className="w-4 h-4 mr-1.5" />
              Circulation Reports
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canWrite && (
            <>
              <Button variant="outline" size="sm" onClick={() => openIssueModal()}>
                <ClipboardCheck className="w-4 h-4 mr-1.5" />
                Issue Book
              </Button>
              <Button size="sm" onClick={openAddBook} className="bg-[#123B5A] hover:bg-[#0D2B42]">
                <Plus className="w-4 h-4 mr-1.5" />
                Add Book
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Titles</p>
            <p className="text-xl font-bold text-[#123B5A] mt-0.5">{kpis.totalTitles}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Copies Avail.</p>
            <p className="text-xl font-bold text-emerald-600 mt-0.5">
              {kpis.availableCopies} <span className="text-xs font-normal text-slate-500">/ {kpis.totalCopies}</span>
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Active Loans</p>
            <p className="text-xl font-bold text-[#123B5A] mt-0.5">{kpis.activeCount}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Overdue</p>
            <p className={`text-xl font-bold mt-0.5 ${kpis.overdueCount > 0 ? "text-rose-600" : "text-slate-700"}`}>
              {kpis.overdueCount}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Reservations</p>
            <p className="text-xl font-bold text-amber-600 mt-0.5">{kpis.pendingRes}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Fines Assessed</p>
            <p className="text-xl font-bold text-[#123B5A] mt-0.5">₹{kpis.finesTotal.toFixed(0)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Quick Barcode / Accession / QR Lookup Bar */}
      <Card className="border-slate-200 bg-slate-50/60">
        <CardContent className="p-3.5">
          <form onSubmit={handleLookupScan} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <ScanLine className="w-4 h-4 text-[#123B5A] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Scan or enter Accession No., Barcode, or QR Code (e.g. ACC-...)..."
                className="pl-9 bg-white text-xs h-9"
              />
            </div>
            <Button type="submit" size="sm" variant="outline" disabled={submitting}>
              <Barcode className="w-4 h-4 mr-1.5" />
              Lookup Copy
            </Button>
          </form>

          {scanResult && (
            <div className="mt-3 p-3 rounded-lg bg-white border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-[#123B5A]">
                  {scanResult.book.title} — <span className="font-mono">{scanResult.copy.accessionNumber}</span>
                </p>
                <p className="text-slate-600 mt-0.5">
                  Barcode: <span className="font-mono">{scanResult.copy.barcode || "—"}</span> • Status:{" "}
                  <Badge variant={scanResult.copy.status === "AVAILABLE" ? "success" : "warning"}>
                    {scanResult.copy.status}
                  </Badge>
                  {scanResult.activeIssue && (
                    <span className="ml-2">
                      Issued to <strong>{scanResult.activeIssue.borrowerName}</strong> (Due{" "}
                      {scanResult.activeIssue.dueDate.slice(0, 10)})
                    </span>
                  )}
                </p>
              </div>
              {canWrite && (
                <div className="flex flex-wrap gap-2">
                  {scanResult.copy.status === "AVAILABLE" && (
                    <Button
                      size="sm"
                      onClick={() => openIssueModal(scanResult.book.id, scanResult.copy.id)}
                    >
                      Issue This Copy
                    </Button>
                  )}
                  {scanResult.activeIssue && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReturnForm({ conditionOnReturn: "GOOD", fineWaived: false, remarks: "" });
                          setReturnModalIssue(scanResult.activeIssue);
                        }}
                      >
                        Return
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleRenewIssue(scanResult.activeIssue!.id)}
                      >
                        Renew
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setScanResult(null)}>
                    Dismiss
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1.5 border border-slate-200">
        {[
          { id: "catalog" as const, label: `Catalogue & Copies (${books.length})`, icon: BookOpen },
          { id: "circulation" as const, label: `Circulation & Fines (${issues.length})`, icon: ClipboardCheck },
          { id: "reservations" as const, label: `Reservations (${kpis.pendingRes})`, icon: BookMarked },
          { id: "policy" as const, label: "Borrowing & Fine Policy", icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? "bg-[#123B5A] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/80"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: CATALOGUE */}
      {tab === "catalog" && (
        <Card className="border-slate-200">
          <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <CardTitle className="text-base">Book Catalogue ({books.length})</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Title, author, ISBN, accession..."
                  className="pl-9 h-9 text-xs"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === "ALL" ? "All Categories" : cat}
                  </option>
                ))}
              </select>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title &amp; Author</TableHead>
                    <TableHead>ISBN / Call No.</TableHead>
                    <TableHead>Category &amp; Shelf</TableHead>
                    <TableHead>Copies</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {books.length === 0 ? (
                    <TableEmpty
                      colSpan={5}
                      message={loading ? "Loading library catalogue..." : "No library books found."}
                    />
                  ) : (
                    books.map((book) => (
                      <TableRow key={book.id}>
                        <TableCell className="text-xs">
                          <p className="font-semibold text-slate-900">{book.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {book.author}
                            {book.publisher ? ` • ${book.publisher}` : ""}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs font-mono text-slate-600">
                          <div>{book.isbn}</div>
                          {book.callNumber && (
                            <div className="text-[11px] text-slate-400">{book.callNumber}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div>{book.category}</div>
                          <div className="text-[11px] text-slate-500">
                            {book.shelfLocation || "Main Stack"}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={book.availableCopies > 0 ? "success" : "warning"}>
                            {book.availableCopies} / {book.totalCopies} avail.
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setCopiesModalBook(book)}
                            >
                              <QrCode className="w-3.5 h-3.5 mr-1" />
                              Copies ({book.copies?.length ?? book.totalCopies})
                            </Button>
                            {canWrite && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={book.availableCopies <= 0}
                                  onClick={() => openIssueModal(book.id)}
                                >
                                  Issue
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setReserveForm({ requesterRole: "STUDENT", requesterUserId: "" });
                                    setReserveModalBook(book);
                                  }}
                                >
                                  Reserve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => openEditBook(book)}
                                  title="Edit book"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => void handleArchiveBook(book)}
                                  title="Archive book"
                                >
                                  <Archive className="w-3.5 h-3.5 text-rose-600" />
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 2: CIRCULATION */}
      {tab === "circulation" && (
        <Card className="border-slate-200">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-base">Circulation Register ({issues.length})</CardTitle>
            <div className="flex items-center gap-2">
              <select
                value={issueStatusFilter}
                onChange={(e) => setIssueStatusFilter(e.target.value)}
                className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
              >
                <option value="ALL">All Statuses</option>
                <option value="ISSUED">Issued (Active)</option>
                <option value="OVERDUE">Overdue Only</option>
                <option value="RETURNED">Returned</option>
                <option value="LOST">Lost</option>
                <option value="DAMAGED">Damaged</option>
              </select>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Book &amp; Accession</TableHead>
                    <TableHead>Borrower</TableHead>
                    <TableHead>Issued / Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Fine</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {issues.length === 0 ? (
                    <TableEmpty colSpan={6} message="No circulation transactions found." />
                  ) : (
                    issues.map((issue) => {
                      const isActive = issue.status === "ISSUED" || issue.status === "OVERDUE";
                      const fineDisplay = isActive ? issue.estimatedFine ?? 0 : issue.fineAmount;
                      return (
                        <TableRow key={issue.id}>
                          <TableCell className="text-xs">
                            <p className="font-semibold text-slate-900">{issue.bookTitle}</p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {issue.accessionNumber || issue.isbn}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            <p className="font-medium text-slate-900">{issue.borrowerName}</p>
                            <p className="text-[11px] text-slate-500">
                              {issue.borrowerRole}
                              {issue.borrowerIdentifier ? ` • ${issue.borrowerIdentifier}` : ""}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div>Out: {new Date(issue.issueDate).toLocaleDateString("en-IN")}</div>
                            <div className={issue.isOverdue ? "text-rose-600 font-semibold" : "text-slate-500"}>
                              Due: {new Date(issue.dueDate).toLocaleDateString("en-IN")}
                              {issue.renewalCount > 0 ? ` (Ren. ${issue.renewalCount})` : ""}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                issue.status === "RETURNED"
                                  ? "success"
                                  : issue.isOverdue || issue.status === "LOST" || issue.status === "DAMAGED"
                                    ? "destructive"
                                    : "info"
                              }
                            >
                              {issue.isOverdue ? `OVERDUE (${issue.daysOverdue}d)` : issue.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold">
                            <div>₹{Number(fineDisplay).toFixed(2)}</div>
                            {!isActive && issue.fineAmount > 0 && (
                              <div className="text-[10px] font-normal text-slate-500">
                                {issue.finePaid ? "Paid" : issue.fineWaived ? "Waived" : "Unpaid"}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {canWrite && (
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                {isActive && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setReturnForm({
                                          conditionOnReturn: "GOOD",
                                          fineWaived: false,
                                          remarks: "",
                                        });
                                        setReturnModalIssue(issue);
                                      }}
                                    >
                                      Return
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => void handleRenewIssue(issue.id)}
                                      title="Renew loan"
                                    >
                                      <RotateCw className="w-3.5 h-3.5" />
                                    </Button>
                                  </>
                                )}
                                {!isActive && issue.fineAmount > 0 && !issue.finePaid && !issue.fineWaived && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => void handleSettleFine(issue.id, "PAID")}
                                    >
                                      Mark Paid
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => void handleSettleFine(issue.id, "WAIVED")}
                                    >
                                      Waive
                                    </Button>
                                  </>
                                )}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: RESERVATIONS */}
      {tab === "reservations" && (
        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="text-base">Reservations Queue ({reservations.length})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Book</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead>Queue / Copy</TableHead>
                    <TableHead>Reserved / Expires</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reservations.length === 0 ? (
                    <TableEmpty colSpan={6} message="No reservations found." />
                  ) : (
                    reservations.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-xs">
                          <p className="font-semibold text-slate-900">{r.bookTitle}</p>
                          <p className="text-[11px] font-mono text-slate-500">{r.isbn}</p>
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-medium text-slate-900">{r.requesterName}</p>
                          <p className="text-[11px] text-slate-500">
                            {r.requesterRole}
                            {r.requesterIdentifier ? ` • ${r.requesterIdentifier}` : ""}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs font-mono">
                          {r.accessionNumber || `Queue #${r.queuePosition}`}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div>{new Date(r.reservedAt).toLocaleDateString("en-IN")}</div>
                          {r.expiresAt && (
                            <div className="text-[11px] text-amber-700">
                              Exp: {new Date(r.expiresAt).toLocaleString("en-IN")}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              r.status === "READY"
                                ? "success"
                                : r.status === "PENDING"
                                  ? "warning"
                                  : r.status === "FULFILLED"
                                    ? "info"
                                    : "secondary"
                            }
                          >
                            {r.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {canWrite && (r.status === "PENDING" || r.status === "READY") && (
                            <div className="inline-flex gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleFulfillReservation(r)}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                                Issue Now
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void handleCancelReservation(r.id)}
                              >
                                <XCircle className="w-3.5 h-3.5 text-rose-600" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 4: POLICY */}
      {tab === "policy" && (
        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="text-base">Borrowing Limits, Overdue Fines &amp; Lost Book Policy</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSavePolicy} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Student Max Books</span>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  disabled={!canWrite}
                  value={policy.studentMaxBooks}
                  onChange={(e) => setPolicy({ ...policy, studentMaxBooks: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Student Loan Days</span>
                <Input
                  type="number"
                  min={1}
                  max={180}
                  disabled={!canWrite}
                  value={policy.studentLoanDays}
                  onChange={(e) => setPolicy({ ...policy, studentLoanDays: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Staff / Teacher Max Books</span>
                <Input
                  type="number"
                  min={1}
                  max={30}
                  disabled={!canWrite}
                  value={policy.staffMaxBooks}
                  onChange={(e) => setPolicy({ ...policy, staffMaxBooks: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Staff / Teacher Loan Days</span>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  disabled={!canWrite}
                  value={policy.staffLoanDays}
                  onChange={(e) => setPolicy({ ...policy, staffLoanDays: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Max Renewals Per Loan</span>
                <Input
                  type="number"
                  min={0}
                  max={10}
                  disabled={!canWrite}
                  value={policy.maxRenewals}
                  onChange={(e) => setPolicy({ ...policy, maxRenewals: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Renewal Extension (Days)</span>
                <Input
                  type="number"
                  min={1}
                  max={90}
                  disabled={!canWrite}
                  value={policy.renewalDays}
                  onChange={(e) => setPolicy({ ...policy, renewalDays: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Daily Overdue Fine (₹)</span>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  disabled={!canWrite}
                  value={policy.dailyOverdueFine}
                  onChange={(e) => setPolicy({ ...policy, dailyOverdueFine: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Overdue Grace Days</span>
                <Input
                  type="number"
                  min={0}
                  max={30}
                  disabled={!canWrite}
                  value={policy.graceDays}
                  onChange={(e) => setPolicy({ ...policy, graceDays: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Lost Book Price Multiplier</span>
                <Input
                  type="number"
                  step="0.1"
                  min={0}
                  max={5}
                  disabled={!canWrite}
                  value={policy.lostBookFineMultiplier}
                  onChange={(e) => setPolicy({ ...policy, lostBookFineMultiplier: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Lost/Damaged Processing Fee (₹)</span>
                <Input
                  type="number"
                  min={0}
                  disabled={!canWrite}
                  value={policy.lostBookProcessingFee}
                  onChange={(e) => setPolicy({ ...policy, lostBookProcessingFee: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Reservation Hold Window (Hours)</span>
                <Input
                  type="number"
                  min={1}
                  max={336}
                  disabled={!canWrite}
                  value={policy.reservationExpiryHours}
                  onChange={(e) => setPolicy({ ...policy, reservationExpiryHours: Number(e.target.value) })}
                />
              </label>
              <label className="flex items-center gap-2 pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={policy.allowSelfReservation}
                  onChange={(e) => setPolicy({ ...policy, allowSelfReservation: e.target.checked })}
                />
                <span className="font-semibold text-slate-700">Allow student/teacher self-reservations</span>
              </label>

              {canWrite && (
                <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
                  <Button type="submit" disabled={submitting} className="bg-[#123B5A] hover:bg-[#0D2B42]">
                    {submitting ? "Saving..." : "Save Library Policy"}
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}

      {/* ADD / EDIT BOOK MODAL */}
      <Modal
        isOpen={bookModalOpen}
        onClose={() => setBookModalOpen(false)}
        title={editingBook ? "Edit Library Book" : "Add Book to Catalogue"}
      >
        <form onSubmit={handleSaveBook} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold">Title *</span>
              <Input
                required
                value={bookForm.title}
                onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Author *</span>
              <Input
                required
                value={bookForm.author}
                onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">ISBN *</span>
              <Input
                required
                value={bookForm.isbn}
                onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Category</span>
              <Input
                value={bookForm.category}
                onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Call Number</span>
              <Input
                value={bookForm.callNumber}
                onChange={(e) => setBookForm({ ...bookForm, callNumber: e.target.value })}
                placeholder="e.g. QA76.73"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Publisher</span>
              <Input
                value={bookForm.publisher}
                onChange={(e) => setBookForm({ ...bookForm, publisher: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Shelf / Rack Location</span>
              <Input
                value={bookForm.shelfLocation}
                onChange={(e) => setBookForm({ ...bookForm, shelfLocation: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Total Copies</span>
              <Input
                type="number"
                min={1}
                value={bookForm.totalCopies}
                onChange={(e) => setBookForm({ ...bookForm, totalCopies: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Book Price (₹)</span>
              <Input
                type="number"
                step="0.01"
                value={bookForm.price}
                onChange={(e) => setBookForm({ ...bookForm, price: e.target.value })}
                placeholder="Used for lost-book fines"
              />
            </label>
            {!editingBook && (
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold">Accession Number Prefix (optional)</span>
                <Input
                  value={bookForm.accessionPrefix}
                  onChange={(e) => setBookForm({ ...bookForm, accessionPrefix: e.target.value })}
                  placeholder="Auto-generates accession numbers, barcodes, and QR codes"
                />
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setBookModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="bg-[#123B5A] hover:bg-[#0D2B42]">
              {submitting ? "Saving..." : editingBook ? "Update Book" : "Add Book & Generate Copies"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* COPIES & ACCESSION / BARCODE MODAL */}
      <Modal
        isOpen={Boolean(copiesModalBook)}
        onClose={() => setCopiesModalBook(null)}
        title={copiesModalBook ? `Physical Copies — ${copiesModalBook.title}` : "Book Copies"}
      >
        {copiesModalBook && (
          <div className="space-y-4 text-xs">
            {canWrite && (
              <form onSubmit={handleAddCopies} className="flex items-center gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                <span className="font-semibold text-slate-700">Add new copies:</span>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={addCopiesCount}
                  onChange={(e) => setAddCopiesCount(e.target.value)}
                  className="w-20 h-8 text-xs bg-white"
                />
                <Button type="submit" size="sm" disabled={submitting}>
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Generate Accession &amp; Barcodes
                </Button>
              </form>
            )}

            <div className="max-h-80 overflow-y-auto border border-slate-200 rounded-lg">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Accession #</TableHead>
                    <TableHead>Barcode / QR</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(copiesModalBook.copies || []).length === 0 ? (
                    <TableEmpty colSpan={4} message="No copy records found." />
                  ) : (
                    (copiesModalBook.copies || []).map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-mono font-semibold text-xs">
                          {c.accessionNumber}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-slate-600">
                          <div>{c.barcode || "—"}</div>
                          <div className="text-[10px] text-slate-400">{c.qrCode || "—"}</div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              c.status === "AVAILABLE"
                                ? "success"
                                : c.status === "LOST" || c.status === "DAMAGED"
                                  ? "destructive"
                                  : "warning"
                            }
                          >
                            {c.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {canWrite && c.status === "AVAILABLE" && (
                            <div className="inline-flex gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const bid = copiesModalBook.id;
                                  setCopiesModalBook(null);
                                  openIssueModal(bid, c.id);
                                }}
                              >
                                Issue
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void handleMarkCopyCondition(c.id, "DAMAGED")}
                                title="Mark damaged"
                              >
                                <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void handleMarkCopyCondition(c.id, "LOST")}
                                title="Mark lost"
                              >
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </Modal>

      {/* ISSUE BOOK MODAL */}
      <Modal
        isOpen={issueModalOpen}
        onClose={() => setIssueModalOpen(false)}
        title="Issue Book to Student or Faculty"
      >
        <form onSubmit={handleIssueSubmit} className="space-y-3 text-xs">
          <label className="space-y-1 block">
            <span className="font-semibold">Book *</span>
            <select
              required
              value={issueForm.bookId}
              onChange={(e) => setIssueForm({ ...issueForm, bookId: e.target.value, copyId: "" })}
              className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
            >
              <option value="">Select book...</option>
              {books
                .filter((b) => b.availableCopies > 0)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.availableCopies} avail.)
                  </option>
                ))}
            </select>
          </label>

          {selectedBookForIssue?.copies && selectedBookForIssue.copies.length > 0 && (
            <label className="space-y-1 block">
              <span className="font-semibold">Physical Copy / Accession # (optional)</span>
              <select
                value={issueForm.copyId}
                onChange={(e) => setIssueForm({ ...issueForm, copyId: e.target.value })}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-mono"
              >
                <option value="">Auto-assign next available copy</option>
                {selectedBookForIssue.copies
                  .filter((c) => c.status === "AVAILABLE")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.accessionNumber} ({c.barcode || "No barcode"})
                    </option>
                  ))}
              </select>
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="font-semibold">Borrower Role *</span>
              <select
                value={issueForm.borrowerRole}
                onChange={(e) => {
                  const nextRole = e.target.value as "STUDENT" | "TEACHER";
                  const nextList = nextRole === "STUDENT" ? borrowers.students : borrowers.staff;
                  setIssueForm({
                    ...issueForm,
                    borrowerRole: nextRole,
                    borrowerUserId: nextList[0]?.userId || "",
                  });
                }}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
              >
                <option value="STUDENT">Student (Max {policy.studentMaxBooks})</option>
                <option value="TEACHER">Teacher / Staff (Max {policy.staffMaxBooks})</option>
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="font-semibold">Due Days (optional)</span>
              <Input
                type="number"
                min={1}
                value={issueForm.dueDateDays}
                onChange={(e) => setIssueForm({ ...issueForm, dueDateDays: e.target.value })}
                placeholder={
                  issueForm.borrowerRole === "STUDENT"
                    ? `Default ${policy.studentLoanDays}d`
                    : `Default ${policy.staffLoanDays}d`
                }
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="font-semibold">Select Borrower *</span>
            <select
              required
              value={issueForm.borrowerUserId}
              onChange={(e) => setIssueForm({ ...issueForm, borrowerUserId: e.target.value })}
              className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
            >
              <option value="">Select borrower...</option>
              {(issueForm.borrowerRole === "STUDENT" ? borrowers.students : borrowers.staff).map(
                (b) => (
                  <option key={b.userId} value={b.userId}>
                    {b.name} ({b.identifier})
                  </option>
                )
              )}
            </select>
          </label>

          <label className="space-y-1 block">
            <span className="font-semibold">Remarks</span>
            <Input
              value={issueForm.remarks}
              onChange={(e) => setIssueForm({ ...issueForm, remarks: e.target.value })}
              placeholder="Optional checkout notes"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIssueModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="bg-[#123B5A] hover:bg-[#0D2B42]">
              {submitting ? "Issuing..." : "Confirm Checkout"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* RETURN / CONDITION MODAL */}
      <Modal
        isOpen={Boolean(returnModalIssue)}
        onClose={() => setReturnModalIssue(null)}
        title="Check In / Return Library Book"
      >
        {returnModalIssue && (
          <form onSubmit={handleReturnSubmit} className="space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="font-semibold text-slate-900">{returnModalIssue.bookTitle}</p>
              <p className="text-slate-600 mt-0.5">
                Borrower: <strong>{returnModalIssue.borrowerName}</strong> • Accession:{" "}
                <span className="font-mono">{returnModalIssue.accessionNumber || "—"}</span>
              </p>
              {returnModalIssue.isOverdue && (
                <p className="text-rose-600 font-semibold mt-1">
                  Overdue by {returnModalIssue.daysOverdue} day(s) — Estimated fine: ₹
                  {(returnModalIssue.estimatedFine ?? 0).toFixed(2)}
                </p>
              )}
            </div>

            <label className="space-y-1 block">
              <span className="font-semibold">Return Condition</span>
              <select
                value={returnForm.conditionOnReturn}
                onChange={(e) =>
                  setReturnForm({
                    ...returnForm,
                    conditionOnReturn: e.target.value as "GOOD" | "FAIR" | "DAMAGED" | "LOST",
                  })
                }
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
              >
                <option value="GOOD">Good (Restores copy to Available / Next Reservation)</option>
                <option value="FAIR">Fair (Minor wear, restores copy)</option>
                <option value="DAMAGED">Damaged (Marks copy DAMAGED &amp; assesses replacement fee)</option>
                <option value="LOST">Lost (Marks copy LOST &amp; assesses replacement fee)</option>
              </select>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={returnForm.fineWaived}
                onChange={(e) => setReturnForm({ ...returnForm, fineWaived: e.target.checked })}
              />
              <span>Waive overdue / replacement fine</span>
            </label>

            <label className="space-y-1 block">
              <span className="font-semibold">Remarks</span>
              <Input
                value={returnForm.remarks}
                onChange={(e) => setReturnForm({ ...returnForm, remarks: e.target.value })}
                placeholder="Optional return inspection notes"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReturnModalIssue(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="bg-[#123B5A] hover:bg-[#0D2B42]">
                {submitting ? "Processing..." : "Confirm Return"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* RESERVE BOOK MODAL */}
      <Modal
        isOpen={Boolean(reserveModalBook)}
        onClose={() => setReserveModalBook(null)}
        title={reserveModalBook ? `Reserve Book: ${reserveModalBook.title}` : "Reserve Book"}
      >
        {reserveModalBook && (
          <form onSubmit={handleReserveSubmit} className="space-y-3 text-xs">
            <label className="space-y-1 block">
              <span className="font-semibold">Member Type</span>
              <select
                value={reserveForm.requesterRole}
                onChange={(e) =>
                  setReserveForm({
                    requesterRole: e.target.value as "STUDENT" | "TEACHER",
                    requesterUserId: "",
                  })
                }
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
              >
                <option value="STUDENT">Student</option>
                <option value="TEACHER">Teacher / Staff</option>
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="font-semibold">Select Member *</span>
              <select
                required
                value={reserveForm.requesterUserId}
                onChange={(e) => setReserveForm({ ...reserveForm, requesterUserId: e.target.value })}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
              >
                <option value="">Select member...</option>
                {(reserveForm.requesterRole === "STUDENT" ? borrowers.students : borrowers.staff).map(
                  (b) => (
                    <option key={b.userId} value={b.userId}>
                      {b.name} ({b.identifier})
                    </option>
                  )
                )}
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReserveModalBook(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="bg-[#123B5A] hover:bg-[#0D2B42]">
                {submitting ? "Reserving..." : "Confirm Reservation"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
