"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
  RotateCw,
  Search,
  Sparkles,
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

interface CatalogBook {
  id: string;
  title: string;
  isbn: string;
  author: string;
  category: string;
  publisher?: string;
  edition?: string;
  callNumber?: string | null;
  totalCopies: number;
  availableCopies: number;
  isAvailable: boolean;
  shelfLocation?: string;
  description?: string;
}

interface MemberIssue {
  id: string;
  bookId: string;
  copyId?: string | null;
  accessionNumber?: string | null;
  bookTitle: string;
  isbn: string;
  issueDate: string;
  dueDate: string;
  returnDate?: string;
  renewalCount: number;
  maxRenewals: number;
  status: string;
  isOverdue: boolean;
  daysOverdue: number;
  fineAmount: number;
  estimatedFine: number;
  finePaid?: boolean;
  remarks?: string;
}

interface MemberReservation {
  id: string;
  bookId: string;
  accessionNumber?: string | null;
  bookTitle: string;
  isbn: string;
  author: string;
  status: string;
  queuePosition: number;
  reservedAt: string;
  expiresAt?: string | null;
}

interface LibraryPolicySummary {
  studentMaxBooks: number;
  studentLoanDays: number;
  staffMaxBooks: number;
  staffLoanDays: number;
  maxRenewals: number;
  renewalDays: number;
  dailyOverdueFine: number;
  graceDays: number;
  allowSelfReservation: boolean;
}

type MemberTab = "catalog" | "borrowed" | "reservations";

