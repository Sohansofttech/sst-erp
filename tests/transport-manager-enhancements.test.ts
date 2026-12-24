import assert from "node:assert/strict";
import { test } from "node:test";
import Module from "node:module";

const INST = "88888888-8888-4888-8888-888888888888";
const INST2 = "99999999-9999-4999-9999-999999999999";

const MOCKED_MODULES = [
  "@/lib/db",
  "@/lib/security/admin-auth",
  "@/lib/security/rbac",
  "@/lib/security/support-access",
  "@/lib/super-admin/feature-access",
  "@/lib/services/institution-admin.service",
];

const SERVICE_MODULE = "../lib/services/transport.service";

// Captures db calls for assertion
let dbCalls: Array<{ model: string; method: string; args: any }> = [];

function makeMockDb() {
  const records: Record<string, any[]> = {
    transport_vehicles: [],
    transport_vehicle_documents: [],
    transport_drivers: [],
    transport_attendants: [],
    transport_routes: [],
    transport_stops: [],
    transport_schedules: [],
    transport_allocations: [],
  };

  let nextId = 1;
  const genId = () => `t-${nextId++}`;

  const matchWhere = (rec: any, where: any) => {
    if (!where) return true;
    // Plain fields must all match
    for (const [key, val] of Object.entries(where)) {
      if (key === "AND" || key === "OR" || key === "NOT") continue;
      if (val && typeof val === "object" && !Array.isArray(val)) {
        const opKeys = Object.keys(val as any);
        for (const op of opKeys) {
          const opVal = (val as any)[op];
          if (op === "not" && rec[key] === opVal) return false;
          if (op === "contains" && String(rec[key] || "").includes(opVal) === false) return false;
          if (op === "gte" && new Date(rec[key]) < new Date(opVal)) return false;
          if (op === "lte" && new Date(rec[key]) > new Date(opVal)) return false;
          if (op === "in" && !Array.isArray(opVal)) return false;
          if (op === "in" && !opVal.includes(rec[key])) return false;
        }
      } else if (rec[key] !== val) {
        return false;
      }
    }
    // OR: at least one must match
    if (where.OR) return where.OR.some((w: any) => matchWhere(rec, w));
    // AND: all must match
    if (where.AND) return where.AND.every((w: any) => matchWhere(rec, w));
    return true;
  };

  const makeCrud = (recordKey: string, opts?: { onCreate?: (data: any, rec: any) => void }) => ({
    findMany: async (q: any) => {
      return records[recordKey].filter((r) => matchWhere(r, q.where));
    },
    findFirst: async (q: any) => {
      return records[recordKey].find((r) => matchWhere(r, q.where));
    },
    create: async (data: any) => {
      const rec = { id: genId(), ...data.data };
      if (opts?.onCreate) opts.onCreate(data, rec);
      records[recordKey].push(rec);
      return rec;
    },
    update: async (data: any) => {
      const idx = records[recordKey].findIndex((r) => r.id === data.where.id);
      if (idx < 0) throw new Error("Not found");
      records[recordKey][idx] = { ...records[recordKey][idx], ...data.data };
      return records[recordKey][idx];
    },
    delete: async (data: any) => {
      const idx = records[recordKey].findIndex((r) => r.id === data.where.id);
      if (idx < 0) throw new Error("Not found");
      return records[recordKey].splice(idx, 1)[0];
    },
    count: async (q: any) => {
      return records[recordKey].filter((r) => matchWhere(r, q.where)).length;
    },
  });

  const mockDb: any = {
    transportVehicle: makeCrud("transport_vehicles"),
    transportVehicleDocument: makeCrud("transport_vehicle_documents"),
    transportDriver: makeCrud("transport_drivers"),
    transportAttendant: makeCrud("transport_attendants"),
    transportRoute: makeCrud("transport_routes", {
      onCreate: (data, rec) => {
        const stopCreates = data.data.portalStops?.create || data.data.stops?.create;
        if (stopCreates) {
          const createdStops = stopCreates.map((s: any) => ({
            id: genId(),
            routeId: rec.id,
            stopNumber: s.stopNumber,
            stopName: s.stopName,
            pickupTime: s.pickupTime,
            dropTime: s.dropTime,
          }));
          rec.portalStops = createdStops;
          rec.stops = createdStops;
        } else {
          rec.portalStops = [];
          rec.stops = [];
        }
      },
    }),
    transportStop: makeCrud("transport_stops"),
    transportSchedule: makeCrud("transport_schedules"),
    transportAllocation: makeCrud("transport_allocations"),
    staff: {
      findFirst: async (q: any) => q.where?.institutionId === INST && q.where?.id === "staff-own"
        ? { id: "staff-own" }
        : null,
    },
    student: {
      findFirst: async () => null,
    },
    platformSetting: {
      findUnique: async () => null,
      upsert: async () => ({}),
    },
    $transaction: async (fn: any) => fn(mockDb),
    $executeRaw: async () => {},
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join("");
      if (sql.includes("information_schema.columns")) {
        return [
          ...["startDate", "endDate", "status", "changeRequestReason", "changeRequestedAt", "changeApprovedBy", "changeApprovedAt", "routeId", "vehicleId", "stopId"]
            .map((column_name) => ({ table_name: "transport_allocations", column_name })),
          ...["routeNumber", "routeName", "driverId", "attendantId", "registrationExpiry"]
            .map((column_name) => ({ table_name: "transport_vehicles", column_name })),
          ...["id", "institutionId", "staffId", "employeeId", "fullName", "phone", "email", "licenseNumber", "licenseExpiry", "badgeNumber", "status", "createdAt", "updatedAt"]
            .map((column_name) => ({ table_name: "transport_drivers", column_name })),
          ...["id", "institutionId", "staffId", "employeeId", "fullName", "phone", "email", "badgeNumber", "status", "createdAt", "updatedAt"]
            .map((column_name) => ({ table_name: "transport_attendants", column_name })),
          ...["id", "routeId", "stopNumber", "stopName", "pickupTime", "dropTime", "createdAt"]
            .map((column_name) => ({ table_name: "transport_stops", column_name })),
          ...["id", "institutionId", "routeId", "vehicleId", "driverId", "attendantId", "effectiveFrom", "effectiveTo", "status", "createdAt", "updatedAt"]
            .map((column_name) => ({ table_name: "transport_schedules", column_name })),
          ...["id", "vehicleId", "documentType", "title", "fileName", "fileUrl", "fileSize", "expiryDate", "uploadedAt", "uploadedById"]
            .map((column_name) => ({ table_name: "transport_vehicle_documents", column_name })),
          ...["id", "institutionId", "routeId", "stopOrder", "stopName", "pickupTime", "dropTime", "landmark", "createdAt"]
            .map((column_name) => ({ table_name: "transport_route_stops", column_name })),
        ];
      }
      return ["transport_drivers", "transport_attendants", "transport_stops", "transport_schedules", "transport_vehicle_documents", "transport_route_stops"]
        .map((table_name) => ({ table_name }));
    },
  };

  return mockDb;
}

