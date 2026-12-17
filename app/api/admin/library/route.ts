import { NextRequest, NextResponse } from "next/server";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  getLibraryBooks,
  getBookCopies,
  lookupCopyByCode,
  addLibraryBook,
  addBookCopies,
  updateLibraryBook,
  archiveLibraryBook,
  issueBook,
  returnBook,
  renewBookIssue,
  markBookLostOrDamaged,
  settleIssueFine,
  createReservation,
  getReservations,
  cancelReservation,
  getLibraryPolicy,
  upsertLibraryPolicy,
  getIssuedBooks,
  getLibraryCirculationReport,
} from "@/lib/services/library.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";

function handleLibraryError(error: any) {
  if (
    error?.digest?.startsWith("NEXT_") ||
    error?.statusCode ||
    error?.status ||
    error?.name === "UnauthorizedError" ||
    error?.name === "ForbiddenError" ||
    error?.name === "SubscriptionExpiredError" ||
    error?.code === "SUBSCRIPTION_EXPIRED"
  ) {
    return handleAdminApiError(error);
  }
  const message = error?.message || "Library operation failed.";
  const isNotFound = /not found/i.test(message);
  return NextResponse.json(
    { success: false, error: message },
    { status: isNotFound ? 404 : 400 }
  );
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.LIBRARY_READ,
    });
    await requireReadReq(req, institutionId);
    const view = req.nextUrl.searchParams.get("view") || "books";
    const divisionId = req.nextUrl.searchParams.get("divisionId") || undefined;

    if (view === "report") {
      const report = await getLibraryCirculationReport(institutionId, divisionId);
      return NextResponse.json({ success: true, data: report });
    }

    if (view === "policy") {
      const policy = await getLibraryPolicy(institutionId, divisionId);
      return NextResponse.json({ success: true, data: policy });
    }

    if (view === "copies") {
      const bookId = req.nextUrl.searchParams.get("bookId");
      if (!bookId) {
        return NextResponse.json(
          { success: false, error: "bookId is required." },
          { status: 400 }
        );
      }
      const copies = await getBookCopies(institutionId, bookId);
      return NextResponse.json({ success: true, data: copies });
    }

    if (view === "lookup") {
      const code = req.nextUrl.searchParams.get("code") || "";
      const found = await lookupCopyByCode(institutionId, code);
      if (!found) {
        return NextResponse.json(
          { success: false, error: `No library copy found for code '${code}'.` },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, data: found });
    }

    if (view === "reservations") {
      const status = req.nextUrl.searchParams.get("status") || undefined;
      const bookId = req.nextUrl.searchParams.get("bookId") || undefined;
      const reservations = await getReservations(institutionId, { status, bookId });
      return NextResponse.json({ success: true, data: reservations });
    }

    if (view === "borrowers") {
      const search = (req.nextUrl.searchParams.get("search") || "").trim();
      const [students, teachers] = await Promise.all([
        db.student.findMany({
          where: {
            institutionId,
            status: "ACTIVE",
            ...(search
              ? {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                    { fullName: { contains: search, mode: "insensitive" } },
                    { rollNumber: { contains: search, mode: "insensitive" } },
                    { admissionNumber: { contains: search, mode: "insensitive" } },
                  ],
                }
              : {}),
          },
          select: {
            id: true,
            userId: true,
            firstName: true,
            lastName: true,
            fullName: true,
            rollNumber: true,
            admissionNumber: true,
          },
          orderBy: { firstName: "asc" },
          take: 100,
        }),
        db.teacher.findMany({
          where: {
            institutionId,
            ...(search
              ? {
                  OR: [
                    { employeeId: { contains: search, mode: "insensitive" } },
                    { department: { contains: search, mode: "insensitive" } },
                    { user: { fullName: { contains: search, mode: "insensitive" } } },
                    { user: { name: { contains: search, mode: "insensitive" } } },
                  ],
                }
              : {}),
          },
          select: {
            id: true,
            userId: true,
            employeeId: true,
            department: true,
            user: { select: { id: true, fullName: true, name: true, email: true } },
          },
          orderBy: { employeeId: "asc" },
          take: 100,
        }),
      ]);

      return NextResponse.json({
        success: true,
        data: {
          students: students.map((s) => ({
            userId: s.userId || s.id,
            name: s.fullName || `${s.firstName} ${s.lastName}`.trim(),
            identifier: s.rollNumber || s.admissionNumber,
            role: "STUDENT" as const,
          })),
          staff: teachers.map((t) => ({
            userId: t.userId,
            name: t.user?.fullName || t.user?.name || t.employeeId,
            identifier: t.employeeId,
            department: t.department,
            role: "TEACHER" as const,
          })),
        },
      });
    }

    if (view === "issues") {
      const borrowerUserId = req.nextUrl.searchParams.get("borrowerUserId") || undefined;
      const status = req.nextUrl.searchParams.get("status") || undefined;
      const overdueOnly = req.nextUrl.searchParams.get("overdueOnly") === "true";
      const issues = await getIssuedBooks(institutionId, {
        borrowerUserId,
        status,
        overdueOnly,
      });
      return NextResponse.json({ success: true, data: issues });
    }

    // Default: Books catalog with copies
    const search = req.nextUrl.searchParams.get("search") || undefined;
    const category = req.nextUrl.searchParams.get("category") || undefined;
    const availableOnly = req.nextUrl.searchParams.get("available") === "true";

    const books = await getLibraryBooks(institutionId, {
      search,
      category,
      availableOnly,
      divisionId,
      includeCopies: true,
    });
    return NextResponse.json({ success: true, data: books });
  } catch (error) {
    return handleLibraryError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.LIBRARY_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "ISSUE_BOOK") {
      if ((!body.bookId && !body.copyId && !body.scanCode) || !body.borrowerUserId || !body.borrowerName) {
        return NextResponse.json(
          {
            success: false,
            error: "Book (or scan code), borrower user ID, and borrower name are required.",
          },
          { status: 400 }
        );
      }

      const issue = await issueBook(institutionId, {
        bookId: body.bookId,
        copyId: body.copyId,
        scanCode: body.scanCode,
        borrowerUserId: body.borrowerUserId,
        borrowerRole: body.borrowerRole || "STUDENT",
        borrowerName: body.borrowerName,
        borrowerIdentifier: body.borrowerIdentifier,
        dueDateDays: body.dueDateDays ? parseInt(body.dueDateDays, 10) : undefined,
        actorUserId: userId,
        remarks: body.remarks,
      });

      return NextResponse.json({
        success: true,
        message: `Book '${issue.bookTitle}'${issue.accessionNumber ? ` (${issue.accessionNumber})` : ""} issued to ${issue.borrowerName}. Due on ${issue.dueDate.slice(0, 10)}.`,
        data: issue,
      });
    }

    if (body.type === "ADD_COPIES") {
      if (!body.bookId) {
        return NextResponse.json(
          { success: false, error: "Book ID is required." },
          { status: 400 }
        );
      }
      const copies = await addBookCopies(
        institutionId,
        body.bookId,
        {
          count: body.count ? parseInt(body.count, 10) : 1,
          accessionPrefix: body.accessionPrefix,
          rackLocation: body.rackLocation,
          copies: Array.isArray(body.copies) ? body.copies : undefined,
        },
        userId
      );
      return NextResponse.json({
        success: true,
        message: `Added ${copies.length} copy/copies with accession numbers.`,
        data: copies,
      });
    }

    if (body.type === "RESERVE_BOOK") {
      if (!body.bookId || !body.requesterUserId || !body.requesterName) {
        return NextResponse.json(
          { success: false, error: "Book ID, requester user ID, and name are required." },
          { status: 400 }
        );
      }
      const reservation = await createReservation(institutionId, {
        bookId: body.bookId,
        requesterUserId: body.requesterUserId,
        requesterRole: body.requesterRole || "STUDENT",
        requesterName: body.requesterName,
        requesterIdentifier: body.requesterIdentifier,
        notes: body.notes,
      });
      return NextResponse.json({
        success: true,
        message: `Reservation created (${reservation.status}).`,
        data: reservation,
      });
    }

    // Default: Add Book to inventory
    if (!body.title || !body.isbn || !body.author) {
      return NextResponse.json(
        { success: false, error: "Book title, ISBN, and author are required." },
        { status: 400 }
      );
    }

    const newBook = await addLibraryBook(
      institutionId,
      {
        title: body.title,
        isbn: body.isbn,
        author: body.author,
        category: body.category || "General",
        publisher: body.publisher,
        edition: body.edition,
        publicationYear: body.publicationYear ? parseInt(body.publicationYear, 10) : null,
        language: body.language,
        callNumber: body.callNumber,
        price: body.price !== undefined && body.price !== "" ? Number(body.price) : null,
        totalCopies: body.totalCopies ? parseInt(body.totalCopies, 10) : 1,
        shelfLocation: body.shelfLocation,
        description: body.description,
        divisionId: body.divisionId || null,
        accessionPrefix: body.accessionPrefix,
        copies: Array.isArray(body.copies) ? body.copies : undefined,
      },
      userId
    );

    return NextResponse.json({
      success: true,
      message: `Book '${newBook.title}' added to inventory (${newBook.totalCopies} copies).`,
      data: newBook,
    });
  } catch (error) {
    return handleLibraryError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.LIBRARY_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "RETURN_BOOK") {
      if (!body.issueId) {
        return NextResponse.json(
          { success: false, error: "Issue ID is required to return a book." },
          { status: 400 }
        );
      }

      const returned = await returnBook(institutionId, {
        issueId: body.issueId,
        actorUserId: userId,
        remarks: body.remarks,
        conditionOnReturn: body.conditionOnReturn,
        fineWaived: Boolean(body.fineWaived),
      });

      return NextResponse.json({
        success: true,
        message: `Book '${returned.bookTitle}' marked ${returned.status}. Fine assessed: ₹${returned.fineAmount}.`,
        data: returned,
      });
    }

    if (body.type === "RENEW_BOOK") {
      if (!body.issueId) {
        return NextResponse.json(
          { success: false, error: "Issue ID is required to renew a loan." },
          { status: 400 }
        );
      }
      const renewed = await renewBookIssue(institutionId, {
        issueId: body.issueId,
        actorUserId: userId,
        remarks: body.remarks,
      });
      return NextResponse.json({
        success: true,
        message: `Renewed '${renewed.bookTitle}' until ${renewed.dueDate.slice(0, 10)}.`,
        data: renewed,
      });
    }

    if (body.type === "MARK_LOST_OR_DAMAGED") {
      if (!body.condition || !["LOST", "DAMAGED"].includes(String(body.condition).toUpperCase())) {
        return NextResponse.json(
          { success: false, error: "Condition must be LOST or DAMAGED." },
          { status: 400 }
        );
      }
      const updated = await markBookLostOrDamaged(institutionId, {
        issueId: body.issueId,
        copyId: body.copyId,
        condition: String(body.condition).toUpperCase() as "LOST" | "DAMAGED",
        reason: body.reason,
        customFineAmount:
          body.customFineAmount !== undefined && body.customFineAmount !== ""
            ? Number(body.customFineAmount)
            : undefined,
        actorUserId: userId,
      });
      return NextResponse.json({
        success: true,
        message: `Marked as ${body.condition}.`,
        data: updated,
      });
    }

    if (body.type === "SETTLE_FINE") {
      if (!body.issueId) {
        return NextResponse.json(
          { success: false, error: "Issue ID is required." },
          { status: 400 }
        );
      }
      const action = body.action === "WAIVED" ? "WAIVED" : "PAID";
      const settled = await settleIssueFine(institutionId, body.issueId, action, userId);
      return NextResponse.json({
        success: true,
        message: `Fine marked as ${action}.`,
        data: settled,
      });
    }

    if (body.type === "CANCEL_RESERVATION") {
      if (!body.reservationId) {
        return NextResponse.json(
          { success: false, error: "Reservation ID is required." },
          { status: 400 }
        );
      }
      const cancelled = await cancelReservation(institutionId, body.reservationId, userId, true);
      return NextResponse.json({
        success: true,
        message: "Reservation cancelled.",
        data: cancelled,
      });
    }

    if (body.type === "UPDATE_POLICY") {
      const policy = await upsertLibraryPolicy(institutionId, body, userId);
      return NextResponse.json({
        success: true,
        message: "Library policy updated.",
        data: policy,
      });
    }

    // Default: Update book details
    if (!body.id) {
      return NextResponse.json({ success: false, error: "Book ID is required." }, { status: 400 });
    }

    const updated = await updateLibraryBook(institutionId, body.id, body, userId);
    return NextResponse.json({
      success: true,
      message: "Book details updated.",
      data: updated,
    });
  } catch (error) {
    return handleLibraryError(error);
  }
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.LIBRARY_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "Book ID is required." }, { status: 400 });
    }

    await archiveLibraryBook(institutionId, id, userId);
    return NextResponse.json({ success: true, message: "Book archived from active catalog." });
  } catch (error) {
    return handleLibraryError(error);
  }
}