export function MemberLibraryPortal({
  portalLabel = "Campus Library",
}: {
  portalLabel?: string;
}) {
  const [tab, setTab] = useState<MemberTab>("catalog");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [availableOnly, setAvailableOnly] = useState(false);

  const [catalog, setCatalog] = useState<CatalogBook[]>([]);
  const [activeIssues, setActiveIssues] = useState<MemberIssue[]>([]);
  const [history, setHistory] = useState<MemberIssue[]>([]);
  const [reservations, setReservations] = useState<MemberReservation[]>([]);
  const [policy, setPolicy] = useState<LibraryPolicySummary | null>(null);
  const [borrowerLimit, setBorrowerLimit] = useState<number>(3);

  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLibrary = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({ view: "summary" });
      if (search.trim()) params.set("search", search.trim());
      if (categoryFilter !== "ALL") params.set("category", categoryFilter);
      if (availableOnly) params.set("available", "true");

      const res = await fetch(`/api/student/library?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load library portal.");
      }

      const d = json.data || {};
      setCatalog(Array.isArray(d.catalog) ? d.catalog : []);
      setActiveIssues(Array.isArray(d.activeIssues) ? d.activeIssues : []);
      setHistory(Array.isArray(d.history) ? d.history : []);
      setReservations(Array.isArray(d.reservations) ? d.reservations : []);
      setPolicy(d.policy || null);
      setBorrowerLimit(Number(d.borrowerLimit || d.policy?.studentMaxBooks || 3));
    } catch (err: any) {
      setError(err?.message || "Failed to load library portal.");
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, availableOnly]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const b of catalog) {
      if (b.category) set.add(b.category);
    }
    return ["ALL", ...Array.from(set).sort()];
  }, [catalog]);

  const activeBorrowedBookIds = useMemo(
    () => new Set(activeIssues.map((i) => i.bookId)),
    [activeIssues]
  );

  const activeReservedBookIds = useMemo(
    () =>
      new Set(
        reservations
          .filter((r) => r.status === "PENDING" || r.status === "READY")
          .map((r) => r.bookId)
      ),
    [reservations]
  );

  const overdueCount = activeIssues.filter((i) => i.isOverdue).length;
  const totalEstimatedFine = activeIssues.reduce(
    (sum, i) => sum + Number(i.estimatedFine || 0),
    0
  );

  const handleReserve = async (bookId: string) => {
    try {
      setActionId(bookId);
      const res = await fetch("/api/student/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "RESERVE", bookId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Unable to reserve book.");
      }
      toast.success(json.message || "Book reserved.");
      await loadLibrary();
    } catch (err: any) {
      toast.error(err?.message || "Unable to reserve book.");
    } finally {
      setActionId(null);
    }
  };

  const handleCancelReservation = async (reservationId: string) => {
    try {
      setActionId(reservationId);
      const res = await fetch("/api/student/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "CANCEL_RESERVATION", reservationId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Unable to cancel reservation.");
      }
      toast.success(json.message || "Reservation cancelled.");
      await loadLibrary();
    } catch (err: any) {
      toast.error(err?.message || "Unable to cancel reservation.");
    } finally {
      setActionId(null);
    }
  };

  const handleRenew = async (issueId: string) => {
    try {
      setActionId(issueId);
      const res = await fetch("/api/student/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "RENEW", issueId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Unable to renew book.");
      }
      toast.success(json.message || "Loan renewed.");
      await loadLibrary();
    } catch (err: any) {
      toast.error(err?.message || "Unable to renew book.");
    } finally {
      setActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#123B5A] flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-[#F5A000]" />
            {portalLabel}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Search the institution catalogue, reserve titles, renew active loans, and track due dates.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadLibrary()} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Member Quota & Policy Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500 uppercase">Active Loans</p>
            <p className="text-2xl font-bold text-[#123B5A] mt-1">
              {activeIssues.length} <span className="text-sm font-normal text-slate-500">/ {borrowerLimit}</span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Borrowing quota</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500 uppercase">Overdue Books</p>
            <p className={`text-2xl font-bold mt-1 ${overdueCount > 0 ? "text-rose-600" : "text-emerald-600"}`}>
              {overdueCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Est. fine: ₹{totalEstimatedFine.toFixed(2)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500 uppercase">My Reservations</p>
            <p className="text-2xl font-bold text-[#123B5A] mt-1">
              {reservations.filter((r) => r.status === "PENDING" || r.status === "READY").length}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {reservations.filter((r) => r.status === "READY").length} ready for pickup
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500 uppercase">Fine &amp; Renewal Policy</p>
            <p className="text-lg font-bold text-[#123B5A] mt-1">
              ₹{Number(policy?.dailyOverdueFine ?? 5).toFixed(0)}/day
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Max {policy?.maxRenewals ?? 2} renewals ({policy?.renewalDays ?? 7}d each)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1.5 border border-slate-200">
        {[
          { id: "catalog" as const, label: `Book Catalogue (${catalog.length})`, icon: BookOpen },
          { id: "borrowed" as const, label: `My Borrowed Books (${activeIssues.length})`, icon: CalendarClock },
          {
            id: "reservations" as const,
            label: `My Reservations (${reservations.filter((r) => r.status === "PENDING" || r.status === "READY").length})`,
            icon: BookMarked,
          },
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

      {tab === "catalog" && (
        <Card className="border-slate-200">
          <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <CardTitle className="text-base">Search Institution Catalogue</CardTitle>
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
              <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer px-2">
                <input
                  type="checkbox"
                  checked={availableOnly}
                  onChange={(e) => setAvailableOnly(e.target.checked)}
                />
                Available only
              </label>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Book Details</TableHead>
                    <TableHead>ISBN / Call No.</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Shelf</TableHead>
                    <TableHead>Availability</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {catalog.length === 0 ? (
                    <TableEmpty
                      colSpan={6}
                      message={loading ? "Loading catalogue..." : "No matching books found."}
                    />
                  ) : (
                    catalog.map((book) => {
                      const alreadyIssued = activeBorrowedBookIds.has(book.id);
                      const alreadyReserved = activeReservedBookIds.has(book.id);
                      const canReserve =
                        (policy?.allowSelfReservation ?? true) &&
                        !alreadyIssued &&
                        !alreadyReserved;

                      return (
                        <TableRow key={book.id}>
                          <TableCell className="text-xs">
                            <p className="font-semibold text-slate-900">{book.title}</p>
                            <p className="text-[11px] text-slate-500">
                              {book.author}
                              {book.edition ? ` • ${book.edition}` : ""}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs font-mono text-slate-600">
                            <div>{book.isbn}</div>
                            {book.callNumber && (
                              <div className="text-[11px] text-slate-400">{book.callNumber}</div>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">{book.category}</TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {book.shelfLocation || "Main Stack"}
                          </TableCell>
                          <TableCell>
                            <Badge variant={book.availableCopies > 0 ? "success" : "warning"}>
                              {book.availableCopies} / {book.totalCopies} available
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {alreadyIssued ? (
                              <Badge variant="info">Issued to You</Badge>
                            ) : alreadyReserved ? (
                              <Badge variant="secondary">Reserved</Badge>
                            ) : canReserve ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={actionId === book.id}
                                onClick={() => void handleReserve(book.id)}
                              >
                                <BookMarked className="w-3.5 h-3.5 mr-1" />
                                {actionId === book.id
                                  ? "Reserving..."
                                  : book.availableCopies > 0
                                    ? "Hold / Reserve"
                                    : "Join Waitlist"}
                              </Button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Self-reserve off</span>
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

      {tab === "borrowed" && (
        <div className="space-y-6">
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">Active Loans ({activeIssues.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Book</TableHead>
                      <TableHead>Accession #</TableHead>
                      <TableHead>Issued</TableHead>
                      <TableHead>Due Date</TableHead>
                      <TableHead>Renewals</TableHead>
                      <TableHead>Status / Est. Fine</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeIssues.length === 0 ? (
                      <TableEmpty colSpan={7} message="You have no active borrowed books." />
                    ) : (
                      activeIssues.map((issue) => (
                        <TableRow key={issue.id}>
                          <TableCell className="text-xs">
                            <p className="font-semibold text-slate-900">{issue.bookTitle}</p>
                            <p className="text-[11px] font-mono text-slate-500">{issue.isbn}</p>
                          </TableCell>
                          <TableCell className="text-xs font-mono text-slate-600">
                            {issue.accessionNumber || "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            {new Date(issue.issueDate).toLocaleDateString("en-IN")}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {new Date(issue.dueDate).toLocaleDateString("en-IN")}
                          </TableCell>
                          <TableCell className="text-xs">
                            {issue.renewalCount} / {issue.maxRenewals}
                          </TableCell>
                          <TableCell className="text-xs">
                            {issue.isOverdue ? (
                              <Badge variant="destructive">
                                Overdue {issue.daysOverdue}d • ₹{issue.estimatedFine.toFixed(2)}
                              </Badge>
                            ) : (
                              <Badge variant="info">Issued</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={
                                actionId === issue.id ||
                                issue.renewalCount >= issue.maxRenewals
                              }
                              onClick={() => void handleRenew(issue.id)}
                            >
                              <RotateCw className="w-3.5 h-3.5 mr-1" />
                              {actionId === issue.id ? "Renewing..." : "Renew"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">Borrowing History ({history.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Book</TableHead>
                      <TableHead>Accession #</TableHead>
                      <TableHead>Issued</TableHead>
                      <TableHead>Returned</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Fine</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.length === 0 ? (
                      <TableEmpty colSpan={6} message="No past library returns yet." />
                    ) : (
                      history.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="text-xs font-medium">{item.bookTitle}</TableCell>
                          <TableCell className="text-xs font-mono text-slate-600">
                            {item.accessionNumber || "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            {new Date(item.issueDate).toLocaleDateString("en-IN")}
                          </TableCell>
                          <TableCell className="text-xs">
                            {item.returnDate
                              ? new Date(item.returnDate).toLocaleDateString("en-IN")
                              : "—"}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                item.status === "RETURNED"
                                  ? "success"
                                  : item.status === "LOST" || item.status === "DAMAGED"
                                    ? "destructive"
                                    : "secondary"
                              }
                            >
                              {item.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold">
                            ₹{Number(item.fineAmount || 0).toFixed(2)}
                            {item.fineAmount > 0 && (
                              <span className="ml-1 text-[10px] text-slate-500">
                                ({item.finePaid ? "Paid" : "Pending"})
                              </span>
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
        </div>
      )}

      {tab === "reservations" && (
        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="text-base">My Reservations ({reservations.length})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Book</TableHead>
                    <TableHead>Reserved On</TableHead>
                    <TableHead>Queue / Pickup Copy</TableHead>
                    <TableHead>Expires</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reservations.length === 0 ? (
                    <TableEmpty colSpan={6} message="You have no book reservations." />
                  ) : (
                    reservations.map((res) => (
                      <TableRow key={res.id}>
                        <TableCell className="text-xs">
                          <p className="font-semibold text-slate-900">{res.bookTitle}</p>
                          <p className="text-[11px] text-slate-500">
                            {res.author} • {res.isbn}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">
                          {new Date(res.reservedAt).toLocaleDateString("en-IN")}
                        </TableCell>
                        <TableCell className="text-xs font-mono">
                          {res.accessionNumber ? (
                            <span className="text-emerald-700 font-semibold">
                              <Sparkles className="w-3 h-3 inline mr-1" />
                              {res.accessionNumber}
                            </span>
                          ) : (
                            `Queue #${res.queuePosition}`
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {res.expiresAt ? (
                            <span className="inline-flex items-center gap-1 text-amber-700">
                              <Clock className="w-3 h-3" />
                              {new Date(res.expiresAt).toLocaleString("en-IN")}
                            </span>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              res.status === "READY"
                                ? "success"
                                : res.status === "PENDING"
                                  ? "warning"
                                  : res.status === "FULFILLED"
                                    ? "info"
                                    : "secondary"
                            }
                          >
                            {res.status === "READY" ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> READY FOR PICKUP
                              </span>
                            ) : (
                              res.status
                            )}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {(res.status === "PENDING" || res.status === "READY") && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={actionId === res.id}
                              onClick={() => void handleCancelReservation(res.id)}
                            >
                              <XCircle className="w-3.5 h-3.5 mr-1" />
                              Cancel
                            </Button>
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
    </div>
  );
}