function installModuleMock(name: string, exportsObj: any) {
  const resolved = require.resolve(name);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj } as any;
}

async function withIsolatedMocks(featureAllowed: boolean, body: (mod: any, mockDb: any) => Promise<void>) {
  const originalLoad = (Module as any)._load;
  const savedCache: Record<string, any> = {};
  const touched = [...MOCKED_MODULES.map((m) => require.resolve(m)), require.resolve(SERVICE_MODULE)];
  for (const key of touched) {
    savedCache[key] = require.cache[key];
    delete require.cache[key];
  }

  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (request === "server-only") return {};
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const mockDb = makeMockDb();
    installModuleMock("@/lib/db", { __esModule: true, default: mockDb });
    installModuleMock("@/lib/security/admin-auth", {
      resolveAdminContext: async () => ({ institutionId: INST }),
      requireActiveSubscription: async () => ({ institutionId: INST, userId: "u1" }),
      handleAdminApiError: (e: any) => {
        const status = e?.statusCode || 500;
        return { status, json: async () => ({ success: false, error: e?.message }) };
      },
    });
    installModuleMock("@/lib/security/rbac", {
      PERMISSIONS: { TRANSPORT_READ: "TRANSPORT_READ", TRANSPORT_WRITE: "TRANSPORT_WRITE" },
    });
    installModuleMock("@/lib/security/support-access", {
      requireReadReq: async () => {},
      requireWriteReq: async () => {},
    });
    installModuleMock("@/lib/super-admin/feature-access", {
      requireInstitutionFeatureAccess: async () => {
        if (!featureAllowed) {
          const err: any = new Error("Feature access denied: FEATURE_UNAVAILABLE");
          err.statusCode = 403;
          throw err;
        }
        return { allowed: true, limit: null, reason: "PLAN_ENTITLEMENT" };
      },
    });
    installModuleMock("@/lib/services/institution-admin.service", {
      recordAuditLog: async () => {},
      notifyTransportAssignment: async () => {},
    });

    const mod = require(SERVICE_MODULE);
    await body(mod, mockDb);
  } finally {
    (Module as any)._load = originalLoad;
    for (const key of touched) {
      if (savedCache[key]) require.cache[key] = savedCache[key];
      else delete require.cache[key];
    }
  }
}

