import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
import pg from "pg";

const WORKSPACE = process.cwd();
dotenv.config({ path: path.join(WORKSPACE, ".env") });

const isApply = process.argv.includes("--apply");
const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DIRECT_URL or DATABASE_URL is missing in .env");
}

function deterministicUuid(seed) {
  const hash = crypto.createHash("sha256").update(seed).digest();
  hash[6] = (hash[6] & 0x0f) | 0x40;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const h = hash.subarray(0, 16).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function safeJson(raw) {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function isUuid(v) {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

async function run() {
  const client = new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  try {
    // 1. Read legacy rows sequentially read-only from approval_requests & transport_allocations
    const legacyBookRes = await client.query(`
      SELECT id, "institutionId", "userId", title, status, "requestedDataJson", "createdAt"
      FROM approval_requests
      WHERE "requestType" = 'LIBRARY_BOOK'
      ORDER BY "createdAt" ASC
    `);
    const legacyIssueRes = await client.query(`
      SELECT id, "institutionId", "userId", title, status, "requestedDataJson", "createdAt", "reviewedAt"
      FROM approval_requests
      WHERE "requestType" = 'LIBRARY_ISSUE'
      ORDER BY "createdAt" ASC
    `);
    const existingBooksRes = await client.query(`SELECT id, "institutionId", isbn, title FROM library_books`);
    const existingCopiesRes = await client.query(
      `SELECT id, "institutionId", "bookId", "accessionNumber", status FROM library_book_copies`
    );
    const existingIssuesRes = await client.query(
      `SELECT id, "institutionId", "bookId", "borrowerUserId" FROM library_issues`
    );
    const allocRes = await client.query(`
      SELECT id, "institutionId", "studentId", "routeName", "routeNumber", "vehicleNumber",
             "driverName", "driverContact", "pickupPoint", "pickupTime", "dropTime",
             "routeId", "vehicleId", "stopId"
      FROM transport_allocations
      WHERE "routeId" IS NULL OR "vehicleId" IS NULL OR "stopId" IS NULL
      ORDER BY id ASC
    `);
    const existingVehiclesRes = await client.query(
      `SELECT id, "institutionId", "vehicleNumber" FROM transport_vehicles`
    );
    const existingRoutesRes = await client.query(
      `SELECT id, "institutionId", "routeNumber", "vehicleId" FROM transport_routes`
    );
    const existingStopsRes = await client.query(
      `SELECT id, "institutionId", "routeId", "stopOrder", "stopName" FROM transport_route_stops`
    );

    const existingBookByKey = new Map();
    const existingBookById = new Map();
    for (const b of existingBooksRes.rows) {
      existingBookByKey.set(`${b.institutionId}::${b.isbn}`, b);
      existingBookById.set(b.id, b);
    }

    const existingCopyByAcc = new Map();
    const copiesByBookId = new Map();
    for (const c of existingCopiesRes.rows) {
      existingCopyByAcc.set(`${c.institutionId}::${c.accessionNumber}`, c);
      if (!copiesByBookId.has(c.bookId)) copiesByBookId.set(c.bookId, []);
      copiesByBookId.get(c.bookId).push(c);
    }

    const existingIssueIds = new Set(existingIssuesRes.rows.map((i) => i.id));

    // Group legacy issues by (institutionId, legacyBookId) to align copy statuses accurately
    const legacyIssuesParsed = legacyIssueRes.rows.map((row) => {
      const data = safeJson(row.requestedDataJson);
      const status = String(data.status || row.status || "ISSUED").toUpperCase();
      return {
        raw: row,
        data,
        status,
        legacyBookId: data.bookId ? String(data.bookId) : null,
        isbn: data.isbn ? String(data.isbn).trim() : null,
      };
    });

    const activeIssuesByLegacyBook = new Map();
    for (const iss of legacyIssuesParsed) {
      if (iss.status === "ISSUED" || iss.status === "OVERDUE") {
        const k = `${iss.raw.institutionId}::${iss.legacyBookId || iss.isbn}`;
        activeIssuesByLegacyBook.set(k, (activeIssuesByLegacyBook.get(k) || 0) + 1);
      }
    }

    // Plan Library Books & Copies
    const plannedBooks = [];
    const plannedCopies = [];
    const skippedBooks = [];
    const resolvedBookIdByLegacyKey = new Map(); // `${inst}::${legacyBookId}` & `${inst}::${isbn}` -> target UUID

    for (const row of legacyBookRes.rows) {
      const data = safeJson(row.requestedDataJson);
      const isbn = String(data.isbn || `LEGACY-${row.id.slice(0, 8)}`).trim();
      const bookKey = `${row.institutionId}::${isbn}`;
      const existing = existingBookByKey.get(bookKey) || existingBookById.get(row.id);

      const targetBookId = existing
        ? existing.id
        : isUuid(row.id)
          ? row.id
          : deterministicUuid(`library_book:${bookKey}`);

      resolvedBookIdByLegacyKey.set(`${row.institutionId}::${row.id}`, targetBookId);
      resolvedBookIdByLegacyKey.set(bookKey, targetBookId);

      const totalCopies = Math.max(1, Number(data.totalCopies || 1));
      const activeCountFromIssues =
        activeIssuesByLegacyBook.get(`${row.institutionId}::${row.id}`) ??
        activeIssuesByLegacyBook.get(bookKey) ??
        0;
      const rawAvailable =
        data.availableCopies !== undefined
          ? Number(data.availableCopies)
          : Math.max(0, totalCopies - activeCountFromIssues);
      const availableCopies = Math.max(0, Math.min(totalCopies, rawAvailable));
      const issuedCopyQuota = Math.max(activeCountFromIssues, totalCopies - availableCopies);

      if (!existing) {
        plannedBooks.push({
          id: targetBookId,
          institutionId: row.institutionId,
          title: row.title || data.title || "Untitled Book",
          isbn,
          author: String(data.author || "Unknown Author"),
          category: String(data.category || "General"),
          publisher: data.publisher ? String(data.publisher) : null,
          edition: data.edition ? String(data.edition) : null,
          publicationYear: data.publicationYear ? Number(data.publicationYear) : null,
          language: data.language ? String(data.language) : "English",
          callNumber: data.callNumber ? String(data.callNumber) : null,
          shelfLocation: data.shelfLocation ? String(data.shelfLocation) : null,
          price: data.price !== undefined && data.price !== null ? Number(data.price) : null,
          description: data.description ? String(data.description) : null,
          totalCopies,
          availableCopies,
          status: String(row.status || "ACTIVE").toUpperCase() === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
          createdByUserId: row.userId || null,
          createdAt: row.createdAt || new Date(),
        });
      } else {
        skippedBooks.push({ id: existing.id, isbn, title: existing.title });
      }

      const isbnSlug = isbn.replace(/[^A-Za-z0-9]/g, "").slice(-8) || row.id.slice(0, 8);
      for (let i = 1; i <= totalCopies; i++) {
        const accessionNumber = `LEG-${isbnSlug}-${String(i).padStart(2, "0")}`;
        const accKey = `${row.institutionId}::${accessionNumber}`;
        const existingCopy = existingCopyByAcc.get(accKey);
        const copyId = existingCopy
          ? existingCopy.id
          : deterministicUuid(`library_copy:${row.institutionId}:${targetBookId}:${accessionNumber}`);

        const copyStatus = i <= issuedCopyQuota ? "ISSUED" : "AVAILABLE";
        if (!existingCopy) {
          plannedCopies.push({
            id: copyId,
            institutionId: row.institutionId,
            bookId: targetBookId,
            accessionNumber,
            condition: "GOOD",
            status: copyStatus,
            rackLocation: data.shelfLocation ? String(data.shelfLocation) : null,
            notes: `Backfilled from legacy book ${row.id}`,
          });
          if (!copiesByBookId.has(targetBookId)) copiesByBookId.set(targetBookId, []);
          copiesByBookId.get(targetBookId).push({
            id: copyId,
            institutionId: row.institutionId,
            bookId: targetBookId,
            accessionNumber,
            status: copyStatus,
          });
        }
      }
    }

    // Plan Library Issues
    const plannedIssues = [];
    const skippedIssues = [];
    const activeCopyCursorByBook = new Map();

    for (const item of legacyIssuesParsed) {
      const { raw: row, data, status, legacyBookId, isbn } = item;
      const issueId = isUuid(row.id) ? row.id : deterministicUuid(`library_issue:${row.id}`);
      if (existingIssueIds.has(issueId)) {
        skippedIssues.push({ id: issueId, title: row.title });
        continue;
      }

      const targetBookId =
        (legacyBookId && resolvedBookIdByLegacyKey.get(`${row.institutionId}::${legacyBookId}`)) ||
        (isbn && resolvedBookIdByLegacyKey.get(`${row.institutionId}::${isbn}`)) ||
        null;

      if (!targetBookId) {
        skippedIssues.push({ id: issueId, title: row.title, reason: "MISSING_TARGET_BOOK" });
        continue;
      }

      const bookCopies = copiesByBookId.get(targetBookId) || [];
      let assignedCopyId = null;
      if (bookCopies.length > 0) {
        if (status === "ISSUED" || status === "OVERDUE") {
          const issuedCopies = bookCopies.filter((c) => c.status === "ISSUED");
          const idx = activeCopyCursorByBook.get(targetBookId) || 0;
          assignedCopyId = (issuedCopies[idx] || bookCopies[idx % bookCopies.length]).id;
          activeCopyCursorByBook.set(targetBookId, idx + 1);
        } else {
          assignedCopyId = bookCopies[bookCopies.length - 1].id;
        }
      }

      const issueDate = data.issueDate ? new Date(data.issueDate) : new Date(row.createdAt);
      const dueDate = data.dueDate
        ? new Date(data.dueDate)
        : new Date(issueDate.getTime() + 14 * 86400000);
      const returnDate = data.returnDate
        ? new Date(data.returnDate)
        : status === "RETURNED" && row.reviewedAt
          ? new Date(row.reviewedAt)
          : null;

      plannedIssues.push({
        id: issueId,
        institutionId: row.institutionId,
        bookId: targetBookId,
        copyId: assignedCopyId,
        borrowerUserId: String(data.borrowerUserId || row.userId),
        borrowerRole: String(data.borrowerRole || "STUDENT").toUpperCase(),
        borrowerName: String(data.borrowerName || "Library Member"),
        borrowerIdentifier:
          data.borrowerIdentifier && data.borrowerIdentifier !== "N/A"
            ? String(data.borrowerIdentifier)
            : null,
        issueDate,
        dueDate,
        returnDate,
        renewalCount: Number(data.renewalCount || 0),
        status,
        fineAmount: Number(data.fineAmount || 0),
        finePaid: Boolean(data.finePaid || Number(data.fineAmount || 0) === 0),
        issuedByUserId: data.issuedByUserId ? String(data.issuedByUserId) : null,
        remarks: data.returnRemarks ? String(data.returnRemarks) : `Backfilled from approval_requests (${row.id})`,
        createdAt: row.createdAt || new Date(),
      });
    }

    // Plan Transport Normalization
    const vehicleByKey = new Map(
      existingVehiclesRes.rows.map((v) => [`${v.institutionId}::${v.vehicleNumber}`, v])
    );
    const routeByKey = new Map(
      existingRoutesRes.rows.map((r) => [`${r.institutionId}::${r.routeNumber}`, r])
    );
    const stopsByRouteId = new Map();
    for (const s of existingStopsRes.rows) {
      if (!stopsByRouteId.has(s.routeId)) stopsByRouteId.set(s.routeId, []);
      stopsByRouteId.get(s.routeId).push(s);
    }

    const plannedVehicles = [];
    const plannedRoutes = [];
    const plannedStops = [];
    const plannedAllocLinks = [];

    for (const alloc of allocRes.rows) {
      let vehicleId = alloc.vehicleId || null;
      const vehNum = alloc.vehicleNumber ? String(alloc.vehicleNumber).trim() : null;
      if (!vehicleId && vehNum) {
        const vk = `${alloc.institutionId}::${vehNum}`;
        let veh = vehicleByKey.get(vk);
        if (!veh) {
          veh = {
            id: deterministicUuid(`transport_vehicle:${vk}`),
            institutionId: alloc.institutionId,
            vehicleNumber: vehNum,
            vehicleType: "BUS",
            seatingCapacity: 40,
            driverName: alloc.driverName ? String(alloc.driverName) : "Assigned Driver",
            driverContact: alloc.driverContact ? String(alloc.driverContact) : null,
            status: "ACTIVE",
            notes: "Backfilled from transport_allocations",
          };
          vehicleByKey.set(vk, veh);
          plannedVehicles.push(veh);
        }
        vehicleId = veh.id;
      }

      let routeId = alloc.routeId || null;
      const routeNum = alloc.routeNumber
        ? String(alloc.routeNumber).trim()
        : alloc.routeName
          ? `R-${alloc.id.slice(0, 6).toUpperCase()}`
          : null;
      if (!routeId && routeNum) {
        const rk = `${alloc.institutionId}::${routeNum}`;
        let route = routeByKey.get(rk);
        if (!route) {
          route = {
            id: deterministicUuid(`transport_route:${rk}`),
            institutionId: alloc.institutionId,
            routeNumber: routeNum,
            routeName: alloc.routeName ? String(alloc.routeName) : routeNum,
            vehicleId,
            startPoint: alloc.pickupPoint ? String(alloc.pickupPoint) : null,
            endPoint: "School Campus",
            morningStartTime: alloc.pickupTime ? String(alloc.pickupTime) : null,
            eveningStartTime: alloc.dropTime ? String(alloc.dropTime) : null,
            status: "ACTIVE",
            notes: "Backfilled from transport_allocations",
          };
          routeByKey.set(rk, route);
          plannedRoutes.push(route);
        }
        routeId = route.id;
      }

      let stopId = alloc.stopId || null;
      const stopName = alloc.pickupPoint ? String(alloc.pickupPoint).trim() : null;
      if (!stopId && routeId && stopName) {
        const routeStops = stopsByRouteId.get(routeId) || [];
        let stop = routeStops.find((s) => s.stopName.toLowerCase() === stopName.toLowerCase());
        if (!stop) {
          const nextOrder =
            routeStops.reduce((max, s) => Math.max(max, Number(s.stopOrder || 0)), 0) + 1;
          stop = {
            id: deterministicUuid(`transport_stop:${routeId}:${stopName.toLowerCase()}`),
            institutionId: alloc.institutionId,
            routeId,
            stopOrder: nextOrder,
            stopName,
            pickupTime: alloc.pickupTime ? String(alloc.pickupTime) : null,
            dropTime: alloc.dropTime ? String(alloc.dropTime) : null,
          };
          routeStops.push(stop);
          stopsByRouteId.set(routeId, routeStops);
          plannedStops.push(stop);
        }
        stopId = stop.id;
      }

      if (routeId || vehicleId || stopId) {
        plannedAllocLinks.push({
          allocationId: alloc.id,
          institutionId: alloc.institutionId,
          studentId: alloc.studentId,
          routeId,
          vehicleId,
          stopId,
        });
      }
    }

    const summary = {
      mode: isApply ? "APPLY" : "DRY_RUN",
      legacySources: {
        approvalLibraryBooksFound: legacyBookRes.rows.length,
        approvalLibraryIssuesFound: legacyIssueRes.rows.length,
        unlinkedTransportAllocationsFound: allocRes.rows.length,
      },
      plannedActions: {
        libraryBooksToInsert: plannedBooks.length,
        libraryBooksSkippedExisting: skippedBooks.length,
        libraryCopiesToInsert: plannedCopies.length,
        libraryIssuesToInsert: plannedIssues.length,
        libraryIssuesSkipped: skippedIssues.length,
        transportVehiclesToInsert: plannedVehicles.length,
        transportRoutesToInsert: plannedRoutes.length,
        transportStopsToInsert: plannedStops.length,
        transportAllocationsToLink: plannedAllocLinks.length,
      },
      samples: {
        libraryBooks: plannedBooks.slice(0, 3),
        libraryCopies: plannedCopies.slice(0, 3),
        libraryIssues: plannedIssues.slice(0, 3),
        transportVehicles: plannedVehicles.slice(0, 2),
        transportRoutes: plannedRoutes.slice(0, 2),
        transportStops: plannedStops.slice(0, 2),
        transportAllocationLinks: plannedAllocLinks.slice(0, 2),
      },
    };

    if (!isApply) {
      console.log(JSON.stringify(summary, null, 2));
      return;
    }

    // Execute inside one transaction (zero edits/deletes on approval_requests)
    await client.query("BEGIN");
    try {
      for (const b of plannedBooks) {
        await client.query(
          `INSERT INTO library_books (
             id, "institutionId", title, isbn, author, category, publisher, edition,
             "publicationYear", language, "callNumber", "shelfLocation", price, description,
             "totalCopies", "availableCopies", status, "createdByUserId", "createdAt", "updatedAt"
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW()
           ) ON CONFLICT ("institutionId", "isbn") DO NOTHING`,
          [
            b.id,
            b.institutionId,
            b.title,
            b.isbn,
            b.author,
            b.category,
            b.publisher,
            b.edition,
            b.publicationYear,
            b.language,
            b.callNumber,
            b.shelfLocation,
            b.price,
            b.description,
            b.totalCopies,
            b.availableCopies,
            b.status,
            b.createdByUserId,
            b.createdAt,
          ]
        );
      }

      for (const c of plannedCopies) {
        await client.query(
          `INSERT INTO library_book_copies (
             id, "institutionId", "bookId", "accessionNumber", condition, status, "rackLocation", notes
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT ("institutionId", "accessionNumber") DO NOTHING`,
          [
            c.id,
            c.institutionId,
            c.bookId,
            c.accessionNumber,
            c.condition,
            c.status,
            c.rackLocation,
            c.notes,
          ]
        );
      }

      for (const i of plannedIssues) {
        await client.query(
          `INSERT INTO library_issues (
             id, "institutionId", "bookId", "copyId", "borrowerUserId", "borrowerRole",
             "borrowerName", "borrowerIdentifier", "issueDate", "dueDate", "returnDate",
             "renewalCount", status, "fineAmount", "finePaid", "issuedByUserId", remarks, "createdAt"
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18
           ) ON CONFLICT (id) DO NOTHING`,
          [
            i.id,
            i.institutionId,
            i.bookId,
            i.copyId,
            i.borrowerUserId,
            i.borrowerRole,
            i.borrowerName,
            i.borrowerIdentifier,
            i.issueDate,
            i.dueDate,
            i.returnDate,
            i.renewalCount,
            i.status,
            i.fineAmount,
            i.finePaid,
            i.issuedByUserId,
            i.remarks,
            i.createdAt,
          ]
        );
      }

      for (const v of plannedVehicles) {
        await client.query(
          `INSERT INTO transport_vehicles (
             id, "institutionId", "vehicleNumber", "vehicleType", "seatingCapacity",
             "driverName", "driverContact", status, notes
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT ("institutionId", "vehicleNumber") DO NOTHING`,
          [
            v.id,
            v.institutionId,
            v.vehicleNumber,
            v.vehicleType,
            v.seatingCapacity,
            v.driverName,
            v.driverContact,
            v.status,
            v.notes,
          ]
        );
      }

      for (const r of plannedRoutes) {
        await client.query(
          `INSERT INTO transport_routes (
             id, "institutionId", "routeNumber", "routeName", "vehicleId",
             "startPoint", "endPoint", "morningStartTime", "eveningStartTime", status, notes
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT ("institutionId", "routeNumber") DO NOTHING`,
          [
            r.id,
            r.institutionId,
            r.routeNumber,
            r.routeName,
            r.vehicleId,
            r.startPoint,
            r.endPoint,
            r.morningStartTime,
            r.eveningStartTime,
            r.status,
            r.notes,
          ]
        );
      }

      for (const s of plannedStops) {
        await client.query(
          `INSERT INTO transport_route_stops (
             id, "institutionId", "routeId", "stopOrder", "stopName", "pickupTime", "dropTime"
           ) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT ("routeId", "stopOrder") DO NOTHING`,
          [
            s.id,
            s.institutionId,
            s.routeId,
            s.stopOrder,
            s.stopName,
            s.pickupTime,
            s.dropTime,
          ]
        );
      }

      for (const link of plannedAllocLinks) {
        await client.query(
          `UPDATE transport_allocations
           SET "routeId" = COALESCE("routeId", $2),
               "vehicleId" = COALESCE("vehicleId", $3),
               "stopId" = COALESCE("stopId", $4)
           WHERE id = $1
             AND ("routeId" IS NULL OR "vehicleId" IS NULL OR "stopId" IS NULL)`,
          [link.allocationId, link.routeId, link.vehicleId, link.stopId]
        );
      }

      await client.query("COMMIT");
      console.log(JSON.stringify({ ...summary, applied: true }, null, 2));
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      throw txErr;
    }
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
