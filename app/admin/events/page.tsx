"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import {
  CalendarDays,
  Plus,
  MapPin,
  Clock,
  Building,
  AlertTriangle,
  RefreshCw,
  Info,
} from "lucide-react";

type BookingStatusFilter = "ALL" | "PENDING" | "APPROVED" | "REJECTED";

interface VenueSummary {
  name: string;
  eventCount: number;
  bookingCount: number;
  pendingCount: number;
  resourceTypes: string[];
}

export default function EventsResourcesPage() {
  const [events, setEvents] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<"events" | "bookings" | "facilities">("events");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmittingEvent, setIsSubmittingEvent] = useState(false);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);

  // Create Event Form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("ACADEMIC");
  const [eventDate, setEventDate] = useState("");
  const [venue, setVenue] = useState("");
  const [organizer, setOrganizer] = useState("");
  const [description, setDescription] = useState("");
  const [hostTeacher, setHostTeacher] = useState("");
  const [faculty, setFaculty] = useState<any[]>([]);
  const [bookingStatusFilter, setBookingStatusFilter] = useState<BookingStatusFilter>("ALL");
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);
  const [selectedBooking, setSelectedBooking] = useState<any | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchData = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setLoading(true);
      setFetchError(null);
      const [eventsRes, staffRes] = await Promise.all([
        fetch("/api/admin/events", { credentials: "include", signal: controller.signal }),
        fetch("/api/admin/staff", { credentials: "include", signal: controller.signal }).catch(() => null),
      ]);

      const json = await eventsRes.json().catch(() => null);
      if (!eventsRes.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || `Failed to load events & bookings (HTTP ${eventsRes.status}).`);
      }

      setEvents(Array.isArray(json.data.events) ? json.data.events : []);
      setBookings(Array.isArray(json.data.bookings) ? json.data.bookings : []);

      if (staffRes && staffRes.ok) {
        const sJson = await staffRes.json().catch(() => null);
        if (sJson?.success && Array.isArray(sJson.data)) {
          setFaculty(
            sJson.data.filter((s: any) => s.role === "TEACHER" || s.role === "HOD"),
          );
        }
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.warn("Failed to load events:", err);
      setFetchError(err?.message || "Unable to load events and resource reservations.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchData();
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !eventDate || !venue.trim() || isSubmittingEvent) return;

    try {
      setIsSubmittingEvent(true);
      setActionFeedback(null);
      setModalError(null);
      const res = await fetch("/api/admin/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: title.trim(),
          category,
          eventDate,
          venue: venue.trim(),
          organizer: organizer.trim() || undefined,
          description: description.trim() || undefined,
          hostTeacherId: hostTeacher || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setIsModalOpen(false);
        setTitle("");
        setEventDate("");
        setVenue("");
        setOrganizer("");
        setDescription("");
        setHostTeacher("");
        setActionFeedback({ type: "success", message: "Campus event scheduled successfully." });
        await fetchData();
      } else {
        setModalError(data?.error || "Event scheduling failed.");
      }
    } catch (err: any) {
      setModalError(err?.message || "Network error while creating event.");
    } finally {
      setIsSubmittingEvent(false);
    }
  };

  const handleUpdateBookingStatus = async (bookingId: string, status: "APPROVED" | "REJECTED") => {
    try {
      setUpdatingBookingId(bookingId);
      setActionFeedback(null);
      const res = await fetch("/api/admin/events", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ bookingId, status }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setActionFeedback({ type: "success", message: `Reservation marked as ${status}.` });
        await fetchData();
      } else {
        setActionFeedback({ type: "error", message: data?.error || "Failed to update reservation status." });
      }
    } catch (err: any) {
      setActionFeedback({ type: "error", message: err?.message || "Network error while updating booking." });
    } finally {
      setUpdatingBookingId(null);
    }
  };

  const pendingBookingsCount = useMemo(
    () => bookings.filter((b) => b.status === "PENDING").length,
    [bookings],
  );

  const filteredBookings = useMemo(
    () =>
      bookings.filter(
        (b) => bookingStatusFilter === "ALL" || b.status === bookingStatusFilter,
      ),
    [bookings, bookingStatusFilter],
  );

  const uniqueVenues = useMemo<VenueSummary[]>(() => {
    const map = new Map<string, VenueSummary>();
    const normalize = (name: string) => name.trim();

    for (const ev of events) {
      const name = typeof ev.venue === "string" ? normalize(ev.venue) : "";
      if (!name) continue;
      const key = name.toLowerCase();
      const existing = map.get(key) || {
        name,
        eventCount: 0,
        bookingCount: 0,
        pendingCount: 0,
        resourceTypes: [],
      };
      existing.eventCount += 1;
      map.set(key, existing);
    }

    for (const bk of bookings) {
      const name = typeof bk.resourceName === "string" ? normalize(bk.resourceName) : "";
      if (!name) continue;
      const key = name.toLowerCase();
      const existing = map.get(key) || {
        name,
        eventCount: 0,
        bookingCount: 0,
        pendingCount: 0,
        resourceTypes: [],
      };
      existing.bookingCount += 1;
      if (bk.status === "PENDING") existing.pendingCount += 1;
      if (bk.resourceType && !existing.resourceTypes.includes(bk.resourceType)) {
        existing.resourceTypes.push(bk.resourceType);
      }
      map.set(key, existing);
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [events, bookings]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Events &amp; Resources
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Publish academic seminars, campus events, and review resource reservation requests.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={loading}
            className="rounded-[6px] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setModalError(null);
              setIsModalOpen(true);
            }}
            className="rounded-[6px]"
          >
            Create Event
          </Button>
        </div>
      </div>

      {fetchError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[6px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{fetchError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={fetchData} className="rounded-[6px] shrink-0">
            Retry
          </Button>
        </div>
      )}

      {actionFeedback && (
        <div
          role="status"
          className={`rounded-[6px] border px-4 py-2.5 text-xs font-medium ${
            actionFeedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {actionFeedback.message}
        </div>
      )}

      {/* Events KPI Summary Cards (counts derived strictly from live API data) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InteractiveSummaryCard
          label="Scheduled Events"
          value={loading ? "—" : events.length}
          description="Live campus calendar events"
          icon={<CalendarDays className="h-5 w-5" />}
          accent="navy"
          selected={activeTab === "events"}
          onClick={() => setActiveTab("events")}
          ariaLabel="View scheduled campus events"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Resource Bookings"
          value={loading ? "—" : bookings.length}
          description="All reservation requests"
          icon={<Building className="h-5 w-5" />}
          accent="indigo"
          selected={activeTab === "bookings" && bookingStatusFilter === "ALL"}
          onClick={() => {
            setBookingStatusFilter("ALL");
            setActiveTab("bookings");
          }}
          ariaLabel="View all resource and venue reservations"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Pending Decisions"
          value={loading ? "—" : pendingBookingsCount}
          description="Bookings awaiting review"
          icon={<Clock className="h-5 w-5" />}
          accent="amber"
          selected={activeTab === "bookings" && bookingStatusFilter === "PENDING"}
          onClick={() => {
            setBookingStatusFilter("PENDING");
            setActiveTab("bookings");
          }}
          ariaLabel="Filter resource bookings to pending decisions"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Venues & Facilities"
          value={loading ? "—" : uniqueVenues.length}
          description="Active venues from event/booking records"
          icon={<MapPin className="h-5 w-5" />}
          accent="teal"
          selected={activeTab === "facilities"}
          onClick={() => setActiveTab("facilities")}
          ariaLabel="View venues referenced in events and reservations"
          className="rounded-[6px]"
        />
      </div>

      {/* Section Tabs */}
      <div className="flex gap-2 overflow-x-auto border-b border-[#E2E8F0]">
        <button
          type="button"
          data-button-style="preserve"
          onClick={() => setActiveTab("events")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex shrink-0 items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === "events"
              ? "border-[#123B5A] text-[#123B5A]"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <CalendarDays className="w-4 h-4" />
          Scheduled Campus Events ({events.length})
        </button>
        <button
          type="button"
          data-button-style="preserve"
          onClick={() => setActiveTab("bookings")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex shrink-0 items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === "bookings"
              ? "border-[#123B5A] text-[#123B5A]"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <Building className="w-4 h-4" />
          Resource Bookings ({bookings.length})
        </button>
        <button
          type="button"
          data-button-style="preserve"
          onClick={() => setActiveTab("facilities")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex shrink-0 items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === "facilities"
              ? "border-[#123B5A] text-[#123B5A]"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <MapPin className="w-4 h-4" />
          Venues &amp; Facilities ({uniqueVenues.length})
        </button>
      </div>

      {activeTab === "events" && (
        <Card className="rounded-[6px] border-[#E2E8F0]">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold text-[#1E293B]">
              Scheduled Campus Events ({events.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#1E293B]">Event Title</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Category</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Date</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Venue</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Organizer</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Host Faculty</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-sm text-[#64748B]">
                      Loading events...
                    </TableCell>
                  </TableRow>
                ) : fetchError ? (
                  <TableEmpty colSpan={6} message="Unable to display events until connection is restored." />
                ) : events.length === 0 ? (
                  <TableEmpty colSpan={6} message="No campus events scheduled." />
                ) : (
                  events.map((e) => (
                    <TableRow
                      key={e.id}
                      tabIndex={0}
                      onClick={() => setSelectedEvent(e)}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter" || ev.key === " ") {
                          ev.preventDefault();
                          setSelectedEvent(e);
                        }
                      }}
                      className="cursor-pointer hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:bg-[#F1F5F9]"
                    >
                      <TableCell className="text-xs font-bold text-[#123B5A]">
                        <span>{e.title}</span>
                        {e.description && (
                          <span className="text-[11px] text-[#64748B] font-normal block max-w-md truncate">
                            {e.description}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="navy">{e.category}</Badge>
                      </TableCell>
                      <TableCell className="text-xs font-medium text-[#1E293B]">
                        {e.eventDate ? new Date(e.eventDate).toLocaleDateString() : "—"}
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">
                        <div className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#F5A000] shrink-0" />
                          <span>{e.venue || "—"}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">{e.organizer || "—"}</TableCell>
                      <TableCell className="text-xs text-[#64748B]">
                        {e.hostTeacher?.user?.fullName || e.hostTeacher?.fullName || "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {activeTab === "bookings" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#E2E8F0] bg-white p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#64748B] mr-1">Booking Status:</span>
              {(["ALL", "PENDING", "APPROVED", "REJECTED"] as const).map((st) => {
                const count =
                  st === "ALL"
                    ? bookings.length
                    : bookings.filter((b) => b.status === st).length;
                return (
                  <button
                    key={st}
                    type="button"
                    data-button-style="preserve"
                    onClick={() => setBookingStatusFilter(st)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-[6px] transition cursor-pointer ${
                      bookingStatusFilter === st
                        ? "bg-[#123B5A] text-white"
                        : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {st} ({count})
                  </button>
                );
              })}
            </div>
            {bookingStatusFilter !== "ALL" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setBookingStatusFilter("ALL")}
                className="rounded-[6px] text-xs"
              >
                Show All
              </Button>
            )}
          </div>

          <Card className="rounded-[6px] border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Resource &amp; Venue Reservations ({filteredBookings.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#1E293B]">Student</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Resource</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Date &amp; Slot</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Purpose</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-sm text-[#64748B]">
                        Loading resource requests...
                      </TableCell>
                    </TableRow>
                  ) : fetchError ? (
                    <TableEmpty colSpan={6} message="Unable to display bookings until connection is restored." />
                  ) : filteredBookings.length === 0 ? (
                    <TableEmpty colSpan={6} message="No resource bookings match the selected status filter." />
                  ) : (
                    filteredBookings.map((b) => (
                      <TableRow
                        key={b.id}
                        tabIndex={0}
                        onClick={() => setSelectedBooking(b)}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" || ev.key === " ") {
                            ev.preventDefault();
                            setSelectedBooking(b);
                          }
                        }}
                        className="cursor-pointer hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:bg-[#F1F5F9]"
                      >
                        <TableCell className="text-xs font-semibold text-[#1E293B]">
                          {b.student?.fullName || "Student"}
                          {b.student?.rollNumber && (
                            <span className="text-[11px] text-[#64748B] block">{b.student.rollNumber}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-[#123B5A]">
                          <span>{b.resourceName || "—"}</span>
                          {b.resourceType && (
                            <span className="text-[10px] text-[#64748B] block uppercase">{b.resourceType}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          <span>{b.bookingDate ? new Date(b.bookingDate).toLocaleDateString() : "—"}</span>
                          {b.timeSlot && (
                            <span className="text-[11px] text-[#D97706] block font-medium">{b.timeSlot}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">{b.purpose || "—"}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              b.status === "APPROVED"
                                ? "success"
                                : b.status === "REJECTED"
                                ? "destructive"
                                : "warning"
                            }
                          >
                            {b.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap" onClick={(ev) => ev.stopPropagation()}>
                          {b.status === "PENDING" ? (
                            <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                              <Button
                                variant="primary"
                                size="sm"
                                className="rounded-[6px] text-xs"
                                disabled={updatingBookingId === b.id}
                                onClick={() => handleUpdateBookingStatus(b.id, "APPROVED")}
                              >
                                Approve
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="rounded-[6px] text-xs text-[#DC2626]"
                                disabled={updatingBookingId === b.id}
                                onClick={() => handleUpdateBookingStatus(b.id, "REJECTED")}
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#94A3B8]">Reviewed</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "facilities" && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-[6px] border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
            <Info className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
            <div>
              <span className="font-semibold">Facility catalog management is not yet configured in the backend.</span>{" "}
              The table below summarizes distinct venues referenced by your actual scheduled events and resource reservations without fabricated capacities or availability statuses.
            </div>
          </div>

          <Card className="rounded-[6px] border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Venues &amp; Facilities Referenced in Live Records ({uniqueVenues.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#1E293B]">Venue / Resource Name</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Resource Types</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Scheduled Events</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Total Bookings</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B] text-right">Pending Requests</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-sm text-[#64748B]">
                        Loading venue records...
                      </TableCell>
                    </TableRow>
                  ) : fetchError ? (
                    <TableEmpty colSpan={5} message="Venue summary unavailable while events API is offline." />
                  ) : uniqueVenues.length === 0 ? (
                    <TableEmpty
                      colSpan={5}
                      message="No campus venues or facilities have been recorded in events or resource bookings yet."
                    />
                  ) : (
                    uniqueVenues.map((v) => (
                      <TableRow
                        key={v.name}
                        tabIndex={0}
                        onClick={() => {
                          setBookingStatusFilter("ALL");
                          setActiveTab(v.bookingCount > 0 ? "bookings" : "events");
                        }}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" || ev.key === " ") {
                            ev.preventDefault();
                            setBookingStatusFilter("ALL");
                            setActiveTab(v.bookingCount > 0 ? "bookings" : "events");
                          }
                        }}
                        className="cursor-pointer hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:bg-[#F1F5F9]"
                      >
                        <TableCell className="text-xs font-bold text-[#123B5A]">
                          <div className="flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#F5A000] shrink-0" />
                            <span>{v.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          {v.resourceTypes.length > 0 ? v.resourceTypes.join(", ") : "Event Venue"}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#1E293B] tabular-nums">
                          {v.eventCount}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#1E293B] tabular-nums">
                          {v.bookingCount}
                        </TableCell>
                        <TableCell className="text-right">
                          {v.pendingCount > 0 ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="rounded-[6px] text-xs"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setBookingStatusFilter("PENDING");
                                setActiveTab("bookings");
                              }}
                            >
                              {v.pendingCount} Pending
                            </Button>
                          ) : (
                            <span className="text-xs text-[#64748B]">0</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Create Event Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setModalError(null);
          setIsModalOpen(false);
        }}
        title="Create Campus Event"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {modalError && (
            <div role="alert" className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {modalError}
            </div>
          )}
          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Event Title *</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Annual Academic Symposium"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-[6px] bg-white"
              >
                <option value="ACADEMIC">Academic / Workshop</option>
                <option value="CULTURAL">Cultural Fest</option>
                <option value="SPORTS">Sports Tournament</option>
                <option value="SEMINAR">Guest Lecture / Seminar</option>
                <option value="EXAMINATION">Exam Notification</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Event Date *</label>
              <Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Venue *</label>
              <Input
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="e.g., Main Auditorium"
                required
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Organizer</label>
              <Input
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="e.g., Academic Office"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Host Faculty (Event Host)</label>
            <select
              value={hostTeacher}
              onChange={(e) => setHostTeacher(e.target.value)}
              className="w-full text-xs p-2 border border-[#CBD5E1] rounded-[6px] bg-white"
            >
              <option value="">Unassigned</option>
              {faculty.map((f: any) => (
                <option key={f.id} value={f.id}>
                  {f.fullName || f.name} ({f.employeeId || "No ID"})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full text-xs p-2 border border-[#CBD5E1] rounded-[6px] focus:outline-hidden"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setIsModalOpen(false)} className="rounded-[6px]">
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={isSubmittingEvent} className="rounded-[6px]">
              {isSubmittingEvent ? "Publishing..." : "Publish Event"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Event Detail Modal */}
      <Modal
        isOpen={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent?.title || "Event Details"}
      >
        {selectedEvent && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#64748B] block">Category</span>
                <span className="font-semibold text-[#123B5A]">{selectedEvent.category || "—"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Event Date</span>
                <span className="font-medium text-[#1E293B]">
                  {selectedEvent.eventDate ? new Date(selectedEvent.eventDate).toLocaleDateString() : "—"}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Venue</span>
                <span className="font-medium text-[#1E293B]">{selectedEvent.venue || "—"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Organizer</span>
                <span className="font-medium text-[#1E293B]">{selectedEvent.organizer || "—"}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[#64748B] block">Host Faculty</span>
                <span className="font-medium text-[#1E293B]">
                  {selectedEvent.hostTeacher?.user?.fullName || selectedEvent.hostTeacher?.fullName || "Unassigned"}
                </span>
              </div>
            </div>
            <div>
              <span className="font-semibold text-[#1E293B] block mb-1">Description</span>
              <p className="rounded-[6px] border border-[#E2E8F0] bg-white p-3 text-[#475569] whitespace-pre-wrap">
                {selectedEvent.description || "No description provided."}
              </p>
            </div>
          </div>
        )}
      </Modal>

      {/* Booking Detail Modal */}
      <Modal
        isOpen={Boolean(selectedBooking)}
        onClose={() => setSelectedBooking(null)}
        title="Resource Reservation Details"
      >
        {selectedBooking && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#64748B] block">Resource</span>
                <span className="font-semibold text-[#123B5A]">{selectedBooking.resourceName || "—"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Status</span>
                <span className="font-semibold text-[#1E293B]">{selectedBooking.status || "—"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Student</span>
                <span className="font-medium text-[#1E293B]">
                  {selectedBooking.student?.fullName || "Student"}{" "}
                  {selectedBooking.student?.rollNumber ? `(${selectedBooking.student.rollNumber})` : ""}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Date &amp; Slot</span>
                <span className="font-medium text-[#1E293B]">
                  {selectedBooking.bookingDate ? new Date(selectedBooking.bookingDate).toLocaleDateString() : "—"}
                  {selectedBooking.timeSlot ? ` • ${selectedBooking.timeSlot}` : ""}
                </span>
              </div>
            </div>
            <div>
              <span className="font-semibold text-[#1E293B] block mb-1">Purpose</span>
              <p className="rounded-[6px] border border-[#E2E8F0] bg-white p-3 text-[#475569] whitespace-pre-wrap">
                {selectedBooking.purpose || "No purpose specified."}
              </p>
            </div>
            {selectedBooking.status === "PENDING" && (
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-[6px] text-[#DC2626]"
                  disabled={updatingBookingId === selectedBooking.id}
                  onClick={async () => {
                    await handleUpdateBookingStatus(selectedBooking.id, "REJECTED");
                    setSelectedBooking(null);
                  }}
                >
                  Reject
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="rounded-[6px]"
                  disabled={updatingBookingId === selectedBooking.id}
                  onClick={async () => {
                    await handleUpdateBookingStatus(selectedBooking.id, "APPROVED");
                    setSelectedBooking(null);
                  }}
                >
                  Approve
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
