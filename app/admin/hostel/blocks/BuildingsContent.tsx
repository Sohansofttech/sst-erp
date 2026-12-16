"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import {
  Building2,
  Bed,
  Plus,
  Search,
  Edit,
  Trash2,
  Eye,
  Building,
  Loader2,
  CheckCircle,
  XCircle,
  AlertCircle,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { LatestRequestTracker, readApiCollection, readApiError, readApiRecord } from "@/lib/hostel/api-collections";
import { HostelUnavailableState } from "@/components/hostel/HostelUnavailableState";

interface BuildingsContentProps {
  embedded?: boolean;
  initialError?: string | null;
  auth: {
    userId: string;
    role: string;
    institutionId: string;
    fullName: string;
    email: string;
    institutionName: string;
  };
  blocks: Array<{
    id: string;
    name: string;
    type: string;
    description?: string;
    isActive?: boolean;
    createdAt: Date | string;
    _count?: {
      rooms: number;
    };
  }>;
  blockOccupancy: Array<{
    id: string;
    name: string;
    type: string;
    totalBeds: number;
    occupiedBeds: number;
    vacantBeds: number;
    occupancyRate: number;
  }>;
}

interface Room {
  id: string;
  roomNumber: string;
  floor: number;
  capacity: number;
  currentOccupancy: number;
  roomType: string;
  status: string;
  beds: Array<{
    id: string;
    bedNumber: string;
    status: string;
    student?: {
      id: string;
      fullName: string;
      studentId: string;
    } | null;
  }>;
}

