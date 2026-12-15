"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Building2, Loader2, Plus, RefreshCw, ShieldCheck, UserRound } from "lucide-react";
import { HostelUnavailableState } from "@/components/hostel/HostelUnavailableState";

type WardenMember = { id: string; fullName: string | null; email: string; role: string; status?: string; isActive?: boolean };
type WardenBlock = {
  id: string;
  name: string;
  type: string;
  wardenUserId: string | null;
  warden: WardenMember | null;
};

export function WardenAssignmentPanel() {
  const [blocks, setBlocks] = useState<WardenBlock[]>([]);
  const [eligibleStaff, setEligibleStaff] = useState<WardenMember[]>([]);
  const [selectionByBlock, setSelectionByBlock] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingBlockId, setSavingBlockId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [pendingWardens, setPendingWardens] = useState<Array<{ id: string; fullName: string | null; email: string; status: string }>>([]);
  const [assignmentHistory, setAssignmentHistory] = useState<Array<{ id: string; action: string; blockName: string | null; wardenName: string | null; wardenEmail: string | null; actorName: string | null; createdAt: string }>>([]);
  const [infrastructureReady, setInfrastructureReady] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({ fullName: "", email: "", phone: "" });

  const loadAssignments = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/hostel/wardens", { cache: "no-store" });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Unable to load Warden assignments.");
      }
      if (!Array.isArray(json.data?.blocks) || !Array.isArray(json.data?.eligibleStaff)) {
        throw new Error("The Warden management response did not include valid block and account lists.");
      }
      setError(null);
      setBlocks(json.data.blocks);
      setEligibleStaff(json.data.eligibleStaff);
      setPendingWardens(Array.isArray(json.data.pendingWardens) ? json.data.pendingWardens : []);
      setAssignmentHistory(Array.isArray(json.data.assignmentHistory) ? json.data.assignmentHistory : []);
      setInfrastructureReady(json.data.infrastructureReady !== false);
      setSelectionByBlock({});
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load Warden assignments.");
    } finally {
      setLoading(false);
    }
  }, []);

  const createWarden = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fullName = createForm.fullName.trim();
    const email = createForm.email.trim().toLowerCase();
    const phone = createForm.phone.trim();
    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setCreateError("Enter the Warden's full name and a valid email address.");
      return;
    }

    setCreating(true);
    setCreateError(null);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/hostel/wardens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, phone }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || !json.success || !json.data?.id) {
        throw new Error(json.error || "Warden account creation failed.");
      }
      setCreateOpen(false);
      setCreateForm({ fullName: "", email: "", phone: "" });
      setMessage(json.message || "Warden account created.");
      if (json.data.invitationError) setError(`Account created, but the setup invitation failed: ${json.data.invitationError}`);
      await loadAssignments();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Warden account creation failed.");
    } finally {
      setCreating(false);
    }
  };

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const assignWarden = async (block: WardenBlock) => {
    const selectedUserId = selectionByBlock[block.id];
    const selected = eligibleStaff.find((member) => member.id === selectedUserId);
    if (!selected) return;
    if (block.wardenUserId === selected.id) {
      setError("This Warden is already assigned to this hostel block.");
      return;
    }
    const previousName = block.warden?.fullName || "the current Warden";
    const confirmed = window.confirm(
      block.wardenUserId
        ? `Reassign ${block.name} from ${previousName} to ${selected.fullName || selected.email}?`
        : `Assign ${selected.fullName || selected.email} to ${block.name} as its Warden?`,
    );
    if (!confirmed) return;

    setSavingBlockId(block.id);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/hostel/wardens", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blockId: block.id, wardenUserId: selected.id }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Unable to assign this Warden.");
      }
      setMessage(`${selected.fullName || selected.email} is assigned to ${block.name}.`);
      await loadAssignments();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to assign this Warden.");
    } finally {
      setSavingBlockId(null);
    }
  };

  const removeWarden = async (block: WardenBlock) => {
    if (!block.wardenUserId) return;
    const confirmed = window.confirm(
      `Remove ${block.warden?.fullName || "the current Warden"} from ${block.name}?`,
    );
    if (!confirmed) return;

    setSavingBlockId(block.id);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/admin/hostel/wardens?blockId=${encodeURIComponent(block.id)}`,
        { method: "DELETE" },
      );
      const json = await response.json().catch(() => ({}));
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Unable to remove this Warden assignment.");
      }
      setMessage(`Warden assignment removed from ${block.name}.`);
      await loadAssignments();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Unable to remove this Warden assignment.");
    } finally {
      setSavingBlockId(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="border-[#E2E8F0]">
        <CardHeader className="flex flex-row items-center justify-between border-b border-[#E2E8F0] p-4">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-sm font-bold text-[#1E293B]">
              <ShieldCheck className="h-4 w-4 text-[#123B5A]" /> Department Team &amp; Warden Management
            </CardTitle>
            <p className="mt-1 text-xs text-[#64748B]">
              Create Warden accounts and manage the department team&apos;s hostel block assignments. Assignment and role changes are audited.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" onClick={() => { setError(null); setCreateError(null); setCreateOpen(true); }}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Create Warden
            </Button>
            <Button size="sm" variant="outline" onClick={() => { setLoading(true); setError(null); void loadAssignments(); }} disabled={loading}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-4">
          {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{message}</p>}
          {error && blocks.length > 0 && infrastructureReady && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>
          )}

          {loading ? (
            <p className="py-8 text-center text-xs text-[#64748B]">Loading Warden assignments...</p>
          ) : !infrastructureReady ? (
            <HostelUnavailableState
              compact
              variant="database"
              title="Block Assignment Unavailable"
              description="Hostel building tables are not yet enabled in this database. Block assignment becomes available after the Hostel infrastructure tables are initialized."
              hint="You can create Warden accounts now; accounts can be assigned to blocks once buildings are initialized."
            />
          ) : error && blocks.length === 0 ? (
            <HostelUnavailableState
              compact
              variant="error"
              title="Unable to Load Warden Assignments"
              description={error}
              onRetry={() => {
                setLoading(true);
                setError(null);
                void loadAssignments();
              }}
              isRetrying={loading}
            />
          ) : blocks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#CBD5E1] p-8 text-center">
              <Building2 className="mx-auto mb-2 h-8 w-8 text-[#94A3B8]" />
              <p className="text-sm font-semibold text-[#1E293B]">No hostel blocks yet</p>
              <p className="mt-1 text-xs text-[#64748B]">Create a block in Buildings &amp; Rooms before assigning a Warden.</p>
              <Button asChild variant="outline" size="sm" className="mt-4">
                <Link href="/admin/hostel?tab=buildings">Go to Buildings &amp; Rooms</Link>
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                    <th className="px-3 py-2 font-semibold">Hostel block</th>
                    <th className="px-3 py-2 font-semibold">Current Warden</th>
                    <th className="px-3 py-2 font-semibold">Assign or reassign</th>
                    <th className="px-3 py-2 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {blocks.map((block) => (
                    <tr key={block.id} className="border-b border-[#F1F5F9]">
                      <td className="px-3 py-3">
                        <span className="font-semibold text-[#1E293B]">{block.name}</span>
                        <span className="ml-2"><Badge variant="secondary">{block.type}</Badge></span>
                      </td>
                      <td className="px-3 py-3">
                        {block.warden ? (
                          <span><span className="block font-semibold text-[#1E293B]">{block.warden.fullName || "Warden"}</span><span className="block text-[#64748B]">{block.warden.email}</span><span className="mt-1 inline-flex items-center gap-1.5"><Badge variant="secondary">Assigned</Badge><span className="text-[11px] text-[#64748B]">{block.warden.isActive && block.warden.status === "ACTIVE" ? "Active account" : "Account inactive"}</span></span></span>
                        ) : <span className="text-[#94A3B8]">Unassigned</span>}
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Select Warden for ${block.name}`}
                          value={selectionByBlock[block.id] || ""}
                          onChange={(event) => setSelectionByBlock((current) => ({ ...current, [block.id]: event.target.value }))}
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs"
                        >
                          <option value="">Select eligible staff or Warden</option>
                          {eligibleStaff.map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.fullName || member.email} ({member.role === "STAFF" ? "Staff; will receive Warden access" : "Hostel Warden"})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="space-x-1.5 px-3 py-3 text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          disabled={!selectionByBlock[block.id] || savingBlockId === block.id}
                          onClick={() => void assignWarden(block)}
                        >
                          {savingBlockId === block.id ? "Saving..." : block.wardenUserId ? "Reassign" : "Assign"}
                        </Button>
                        {block.wardenUserId && (
                          <Button size="sm" variant="outline" disabled={savingBlockId === block.id} onClick={() => void removeWarden(block)}>
                            Remove
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && eligibleStaff.length === 0 && (
            <div className="flex items-start gap-2 rounded-lg bg-[#F8FAFC] p-3 text-xs text-[#475569]">
              <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-[#64748B]" />
              <span>No eligible active Staff or Warden accounts were found. Create a Warden account here, or activate an existing staff account before assigning it.</span>
            </div>
          )}

          {!loading && pendingWardens.length > 0 && (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="text-xs font-semibold text-[#1E293B]">Wardens Awaiting Password Setup ({pendingWardens.length})</p>
              <div className="mt-2 space-y-1.5">
                {pendingWardens.map((warden) => (
                  <div key={warden.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      <span className="font-medium text-[#1E293B]">{warden.fullName || "Hostel Warden"}</span>
                      <span className="ml-2 text-[#64748B]">{warden.email}</span>
                    </span>
                    <Badge variant="warning">Pending Password Setup</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!loading && (
            <div className="rounded-lg border border-[#E2E8F0] p-3">
              <p className="text-xs font-semibold text-[#1E293B]">Assignment &amp; Provisioning History</p>
              {assignmentHistory.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#64748B]">No Warden assignment history recorded yet.</p>
              ) : (
                <div className="mt-2 divide-y divide-[#F1F5F9]">
                  {assignmentHistory.slice(0, 10).map((entry) => {
                    const actionLabel =
                      entry.action === "HOSTEL_WARDEN_ASSIGNED"
                        ? "Assigned"
                        : entry.action === "HOSTEL_WARDEN_REASSIGNED"
                          ? "Reassigned"
                          : entry.action === "HOSTEL_WARDEN_REMOVED"
                            ? "Removed"
                            : "Warden Created";
                    return (
                      <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-medium text-[#1E293B]">{actionLabel}</span>
                          {entry.blockName && <span className="ml-1.5 text-[#475569]">• {entry.blockName}</span>}
                          {(entry.wardenName || entry.wardenEmail) && (
                            <span className="ml-1.5 text-[#64748B]">
                              ({entry.wardenName || entry.wardenEmail})
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[#94A3B8]">
                          {entry.actorName ? `by ${entry.actorName} • ` : ""}
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog open={createOpen} onOpenChange={(open) => { if (!creating) { setCreateError(null); setCreateOpen(open); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Warden Account</DialogTitle>
            <DialogDescription>Creates an institution-linked HOSTEL_WARDEN account and sends the existing secure password setup invitation. The account can be assigned to a block after activation.</DialogDescription>
            {createError && (
              <p role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {createError}
              </p>
            )}
          </DialogHeader>
          <form onSubmit={(event) => void createWarden(event)} className="space-y-4">
            <div>
              <label htmlFor="warden-full-name" className="mb-1 block text-sm font-medium text-slate-700">Full name</label>
              <input id="warden-full-name" autoComplete="name" required maxLength={120} value={createForm.fullName} onChange={(event) => setCreateForm((current) => ({ ...current, fullName: event.target.value }))} className="h-10 w-full rounded-md border border-slate-300 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-600" />
            </div>
            <div>
              <label htmlFor="warden-email" className="mb-1 block text-sm font-medium text-slate-700">Email address <span className="font-normal text-slate-500">(login username)</span></label>
              <input id="warden-email" type="email" autoComplete="email" required value={createForm.email} onChange={(event) => setCreateForm((current) => ({ ...current, email: event.target.value }))} className="h-10 w-full rounded-md border border-slate-300 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-600" />
            </div>
            <div>
              <label htmlFor="warden-mobile" className="mb-1 block text-sm font-medium text-slate-700">Mobile number</label>
              <input id="warden-mobile" type="tel" autoComplete="tel" maxLength={40} value={createForm.phone} onChange={(event) => setCreateForm((current) => ({ ...current, phone: event.target.value }))} className="h-10 w-full rounded-md border border-slate-300 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-600" />
            </div>
            <p className="text-xs text-slate-500">Existing institution staff accounts should be selected from the assignment list; duplicate accounts are rejected.</p>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={creating} onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={creating}>
                {creating ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating...</> : "Create Warden"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