// ============================================================================
// TESTS
// ============================================================================

test("createTransportVehicle: institution isolation + duplicate rejection", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const v1 = await svc.createTransportVehicle(INST, {
      vehicleNumber: "KA-01-F-4921",
      capacity: 40,
    });
    assert.equal(v1.institutionId, INST);
    assert.equal(v1.vehicleNumber, "KA-01-F-4921");

    // Duplicate vehicle number rejected
    await assert.rejects(
      () => svc.createTransportVehicle(INST, { vehicleNumber: "KA-01-F-4921", capacity: 40 }),
      /already exists/
    );

    // Different institution can have same vehicle number
    const v2 = await svc.createTransportVehicle(INST2, {
      vehicleNumber: "KA-01-F-4921",
      capacity: 40,
    });
    assert.equal(v2.institutionId, INST2);

    // Listing only returns own institution's vehicles
    const list = await svc.getTransportVehicles(INST);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, v1.id);
  });
});

test("vehicle and route deletion blocks institution-scoped allocation references", async () => {
  await withIsolatedMocks(true, async (svc, mockDb) => {
    const freeVehicle = await mockDb.transportVehicle.create({ data: { institutionId: INST, vehicleNumber: "FREE-1" } });
    await svc.deleteTransportVehicle(INST, freeVehicle.id);

    const allocatedVehicle = await mockDb.transportVehicle.create({ data: { institutionId: INST, vehicleNumber: "ALLOC-1" } });
    await mockDb.transportAllocation.create({ data: { institutionId: INST, vehicleNumber: "ALLOC-1" } });
    await assert.rejects(
      () => svc.deleteTransportVehicle(INST, allocatedVehicle.id),
      (error: any) => error.statusCode === 409 && /allocations reference/i.test(error.message),
    );
    assert.ok(await mockDb.transportVehicle.findFirst({ where: { id: allocatedVehicle.id, institutionId: INST } }));

    const freeRoute = await mockDb.transportRoute.create({ data: { institutionId: INST, routeNumber: "FREE-R", routeName: "Free Route" } });
    await svc.deleteTransportRoute(INST, freeRoute.id);

    const allocatedRoute = await mockDb.transportRoute.create({ data: { institutionId: INST, routeNumber: "ALLOC-R", routeName: "Allocated Route" } });
    await mockDb.transportAllocation.create({ data: { institutionId: INST, routeNumber: "ALLOC-R" } });
    await assert.rejects(
      () => svc.deleteTransportRoute(INST, allocatedRoute.id),
      (error: any) => error.statusCode === 409 && /allocations reference/i.test(error.message),
    );
    assert.ok(await mockDb.transportRoute.findFirst({ where: { id: allocatedRoute.id, institutionId: INST } }));
  });
});

test("vehicle deletion returns migration-pending when schedule schema is unavailable", async () => {
  await withIsolatedMocks(true, async (svc, mockDb) => {
    mockDb.$queryRaw = async (strings: TemplateStringsArray) => {
      const sql = strings.join("");
      return sql.includes("information_schema.tables") ? [] : [];
    };
    await assert.rejects(
      () => svc.deleteTransportVehicle(INST, "vehicle-1"),
      (error: any) => error.statusCode === 503 && error.code === "SCHEMA_MIGRATION_PENDING",
    );
  });
});

test("transport catalog writes return migration-pending when route-stop schema is unavailable", async () => {
  await withIsolatedMocks(true, async (svc, mockDb) => {
    mockDb.$queryRaw = async () => [];
    await assert.rejects(
      () => svc.saveTransportCatalogItem(INST, {
        routeNumber: "R-1", routeName: "Route 1", vehicleNumber: "V-1", capacity: 40,
        driverName: "Driver", driverContact: "123",
      }),
      (error: any) => error.statusCode === 503 && error.code === "SCHEMA_MIGRATION_PENDING",
    );
  });
});