export default function BuildingsContent({ embedded = false, initialError = null, auth, blocks: initialBlocks, blockOccupancy: initialOccupancy }: BuildingsContentProps) {
  const [blocks, setBlocks] = useState(initialBlocks);
  const [blockOccupancy] = useState(initialOccupancy);
  const [rooms, setRooms] = useState<Record<string, Room[]>>({});
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(initialError ?? null);
  const [schemaUnavailable, setSchemaUnavailable] = useState<boolean>(
    Boolean(initialError && /not installed|migration/i.test(initialError)),
  );
  const [roomsLoadError, setRoomsLoadError] = useState<string | null>(null);
  const roomsRequestTracker = useRef(new LatestRequestTracker());
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<typeof blocks[0] | null>(null);
  const [formData, setFormData] = useState({ name: "", type: "BOYS", description: "", isActive: true });
  const [isRoomDialogOpen, setIsRoomDialogOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [roomForm, setRoomForm] = useState({ roomNumber: "", capacity: "2", floor: "", notes: "" });
  const [viewingRoom, setViewingRoom] = useState<Room | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const canManageBlocks =
    ["ADMIN", "INSTITUTION_ADMIN"].includes(auth.role.trim().toUpperCase()) &&
    !schemaUnavailable &&
    !(blockError && blocks.length === 0);

  const loadBlocks = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/admin/hostel/blocks?take=100");
      if (!response.ok) {
        throw await readApiError(response, "Unable to load hostel buildings and rooms.");
      }
      const payload = await response.json();
      const loadedBlocks = readApiCollection<BuildingsContentProps["blocks"][number]>(
        payload,
        ["data", "blocks"],
        "Hostel blocks",
      );
      setBlocks(loadedBlocks);
      setSchemaUnavailable(false);
      setBlockError(null);
    } catch (error) {
      if ((error as { status?: number })?.status === 503) {
        setSchemaUnavailable(true);
        setBlocks([]);
      }
      setBlockError(error instanceof Error ? error.message : "Unable to load hostel buildings and rooms.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const debouncedSearch = useDebounce(searchQuery, 300);

  const loadRooms = useCallback(async (blockId: string, signal?: AbortSignal) => {
    const requestId = roomsRequestTracker.current.begin();
    setIsLoading(true);
    try {
      const response = await fetch(`/api/admin/hostel/rooms?blockId=${encodeURIComponent(blockId)}`, { signal });
      if (!response.ok) throw await readApiError(response, "Unable to load rooms for this building.");
      const payload = await response.json();
      const roomRecords = readApiCollection<Room>(payload, ["data", "rooms"], "Hostel rooms");
      if (!roomsRequestTracker.current.isCurrent(requestId)) return;
      setRooms(prev => ({ ...prev, [blockId]: roomRecords }));
      setSchemaUnavailable(false);
      setRoomsLoadError(null);
    } catch (error) {
      if (!roomsRequestTracker.current.isCurrent(requestId) || (error instanceof DOMException && error.name === "AbortError")) return;
      if ((error as { status?: number })?.status === 503) setSchemaUnavailable(true);
      setRoomsLoadError(error instanceof Error ? error.message : "Unable to load rooms for this building.");
      console.error("Failed to load rooms:", error);
    } finally {
      if (roomsRequestTracker.current.isCurrent(requestId)) setIsLoading(false);
    }
  }, []);

  // Load rooms for selected block
  useEffect(() => {
    if (!selectedBlockId) return;
    const tracker = roomsRequestTracker.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadRooms(selectedBlockId, controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      tracker.invalidate(tracker.begin());
    };
  }, [selectedBlockId, loadRooms]);

  const handleCreateBlock = async () => {
    if (!canManageBlocks) return;
    setEditingBlock(null);
    setFormData({ name: "", type: "BOYS", description: "", isActive: true });
    setIsDialogOpen(true);
  };

  const handleEditBlock = (block: typeof blocks[0]) => {
    if (!canManageBlocks) return;
    setEditingBlock(block);
    setFormData({ name: block.name, type: block.type, description: block.description || "", isActive: block.isActive ?? true });
    setIsDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const url = editingBlock
        ? `/api/admin/hostel/blocks/${editingBlock.id}`
        : "/api/admin/hostel/blocks";
      const method = editingBlock ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name.trim(),
          type: formData.type,
        }),
      });

      if (!response.ok) {
        throw await readApiError(response, "Unable to save hostel block.");
      }

      const payload = await response.json();
      const savedBlock = readApiRecord<typeof blocks[0]>(payload, ["data", "block"], "Hostel block");
      if (editingBlock) {
        setBlocks((prev) => prev.map((b) => (b.id === editingBlock.id ? { ...b, ...savedBlock } : b)));
      } else {
        setBlocks((prev) => [...prev, { ...savedBlock, _count: savedBlock._count ?? { rooms: 0 } }]);
      }
      setBlockError(null);
      setIsDialogOpen(false);
    } catch (error) {
      setBlockError(error instanceof Error ? error.message : "Failed to save hostel block.");
      console.error("Failed to save block:", error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (!confirm("Are you sure you want to delete this block? This action cannot be undone.")) return;
    try {
      const response = await fetch(`/api/admin/hostel/blocks/${blockId}`, { method: "DELETE" });
      if (!response.ok) {
        throw await readApiError(response, "Unable to delete hostel block.");
      }
      setBlocks((prev) => prev.filter((b) => b.id !== blockId));
      if (selectedBlockId === blockId) setSelectedBlockId(null);
      setBlockError(null);
    } catch (error) {
      setBlockError(error instanceof Error ? error.message : "Failed to delete hostel block.");
      console.error("Failed to delete block:", error);
    }
  };

  const openCreateRoom = () => {
    if (!canManageBlocks || !selectedBlockId) return;
    setEditingRoom(null);
    setRoomForm({ roomNumber: "", capacity: "2", floor: "", notes: "" });
    setIsRoomDialogOpen(true);
  };

  const openEditRoom = (room: Room) => {
    if (!canManageBlocks) return;
    setEditingRoom(room);
    setRoomForm({
      roomNumber: room.roomNumber,
      capacity: String(room.capacity),
      floor: room.floor != null ? String(room.floor) : "",
      notes: "",
    });
    setIsRoomDialogOpen(true);
  };

  const handleRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBlockId) return;
    setIsSaving(true);
    try {
      const response = await fetch("/api/admin/hostel/rooms", {
        method: editingRoom ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingRoom
            ? {
                roomId: editingRoom.id,
                roomNumber: roomForm.roomNumber.trim(),
                capacity: Number(roomForm.capacity),
                floor: roomForm.floor.trim() ? Number(roomForm.floor) : null,
                notes: roomForm.notes.trim() || undefined,
              }
            : {
                blockId: selectedBlockId,
                roomNumber: roomForm.roomNumber.trim(),
                capacity: Number(roomForm.capacity),
                floor: roomForm.floor.trim() ? Number(roomForm.floor) : undefined,
                notes: roomForm.notes.trim() || undefined,
              },
        ),
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to save hostel room.");
      }
      setIsRoomDialogOpen(false);
      setRoomsLoadError(null);
      await loadRooms(selectedBlockId);
    } catch (error) {
      setRoomsLoadError(error instanceof Error ? error.message : "Unable to save hostel room.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    if (!selectedBlockId || !confirm("Delete this room? Only rooms with no occupied beds can be removed.")) return;
    try {
      const response = await fetch(`/api/admin/hostel/rooms?roomId=${encodeURIComponent(roomId)}`, { method: "DELETE" });
      if (!response.ok) {
        throw await readApiError(response, "Unable to delete hostel room.");
      }
      setRoomsLoadError(null);
      await loadRooms(selectedBlockId);
    } catch (error) {
      setRoomsLoadError(error instanceof Error ? error.message : "Unable to delete hostel room.");
    }
  };

  const handleBedStatusChange = async (bedId: string, status: "VACANT" | "MAINTENANCE" | "RESERVED") => {
    try {
      const response = await fetch("/api/admin/hostel/beds", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bedId, status }),
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to update bed status.");
      }
      if (selectedBlockId) {
        await loadRooms(selectedBlockId);
      }
      setViewingRoom((prev) =>
        prev
          ? {
              ...prev,
              beds: prev.beds.map((bed) => (bed.id === bedId ? { ...bed, status } : bed)),
            }
          : null,
      );
      setRoomsLoadError(null);
    } catch (error) {
      setRoomsLoadError(error instanceof Error ? error.message : "Unable to update bed status.");
    }
  };

  const getStatusColor = (rate: number) => {
    if (rate >= 90) return "bg-red-100 text-red-800";
    if (rate >= 75) return "bg-amber-100 text-amber-800";
    return "bg-green-100 text-green-800";
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case "BOYS": return "bg-blue-100 text-blue-800";
      case "GIRLS": return "bg-pink-100 text-pink-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getRoomStatusColor = (status: string) => {
    switch (status) {
      case "AVAILABLE": return "bg-green-100 text-green-800";
      case "FULL": return "bg-red-100 text-red-800";
      case "MAINTENANCE": return "bg-amber-100 text-amber-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const filteredBlocks = blocks.filter(block => {
    const matchesSearch = block.name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      block.description?.toLowerCase().includes(debouncedSearch.toLowerCase());
    const matchesType = typeFilter === "all" || block.type === typeFilter;
    return matchesSearch && matchesType;
  });

  const selectedBlock = blocks.find(b => b.id === selectedBlockId);
  const selectedBlockRooms = selectedBlockId ? rooms[selectedBlockId] || [] : [];
  const selectedOccupancy = blockOccupancy.find(b => b.id === selectedBlockId);

  const isBuildingsUnavailable = schemaUnavailable || Boolean(blockError && blocks.length === 0);

  return (
    <div className="space-y-6">
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
          <div>
            <Link
              href="/admin/hostel"
              className="text-xs font-semibold text-[#64748B] hover:text-[#123B5A] transition-colors mb-1.5 inline-flex items-center gap-1"
            >
              <Building2 className="w-3.5 h-3.5" />
              Back to Hostel Management
            </Link>
            <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
              Buildings &amp; Rooms
            </h1>
            <p className="text-sm text-[#64748B] mt-1">
              Manage hostel blocks, rooms, and bed inventory across {auth.institutionName || "your institution"}.
            </p>
          </div>
          {canManageBlocks && (
            <Button size="sm" className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-1.5" onClick={handleCreateBlock} leftIcon={<Plus className="w-4 h-4" />}>
              Add Block
            </Button>
          )}
        </div>
      )}

      {!isBuildingsUnavailable && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
          <CardContent className="p-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                <Input
                  placeholder="Search blocks by name or description..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 pl-10 text-xs"
                />
              </div>
              <Select value={typeFilter} onValueChange={setTypeFilter} className="w-full sm:w-48">
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="BOYS">Boys</SelectItem>
                  <SelectItem value="GIRLS">Girls</SelectItem>
                  <SelectItem value="COED">Co-ed</SelectItem>
                </SelectContent>
              </Select>
              {embedded && canManageBlocks && (
                <Button size="sm" className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-1.5 shrink-0" onClick={handleCreateBlock} leftIcon={<Plus className="w-4 h-4" />}>
                  Add Block
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {blockError && !isBuildingsUnavailable && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{blockError}</span>
        </div>
      )}

      {isBuildingsUnavailable ? (
        <HostelUnavailableState
          variant={schemaUnavailable ? "database" : "error"}
          title={schemaUnavailable ? "Buildings & Rooms Unavailable" : "Unable to Load Buildings & Rooms"}
          description={blockError || "Hostel building, room, and bed tables are not installed on this database."}
          hint={
            schemaUnavailable
              ? "Building, room, and bed creation will become available after the hostel infrastructure tables are initialized."
              : undefined
          }
          onRetry={() => void loadBlocks()}
          isRetrying={isLoading}
        />
      ) : (
      /* Main Layout: Blocks List + Rooms Detail */
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Blocks List */}
        <Card className="border-[#E2E8F0] lg:col-span-1">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#123B5A]" />
              Hostel Blocks ({blocks.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {filteredBlocks.length === 0 ? (
              <div className="p-8 text-center text-[#64748B]">
                <Building2 className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
                <p className="text-sm">{debouncedSearch || typeFilter !== "all" ? "No blocks match your filters." : "No blocks created yet."}</p>
                {!debouncedSearch && typeFilter === "all" && canManageBlocks && (
                  <Button onClick={handleCreateBlock} className="mt-4" leftIcon={<Plus className="w-4 h-4" />}>
                    Create First Block
                  </Button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0] max-h-[600px] overflow-y-auto">
                {filteredBlocks.map((block) => {
                  const occupancy = blockOccupancy.find(b => b.id === block.id);
                  const isSelected = selectedBlockId === block.id;
                  return (
                    <div
                      key={block.id}
                      className={`group flex items-start justify-between gap-2 p-4 transition-all ${
                        isSelected ? "bg-[#123B5A]/5 border-l-2 border-[#123B5A]" : "hover:bg-[#F8FAFC]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedBlockId(block.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${getTypeColor(block.type)}`}>
                            {block.type}
                          </span>
                          <h4 className="font-semibold text-[#1E293B] truncate">{block.name}</h4>
                          {block.isActive !== false && <CheckCircle className="w-3.5 h-3.5 text-[#16A34A]" />}
                          {block.isActive === false && <XCircle className="w-3.5 h-3.5 text-[#94A3B8]" />}
                        </div>
                        {block.description && (
                          <p className="text-xs text-[#64748B] truncate">{block.description}</p>
                        )}
                        <div className="flex items-center gap-3 mt-2 text-xs">
                          <span className="text-[#94A3B8]">{block._count?.rooms || 0} rooms</span>
                          {occupancy && (
                            <>
                              <span className="text-[#16A34A] font-medium">{occupancy.occupiedBeds}/{occupancy.totalBeds} beds</span>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${getStatusColor(occupancy.occupancyRate)}`}>
                                {occupancy.occupancyRate}%
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                      {canManageBlocks && (
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={`Edit ${block.name}`}
                            onClick={() => handleEditBlock(block)}
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-red-600 hover:bg-red-50"
                            aria-label={`Delete ${block.name}`}
                            onClick={() => void handleDeleteBlock(block.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Rooms Detail / Empty State */}
        <Card className="border-[#E2E8F0] lg:col-span-2">
          {selectedBlock ? (
            <>
              <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                    <Building className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-[#1E293B]">{selectedBlock.name}</h3>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${getTypeColor(selectedBlock.type)}`}>
                        {selectedBlock.type}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B]">{selectedBlock._count?.rooms || 0} rooms • {selectedOccupancy?.occupiedBeds || 0}/{selectedOccupancy?.totalBeds || 0} beds occupied</p>
                  </div>
                </div>
                {canManageBlocks && (
                  <Button onClick={openCreateRoom} leftIcon={<Plus className="w-4 h-4" />}>
                    Add Room
                  </Button>
                )}
              </CardHeader>

              <CardContent className="p-0">
                {roomsLoadError && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><span>{roomsLoadError}</span><Button variant="outline" disabled={isLoading} onClick={() => selectedBlockId && void loadRooms(selectedBlockId)}>{isLoading ? "Retrying…" : "Retry"}</Button></div>}
                {isLoading && selectedBlockRooms.length === 0 ? (
                  <div role="status" className="p-12 text-center text-sm text-[#64748B]"><Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin" />Loading rooms…</div>
                ) : roomsLoadError && selectedBlockRooms.length === 0 ? (
                  <div className="p-12 text-center text-sm text-[#64748B]">Rooms could not be loaded.</div>
                ) : selectedBlockRooms.length === 0 ? (
                  <div className="p-12 text-center text-[#64748B]">
                    <Bed className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
                    <p className="text-sm mb-4">No rooms in this block yet.</p>
                    {canManageBlocks && (
                      <Button onClick={openCreateRoom} leftIcon={<Plus className="w-4 h-4" />}>
                        Create First Room
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-[#F8FAFC]">
                          <TableHead className="w-40">Room</TableHead>
                          <TableHead className="w-24">Floor</TableHead>
                          <TableHead className="w-32">Type</TableHead>
                          <TableHead className="w-32">Capacity</TableHead>
                          <TableHead className="w-40">Occupancy</TableHead>
                          <TableHead className="w-32">Status</TableHead>
                          <TableHead className="w-48">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selectedBlockRooms.map((room) => (
                          <TableRow key={room.id} className="hover:bg-[#F8FAFC]">
                            <TableCell className="font-medium text-[#1E293B]">{room.roomNumber}</TableCell>
                            <TableCell className="text-sm text-[#64748B]">{room.floor}</TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="text-xs">{room.roomType}</Badge>
                            </TableCell>
                            <TableCell className="text-sm text-[#64748B]">{room.capacity} beds</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-gradient-to-r from-[#123B5A] to-[#14B8A6]"
                                    style={{ width: `${room.capacity > 0 ? (room.currentOccupancy / room.capacity) * 100 : 0}%` }}
                                  />
                                </div>
                                <span className="text-xs font-medium text-[#1E293B] w-20 text-right">
                                  {room.currentOccupancy}/{room.capacity}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary" className={getRoomStatusColor(room.status)}>
                                {room.status}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  aria-label={`View beds for room ${room.roomNumber}`}
                                  onClick={() => setViewingRoom(room)}
                                >
                                  <Eye className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  aria-label={`Edit room ${room.roomNumber}`}
                                  onClick={() => openEditRoom(room)}
                                >
                                  <Edit className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-red-600 hover:bg-red-50"
                                  aria-label={`Delete room ${room.roomNumber}`}
                                  onClick={() => void handleDeleteRoom(room.id)}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </>
          ) : (
            <CardContent className="p-12 text-center">
              <Building2 className="w-16 h-16 mx-auto mb-4 text-[#CBD5E1]" />
              <h3 className="text-lg font-bold text-[#1E293B] mb-2">Select a Block</h3>
              <p className="text-sm text-[#64748B]">Choose a hostel block from the left to view and manage its rooms.</p>
            </CardContent>
          )}
        </Card>
      </div>
      )}

      {/* Create/Edit Block Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingBlock ? "Edit Block" : "Create New Block"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="name">Block Name *</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g., Block A, Main Building"
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="type">Block Type *</Label>
                <Select value={formData.type} onValueChange={(v) => setFormData(prev => ({ ...prev, type: v }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BOYS">Boys Hostel</SelectItem>
                    <SelectItem value="GIRLS">Girls Hostel</SelectItem>
                    <SelectItem value="COED">Co-ed Hostel</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="description">Description</Label>
                <Input
                  id="description"
                  value={formData.description}
                  onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Optional description"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isActive"
                  checked={formData.isActive}
                  onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                  className="rounded border-[#E2E8F0] text-[#123B5A] focus:ring-[#123B5A]"
                />
                <Label htmlFor="isActive" className="text-sm text-[#1E293B] cursor-pointer">
                  Active Block
                </Label>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving || !formData.name.trim()}>
                {isSaving ? "Saving…" : editingBlock ? "Update" : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create/Edit Room Dialog */}
      <Dialog open={isRoomDialogOpen} onOpenChange={setIsRoomDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingRoom ? `Edit Room ${editingRoom.roomNumber}` : "Add Room"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRoomSubmit} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="room-number">Room Number *</Label>
              <Input
                id="room-number"
                value={roomForm.roomNumber}
                onChange={(e) => setRoomForm((prev) => ({ ...prev, roomNumber: e.target.value }))}
                placeholder="e.g., 101"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="room-capacity">Bed Capacity *</Label>
                <Input
                  id="room-capacity"
                  type="number"
                  min={1}
                  max={20}
                  value={roomForm.capacity}
                  onChange={(e) => setRoomForm((prev) => ({ ...prev, capacity: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="room-floor">Floor</Label>
                <Input
                  id="room-floor"
                  type="number"
                  value={roomForm.floor}
                  onChange={(e) => setRoomForm((prev) => ({ ...prev, floor: e.target.value }))}
                  placeholder="Optional"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="room-notes">Notes</Label>
              <Input
                id="room-notes"
                value={roomForm.notes}
                onChange={(e) => setRoomForm((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Optional room notes"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsRoomDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={isSaving || !roomForm.roomNumber.trim() || Number(roomForm.capacity) <= 0}>
                {isSaving ? "Saving…" : editingRoom ? "Update Room" : "Create Room"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Room Beds Dialog */}
      <Dialog open={Boolean(viewingRoom)} onOpenChange={(open) => { if (!open) setViewingRoom(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Room {viewingRoom?.roomNumber} Beds</DialogTitle>
          </DialogHeader>
          {viewingRoom && (
            <div className="space-y-3 py-2">
              {viewingRoom.beds.length === 0 ? (
                <p className="text-sm text-[#64748B]">No beds configured for this room.</p>
              ) : (
                <div className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0]">
                  {viewingRoom.beds.map((bed) => (
                    <div key={bed.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                      <div>
                        <p className="font-semibold text-[#1E293B]">{bed.bedNumber}</p>
                        <p className="text-xs text-[#64748B]">
                          {bed.student ? `${bed.student.fullName} (${bed.student.studentId})` : "Unoccupied"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="text-xs">{bed.status}</Badge>
                        {bed.status !== "OCCUPIED" && (
                          <Select
                            value={bed.status}
                            onValueChange={(value) => void handleBedStatusChange(bed.id, value as "VACANT" | "MAINTENANCE" | "RESERVED")}
                          >
                            <SelectTrigger className="h-8 w-32 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="VACANT">Vacant</SelectItem>
                              <SelectItem value="RESERVED">Reserved</SelectItem>
                              <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewingRoom(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
