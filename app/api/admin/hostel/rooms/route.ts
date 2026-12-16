import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  createHostelRoom,
  updateHostelRoom,
  deleteHostelRoom,
  getHostelBeds,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_READ,
    });
    await requireReadReq(req, institutionId);

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 100,
      maxTake: 200,
    });

    const blockId = req.nextUrl.searchParams.get("blockId");
    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const beds = await getHostelBeds(institutionId, blockId || undefined, undefined, wardenUserId);

    // Group beds by room
    const roomsMap = new Map<string, any>();
    for (const bed of beds) {
      const roomKey = bed.roomId;
      if (!roomsMap.has(roomKey)) {
        roomsMap.set(roomKey, {
          id: bed.room.id,
          blockId: bed.room.blockId,
          roomNumber: bed.room.roomNumber,
          capacity: bed.room.capacity,
          floor: bed.room.floor,
          notes: bed.room.notes,
          block: bed.room.block,
          beds: [],
          occupiedBeds: 0,
          totalBeds: 0,
        });
      }
      const room = roomsMap.get(roomKey);
      room.beds.push({
        id: bed.id,
        bedNumber: bed.bedNumber,
        status: bed.status,
        student: bed.allocation?.student || null,
      });
      if (bed.status === "OCCUPIED") room.occupiedBeds++;
      room.totalBeds++;
    }

    const rooms = Array.from(roomsMap.values()).map((room: any) => ({
      ...room,
      currentOccupancy: room.occupiedBeds,
      roomType: room.block?.type || "STANDARD",
      status: room.totalBeds > 0 && room.occupiedBeds >= room.totalBeds ? "FULL" : "AVAILABLE",
    }));
    const total = rooms.length;
    const paginatedRooms = rooms.slice(skip, skip + take);

    return NextResponse.json({
      success: true,
      data: paginatedRooms,
      pagination: buildPaginationMeta(page, take, total),
    });
  } catch (error) {
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { blockId, roomNumber, capacity, floor, notes } = body;

    if (!blockId || !roomNumber?.trim() || !capacity || capacity <= 0) {
      return NextResponse.json(
        { success: false, error: "Block ID, room number, and positive capacity are required." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const room = await createHostelRoom(institutionId, {
      blockId,
      roomNumber: roomNumber.trim(),
      capacity: Number(capacity),
      floor: floor ? Number(floor) : undefined,
      notes: notes?.trim() || undefined,
      actorUserId: userId,
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel room created successfully.",
      data: room,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const { roomId, roomNumber, capacity, floor, notes } = body;

    if (!roomId) {
      return NextResponse.json(
        { success: false, error: "Room ID is required." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    const room = await updateHostelRoom(institutionId, roomId, {
      roomNumber: roomNumber?.trim(),
      capacity: capacity ? Number(capacity) : undefined,
      floor: floor !== undefined ? (floor ? Number(floor) : null) : undefined,
      notes: notes?.trim() || undefined,
      actorUserId: userId,
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel room updated successfully.",
      data: room,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const roomId = req.nextUrl.searchParams.get("roomId");

    if (!roomId) {
      return NextResponse.json(
        { success: false, error: "Room ID is required." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);
    await deleteHostelRoom(institutionId, roomId, userId, wardenUserId);

    return NextResponse.json({
      success: true,
      message: "Hostel room deleted successfully.",
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}