test("createTransportDriver: unique employeeId + license per institution", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const d1 = await svc.createTransportDriver(INST, {
      employeeId: "DRV-001",
      fullName: "John Driver",
      phone: "+1234567890",
      licenseNumber: "DL-123",
    });
    assert.equal(d1.institutionId, INST);

    // Duplicate employeeId rejected
    await assert.rejects(
      () => svc.createTransportDriver(INST, { employeeId: "DRV-001", fullName: "Dup", phone: "1", licenseNumber: "DL-999" }),
      /already exists/
    );

    // Duplicate licenseNumber rejected
    await assert.rejects(
      () => svc.createTransportDriver(INST, { employeeId: "DRV-002", fullName: "Dup2", phone: "1", licenseNumber: "DL-123" }),
      /already exists/
    );

    // Different institution OK
    const d2 = await svc.createTransportDriver(INST2, {
      employeeId: "DRV-001",
      fullName: "Other Driver",
      phone: "1",
      licenseNumber: "DL-123",
    });
    assert.equal(d2.institutionId, INST2);
  });
});

test("createTransportAttendant: unique employeeId per institution", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const a1 = await svc.createTransportAttendant(INST, {
      employeeId: "ATT-001",
      fullName: "Jane Attendant",
      phone: "+1234567890",
    });
    assert.equal(a1.institutionId, INST);

    await assert.rejects(
      () => svc.createTransportAttendant(INST, { employeeId: "ATT-001", fullName: "Dup", phone: "1" }),
      /already exists/
    );
  });
});

test("createTransportRoute: unique routeNumber per institution + stops", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const r = await svc.createTransportRoute(INST, {
      routeNumber: "R-12",
      routeName: "Route 12 - Airport Road",
      stops: [
        { stopNumber: 1, stopName: "Stop A", pickupTime: "07:30 AM", dropTime: "05:15 PM" },
        { stopNumber: 2, stopName: "Stop B", pickupTime: "07:45 AM", dropTime: "05:00 PM" },
      ],
    });
    assert.equal(r.institutionId, INST);
    assert.equal(r.stops.length, 2);

    await assert.rejects(
      () => svc.createTransportRoute(INST, { routeNumber: "R-12", routeName: "Dup" }),
      /already exists/
    );
  });
});

test("createTransportSchedule: prevents vehicle + driver conflicts", async () => {
  await withIsolatedMocks(true, async (svc) => {
    // Create dependencies
    const vehicle = await svc.createTransportVehicle(INST, { vehicleNumber: "V-001", capacity: 40 });
    const driver = await svc.createTransportDriver(INST, {
      employeeId: "DRV-001", fullName: "John", phone: "1", licenseNumber: "DL-1",
    });
    const route = await svc.createTransportRoute(INST, { routeNumber: "R-1", routeName: "Route 1" });

    // Create schedule
    const s1 = await svc.createTransportSchedule(INST, {
      routeId: route.id,
      vehicleId: vehicle.id,
      driverId: driver.id,
      effectiveFrom: new Date("2027-01-01T00:00:00Z"),
      status: "ACTIVE",
    });

    // Same vehicle overlapping time should conflict
    await assert.rejects(
      () => svc.createTransportSchedule(INST, {
        routeId: route.id,
        vehicleId: vehicle.id,
        driverId: driver.id,
        effectiveFrom: new Date("2027-01-01T06:00:00Z"),
        status: "ACTIVE",
      }),
      /already has an active schedule/
    );
  });
});

test("withdrawTransportAllocation: preserves history (status + endDate)", async () => {
  await withIsolatedMocks(true, async (svc) => {
    // Pre-seed an allocation directly in mock db
    const db = require("@/lib/db").default;
    const alloc = await db.transportAllocation.create({
      data: {
        id: "alloc-1",
        institutionId: INST,
        studentId: "student-1",
        routeNumber: "R-12",
        vehicleNumber: "V-001",
        driverName: "John",
        driverContact: "123",
        pickupPoint: "Stop A",
        pickupTime: "07:30 AM",
        dropTime: "05:15 PM",
        status: "ACTIVE",
      },
    });

    const withdrawn = await svc.withdrawTransportAllocation(INST, "alloc-1");
    assert.equal(withdrawn.status, "WITHDRAWN");
    assert.notEqual(withdrawn.endDate, null);
    assert.equal(withdrawn.studentId, "student-1"); // history preserved
  });
});

