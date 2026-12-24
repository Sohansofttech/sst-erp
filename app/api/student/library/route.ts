import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import {
  getLibraryBooks,
  getIssuedBooks,
  getReservations,
  getLibraryPolicy,
  createReservation,
  cancelReservation,
  renewBookIssue,
  getLegacyLibraryBooks,
  getLegacyIssuedBooks,
} from "@/lib/services/library.service";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import db from "@/lib/db";

async function resolveMemberIdentity(session: Awaited<ReturnType<typeof requireAuth>>) {
  let targetUserId = session.userId;
  let identifier: string | undefined;
  let requesterRole: "STUDENT" | "TEACHER" | "STAFF" | "ADMIN" = "STUDENT";

  const roleUpper = (session.role || "").toUpperCase();
  if (roleUpper === "STUDENT") {
    requesterRole = "STUDENT";
    if (session.studentId) {
      const student = await db.student.findUnique({
        where: { id: session.studentId },
        select: { userId: true, rollNumber: true, admissionNumber: true },
      });
      targetUserId = student?.userId || session.userId;
      identifier = student?.rollNumber || student?.admissionNumber || undefined;
    }
  } else if (roleUpper === "TEACHER") {
    requesterRole = "TEACHER";
    const teacher = await db.teacher.findFirst({
      where: { institutionId: session.institutionId, userId: session.userId },
      select: { employeeId: true },
    });
    identifier = teacher?.employeeId || undefined;
  } else {
    requesterRole = "ADMIN";
  }

  return { targetUserId, identifier, requesterRole };
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const isSchool = await isSchoolInstitutionId(session.institutionId);
    const view = req.nextUrl.searchParams.get("view") || "catalog";
    const roleUpper = (session.role || "").toUpperCase();

    if (isSchool && (roleUpper === "TEACHER" || roleUpper === "HOD")) {
      return NextResponse.json(
        { success: false, error: "Library is not accessible from the School Teacher Portal." },
        { status: 403 }
      );
    }

    if (!isSchool && view === "reservations") {
      return NextResponse.json(
        { success: false, error: "Library reservations are only available for School institutions." },
        { status: 403 }
      );
    }

    if (view === "my-books" || view === "summary" || view === "reservations") {
      const targetUserIds = new Set<string>([session.userId]);

      if (roleUpper === "PARENT" || roleUpper === "GUARDIAN") {
        const requestedStudentId =
          req.nextUrl.searchParams.get("studentId") ||
          req.nextUrl.searchParams.get("childId") ||
          session.activeChildId;

        if (!requestedStudentId) {
          return NextResponse.json(
            {
              success: false,
              error: "Target childId or studentId is required for parent library query.",
            },
            { status: 400 }
          );
        }

        // FIND-04: Authorize parent-child linkage and institution boundaries
        const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

        const student = await db.student.findUnique({
          where: { id: studentId },
          select: { userId: true, id: true },
        });

        if (!student) {
          return NextResponse.json({ success: false, error: "Student not found." }, { status: 404 });
        }

        targetUserIds.clear();
        targetUserIds.add(student.id);
        if (student.userId) targetUserIds.add(student.userId);
      } else if (roleUpper === "STUDENT") {
        if (session.studentId) {
          targetUserIds.add(session.studentId);
          const student = await db.student.findUnique({
            where: { id: session.studentId },
            select: { userId: true },
          });
          if (student?.userId) targetUserIds.add(student.userId);
        }
      } else if (!["ADMIN", "SUPER_ADMIN", "TEACHER", "INSTITUTION_ADMIN"].includes(roleUpper)) {
        return NextResponse.json(
          { success: false, error: "Unauthorized role for library borrowing history." },
          { status: 403 }
        );
      }

      const idList = Array.from(targetUserIds);
      if (!isSchool) {
        const legacyIssues = await getLegacyIssuedBooks(session.institutionId, {
          borrowerUserId: idList[0],
        });
        const now = new Date();
        const mapped = legacyIssues.map((i) => ({
          id: i.id,
          bookTitle: i.bookTitle,
          isbn: i.isbn,
          issueDate: i.issueDate,
          dueDate: i.dueDate,
          returnDate: i.returnDate,
          status: i.status,
          isOverdue: i.status === "ISSUED" && new Date(i.dueDate) < now,
          fineAmount: i.fineAmount,
          remarks: i.remarks,
        }));
        const activeIssues = mapped.filter((b) => b.status === "ISSUED");
        const history = mapped.filter((b) => b.status === "RETURNED");

        if (view === "summary") {
          const search = req.nextUrl.searchParams.get("search") || undefined;
          const category = req.nextUrl.searchParams.get("category") || undefined;
          const availableOnly = req.nextUrl.searchParams.get("available") === "true";
          const books = await getLegacyLibraryBooks(session.institutionId, {
            search,
            category,
            availableOnly,
          });
          return NextResponse.json({
            success: true,
            data: {
              catalog: books.map((b) => ({
                id: b.id,
                title: b.title,
                isbn: b.isbn,
                author: b.author,
                category: b.category,
                publisher: b.publisher,
                edition: b.edition,
                availableCopies: b.availableCopies,
                isAvailable: b.availableCopies > 0,
                shelfLocation: b.shelfLocation,
                description: b.description,
              })),
              activeIssues,
              history,
            },
          });
        }

        return NextResponse.json({
          success: true,
          data: {
            activeIssues,
            history,
            totalBorrowed: mapped.length,
          },
        });
      }

      const [issues, reservations, policy] = await Promise.all([
        getIssuedBooks(session.institutionId, { borrowerUserIds: idList }),
        getReservations(session.institutionId, { requesterUserIds: idList }),
        getLibraryPolicy(session.institutionId),
      ]);

      const now = new Date();
      const mapped = issues.map((i) => ({
        id: i.id,
        bookId: i.bookId,
        copyId: i.copyId,
        accessionNumber: i.accessionNumber,
        bookTitle: i.bookTitle,
        isbn: i.isbn,
        issueDate: i.issueDate,
        dueDate: i.dueDate,
        returnDate: i.returnDate,
        renewalCount: i.renewalCount,
        maxRenewals: policy.maxRenewals,
        status: i.status,
        isOverdue: (i.status === "ISSUED" || i.status === "OVERDUE") && new Date(i.dueDate) < now,
        daysOverdue: i.daysOverdue || 0,
        fineAmount: i.fineAmount,
        estimatedFine: i.estimatedFine ?? i.fineAmount,
        finePaid: i.finePaid,
        fineWaived: i.fineWaived,
        remarks: i.remarks,
      }));

      const activeIssues = mapped.filter(
        (b) => b.status === "ISSUED" || b.status === "OVERDUE"
      );
      const history = mapped.filter(
        (b) => b.status !== "ISSUED" && b.status !== "OVERDUE"
      );

      if (view === "reservations") {
        return NextResponse.json({
          success: true,
          data: { reservations, policy },
        });
      }

      if (view === "summary") {
        const search = req.nextUrl.searchParams.get("search") || undefined;
        const category = req.nextUrl.searchParams.get("category") || undefined;
        const availableOnly = req.nextUrl.searchParams.get("available") === "true";
        const books = await getLibraryBooks(session.institutionId, {
          search,
          category,
          availableOnly,
        });

        return NextResponse.json({
          success: true,
          data: {
            catalog: books.map((b) => ({
              id: b.id,
              title: b.title,
              isbn: b.isbn,
              author: b.author,
              category: b.category,
              publisher: b.publisher,
              edition: b.edition,
              callNumber: b.callNumber,
              totalCopies: b.totalCopies,
              availableCopies: b.availableCopies,
              isAvailable: b.availableCopies > 0,
              shelfLocation: b.shelfLocation,
              description: b.description,
            })),
            activeIssues,
            history,
            reservations,
            policy,
            borrowerLimit:
              roleUpper === "TEACHER" || roleUpper === "ADMIN" || roleUpper === "INSTITUTION_ADMIN"
                ? policy.staffMaxBooks
                : policy.studentMaxBooks,
          },
        });
      }

      return NextResponse.json({
        success: true,
        data: {
          activeIssues,
          history,
          reservations,
          policy,
          totalBorrowed: mapped.length,
        },
      });
    }

    // Default: Search library catalog
    const search = req.nextUrl.searchParams.get("search") || undefined;
    const category = req.nextUrl.searchParams.get("category") || undefined;
    const availableOnly = req.nextUrl.searchParams.get("available") === "true";

    const books = isSchool
      ? await getLibraryBooks(session.institutionId, {
          search,
          category,
          availableOnly,
        })
      : await getLegacyLibraryBooks(session.institutionId, {
          search,
          category,
          availableOnly,
        });

    return NextResponse.json({
      success: true,
      data: books.map((b) => ({
        id: b.id,
        title: b.title,
        isbn: b.isbn,
        author: b.author,
        category: b.category,
        publisher: b.publisher,
        edition: b.edition,
        ...(isSchool
          ? {
              callNumber: b.callNumber,
              totalCopies: b.totalCopies,
            }
          : {}),
        availableCopies: b.availableCopies,
        isAvailable: b.availableCopies > 0,
        shelfLocation: b.shelfLocation,
        description: b.description,
      })),
    });
  } catch (error: any) {
    const isForbidden = error.name === "ForbiddenError" || error.status === 403;
    const isUnauthorized = error.name === "UnauthorizedError" || error.status === 401;
    return NextResponse.json(
      { success: false, error: error.message || "Failed to query library." },
      { status: isForbidden ? 403 : isUnauthorized ? 401 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const isSchool = await isSchoolInstitutionId(session.institutionId);
    if (!isSchool) {
      return NextResponse.json(
        { success: false, error: "Self-service library reservations and renewals are only available for School institutions." },
        { status: 403 }
      );
    }
    const roleUpper = (session.role || "").toUpperCase();
    if (roleUpper === "TEACHER" || roleUpper === "HOD") {
      return NextResponse.json(
        { success: false, error: "Library is not accessible from the School Teacher Portal." },
        { status: 403 }
      );
    }
    if (!["STUDENT", "ADMIN", "INSTITUTION_ADMIN", "SUPER_ADMIN"].includes(roleUpper)) {
      return NextResponse.json(
        { success: false, error: "Only students and faculty can reserve or renew library books." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { targetUserId, identifier, requesterRole } = await resolveMemberIdentity(session);

    if (body.action === "RESERVE") {
      if (!body.bookId) {
        return NextResponse.json(
          { success: false, error: "Book ID is required to reserve a book." },
          { status: 400 }
        );
      }
      const reservation = await createReservation(session.institutionId, {
        bookId: body.bookId,
        requesterUserId: targetUserId,
        requesterRole,
        requesterName: session.fullName || session.email || "Library Member",
        requesterIdentifier: identifier,
        notes: body.notes,
        isSelfService: true,
      });
      return NextResponse.json({
        success: true,
        message:
          reservation.status === "READY"
            ? `Book reserved and held for pickup (${reservation.accessionNumber || "copy assigned"}).`
            : `Added to reservation queue at position #${reservation.queuePosition}.`,
        data: reservation,
      });
    }

    if (body.action === "CANCEL_RESERVATION") {
      if (!body.reservationId) {
        return NextResponse.json(
          { success: false, error: "Reservation ID is required." },
          { status: 400 }
        );
      }
      const cancelled = await cancelReservation(
        session.institutionId,
        body.reservationId,
        targetUserId,
        false
      );
      return NextResponse.json({
        success: true,
        message: "Reservation cancelled.",
        data: cancelled,
      });
    }

    if (body.action === "RENEW") {
      if (!body.issueId) {
        return NextResponse.json(
          { success: false, error: "Issue ID is required to renew." },
          { status: 400 }
        );
      }
      const renewed = await renewBookIssue(session.institutionId, {
        issueId: body.issueId,
        actorUserId: targetUserId,
        isSelfService: true,
      });
      return NextResponse.json({
        success: true,
        message: `Loan renewed until ${renewed.dueDate.slice(0, 10)}.`,
        data: renewed,
      });
    }

    return NextResponse.json(
      { success: false, error: "Unsupported library action." },
      { status: 400 }
    );
  } catch (error: any) {
    const isForbidden = error.name === "ForbiddenError" || error.status === 403;
    const isUnauthorized = error.name === "UnauthorizedError" || error.status === 401;
    return NextResponse.json(
      { success: false, error: error.message || "Library action failed." },
      { status: isForbidden ? 403 : isUnauthorized ? 401 : 400 }
    );
  }
}
