"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Building2, RefreshCw, ShieldCheck, UserRound } from "lucide-react";

type WardenMember = { id: string; fullName: string | null; email: string; role: string };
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
  const [message, setMessage] = useState<string | null>(null);

  const loadAssignments = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/hostel/wardens", { cache: "no-store" });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Unable to load Warden assignments.");
      }
      setError(null);
      setBlocks(Array.isArray(json.data?.blocks) ? json.data.blocks : []);
      setEligibleStaff(Array.isArray(json.data?.eligibleStaff) ? json.data.eligibleStaff : []);
      setSelectionByBlock({});
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load Warden assignments.");
    } finally {
      setLoading(false);
    }
  }, []);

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
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-bold text-[#1E293B]">
              <ShieldCheck className="h-4 w-4 text-[#123B5A]" /> Warden Team &amp; Assignments
            </CardTitle>
            <p className="mt-1 text-xs text-[#64748B]">
              Assign an active institution staff account to a hostel block. Warden role changes and assignment history are recorded together.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => { setLoading(true); setError(null); void loadAssignments(); }} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </CardHeader>
        <CardContent className="space-y-4 p-4">
          {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{message}</p>}
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>}

          {loading ? (
            <p className="py-8 text-center text-xs text-[#64748B]">Loading Warden assignments...</p>
          ) : blocks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#CBD5E1] p-8 text-center">
              <Building2 className="mx-auto mb-2 h-8 w-8 text-[#94A3B8]" />
              <p className="text-sm font-semibold text-[#1E293B]">No hostel blocks yet</p>
              <p className="mt-1 text-xs text-[#64748B]">Create a block in Buildings &amp; Rooms before assigning a Warden.</p>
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
                          <span><span className="block font-semibold text-[#1E293B]">{block.warden.fullName || "Warden"}</span><span className="text-[#64748B]">{block.warden.email}</span></span>
                        ) : <span className="text-[#94A3B8]">Unassigned</span>}
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Select Warden for ${block.name}`}
                          value={selectionByBlock[block.id] || ""}
                          onChange={(event) => setSelectionByBlock((current) => ({ ...current, [block.id]: event.target.value }))}
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs"
                        >
                          <option value="">Select eligible staff</option>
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
              No eligible active Staff or Warden accounts were found. Add or activate a staff account with the department team workflow first.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