test("requestTransportAllocationChange: sets PENDING_CHANGE status", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const db = require("@/lib/db").default;
    await db.transportAllocation.create({
      data: {
        id: "alloc-2",
        institutionId: INST,
        studentId: "student-2",
        routeNumber: "R-12",
        vehicleNumber: "V-001",
        driverName: "John",
        driverContact: "123",
        pickupPoint: "Stop A",
        pickupTime: "07:30 AM",
        dropTime: "05:15 PM",
        status: "ACTIVE",
      },
    });

    const changed = await svc.requestTransportAllocationChange(INST, "alloc-2", {
      newRouteNumber: "R-15",
      newVehicleNumber: "V-002",
      newDriverName: "Jane",
      reason: "Route optimization",
    });
    assert.equal(changed.status, "PENDING_CHANGE");
    assert.equal(changed.changeRequestReason, "Route optimization");
    assert.equal(changed.routeNumber, "R-15");
    assert.equal(changed.vehicleNumber, "V-002");
    assert.equal(changed.driverName, "Jane");
  });
});

test("approveTransportAllocationChange: approves pending change", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const db = require("@/lib/db").default;
    await db.transportAllocation.create({
      data: {
        id: "alloc-3",
        institutionId: INST,
        studentId: "student-3",
        routeNumber: "R-12",
        vehicleNumber: "V-001",
        driverName: "John",
        driverContact: "123",
        pickupPoint: "Stop A",
        pickupTime: "07:30 AM",
        dropTime: "05:15 PM",
        status: "PENDING_CHANGE",
        changeRequestReason: "Test",
        changeRequestedAt: new Date(),
      },
    });

    const approved = await svc.approveTransportAllocationChange(INST, "alloc-3", "admin-1");
    assert.equal(approved.status, "ACTIVE");
    assert.equal(approved.changeApprovedBy, "admin-1");
    assert.notEqual(approved.changeApprovedAt, null);
  });
});

test("approveTransportAllocationChange: rejects non-pending allocation", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const db = require("@/lib/db").default;
    await db.transportAllocation.create({
      data: {
        id: "alloc-4",
        institutionId: INST,
        studentId: "student-4",
        routeNumber: "R-12",
        vehicleNumber: "V-001",
        driverName: "John",
        driverContact: "123",
        pickupPoint: "Stop A",
        pickupTime: "07:30 AM",
        dropTime: "05:15 PM",
        status: "ACTIVE",
      },
    });

    await assert.rejects(
      () => svc.approveTransportAllocationChange(INST, "alloc-4", "admin-1"),
      /does not have a pending change request/
    );
  });
});

test("validateVehicleCapacity: returns utilization stats", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const db = require("@/lib/db").default;
    await db.transportVehicle.create({
      data: {
        id: "veh-1",
        institutionId: INST,
        vehicleNumber: "V-001",
        capacity: 40,
        status: "ACTIVE",
      },
    });
    // Create 2 active allocations for this vehicle
    await db.transportAllocation.create({
      data: {
        id: "alloc-5",
        institutionId: INST,
        studentId: "s-1",
        routeNumber: "R-1",
        vehicleNumber: "V-001",
        driverName: "John",
        driverContact: "123",
        pickupPoint: "Stop A",
        pickupTime: "07:30 AM",
        dropTime: "05:15 PM",
        status: "ACTIVE",
      },
    });
    await db.transportAllocation.create({
      data: {
        id: "alloc-6",
        institutionId: INST,
        studentId: "s-2",
        routeNumber: "R-1",
        vehicleNumber: "V-001",
        driverName: "John",
        driverContact: "123",
        pickupPoint: "Stop A",
        pickupTime: "07:30 AM",
        dropTime: "05:15 PM",
        status: "ACTIVE",
      },
    });

    const cap = await svc.validateVehicleCapacity(INST, "R-1", "V-001");
    assert.equal(cap.capacity, 40);
    assert.equal(cap.currentAllocations, 2);
    assert.equal(cap.availableSeats, 38);
    assert.equal(cap.isFull, false);
  });
});

test("getTransportUtilization: per-vehicle stats", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const db = require("@/lib/db").default;
    await db.transportVehicle.create({
      data: { id: "veh-u1", institutionId: INST, vehicleNumber: "V-UTIL", capacity: 30, status: "ACTIVE" },
    });
    await db.transportAllocation.create({
      data: {
        id: "alloc-u1", institutionId: INST, studentId: "s-u1",
        routeNumber: "R-U", vehicleNumber: "V-UTIL",
        driverName: "John", driverContact: "123",
        pickupPoint: "Stop A", pickupTime: "07:30 AM", dropTime: "05:15 PM",
        status: "ACTIVE",
      },
    });

    const util = await svc.getTransportUtilization(INST);
    assert.equal(util.length, 1);
    assert.equal(util[0].vehicleNumber, "V-UTIL");
    assert.equal(util[0].capacity, 30);
    assert.equal(util[0].allocatedCount, 1);
    assert.equal(util[0].utilizationRate, 3);
  });
});

test("getTransportVehicles: cross-institution isolation", async () => {
  await withIsolatedMocks(true, async (svc) => {
    await svc.createTransportVehicle(INST, { vehicleNumber: "V-INST1", capacity: 40 });
    await svc.createTransportVehicle(INST2, { vehicleNumber: "V-INST2", capacity: 40 });

    const inst1Vehicles = await svc.getTransportVehicles(INST);
    assert.equal(inst1Vehicles.length, 1);
    assert.equal(inst1Vehicles[0].vehicleNumber, "V-INST1");

    const inst2Vehicles = await svc.getTransportVehicles(INST2);
    assert.equal(inst2Vehicles.length, 1);
    assert.equal(inst2Vehicles[0].vehicleNumber, "V-INST2");
  });
});

test("updateTransportSchedule rejects cross-institution route, vehicle, driver, and attendant references", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const ownRoute = await svc.createTransportRoute(INST, { routeNumber: "OWN", routeName: "Own Route" });
    const foreignRoute = await svc.createTransportRoute(INST2, { routeNumber: "FOREIGN", routeName: "Foreign Route" });
    const ownVehicle = await svc.createTransportVehicle(INST, { vehicleNumber: "OWN-V" });
    const foreignVehicle = await svc.createTransportVehicle(INST2, { vehicleNumber: "FOREIGN-V" });
    const ownDriver = await svc.createTransportDriver(INST, { employeeId: "OWN-D", fullName: "Own", phone: "1", licenseNumber: "OWN-L" });
    const foreignDriver = await svc.createTransportDriver(INST2, { employeeId: "FOREIGN-D", fullName: "Foreign", phone: "1", licenseNumber: "FOREIGN-L" });
    const ownAttendant = await svc.createTransportAttendant(INST, { employeeId: "OWN-A", fullName: "Own A", phone: "1" });
    const foreignAttendant = await svc.createTransportAttendant(INST2, { employeeId: "FOREIGN-A", fullName: "Foreign A", phone: "1" });
    const schedule = await svc.createTransportSchedule(INST, {
      routeId: ownRoute.id,
      vehicleId: ownVehicle.id,
      driverId: ownDriver.id,
      attendantId: ownAttendant.id,
      effectiveFrom: new Date("2027-01-01T08:00:00Z"),
    });

    for (const update of [
      { routeId: foreignRoute.id },
      { vehicleId: foreignVehicle.id },
      { driverId: foreignDriver.id },
      { attendantId: foreignAttendant.id },
    ]) {
      await assert.rejects(() => svc.updateTransportSchedule(INST, schedule.id, update), /not found for this institution/);
    }
  });
});

test("driver and attendant staff assignments must belong to the same institution", async () => {
  await withIsolatedMocks(true, async (svc) => {
    await assert.rejects(
      () => svc.createTransportDriver(INST, { staffId: "staff-foreign", employeeId: "D-X", fullName: "D", phone: "1", licenseNumber: "L-X" }),
      /Staff member not found for this institution/
    );
    await assert.rejects(
      () => svc.createTransportAttendant(INST, { staffId: "staff-foreign", employeeId: "A-X", fullName: "A", phone: "1" }),
      /Staff member not found for this institution/
    );
  });
});

test("transport allocation student validation is institution-scoped", async () => {
  await withIsolatedMocks(true, async (svc) => {
    const calls: any[] = [];
    const tx = {
      student: {
        findFirst: async (args: any) => {
          calls.push(args);
          return null;
        },
      },
    };
    await assert.rejects(
      () => svc.assertTransportStudentBelongsToInstitution(tx, "student-from-other-tenant", INST),
      /Student not found for this institution/
    );
    assert.deepEqual(calls[0].where, { id: "student-from-other-tenant", institutionId: INST });
  });
});
