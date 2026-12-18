import crypto from "crypto";
import { db } from "../db";

export interface LibraryPolicyDTO {
  id?: string;
  institutionId: string;
  divisionId?: string | null;
  studentMaxBooks: number;
  studentLoanDays: number;
  staffMaxBooks: number;
  staffLoanDays: number;
  maxRenewals: number;
  renewalDays: number;
  dailyOverdueFine: number;
  graceDays: number;
  lostBookFineMultiplier: number;
  lostBookProcessingFee: number;
  reservationExpiryHours: number;
  allowSelfReservation: boolean;
}

export interface LibraryBookCopyDTO {
  id: string;
  institutionId: string;
  bookId: string;
  accessionNumber: string;
  barcode?: string | null;
  qrCode?: string | null;
  condition: string;
  status: string;
  rackLocation?: string | null;
  acquiredAt?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface LibraryBook {
  id: string;
  institutionId: string;
  divisionId?: string | null;
  title: string;
  isbn: string;
  author: string;
  category: string;
  publisher?: string;
  edition?: string;
  publicationYear?: number | null;
  language?: string | null;
  callNumber?: string | null;
  price?: number | null;
  totalCopies: number;
  availableCopies: number;
  shelfLocation?: string;
  description?: string;
  status: "ACTIVE" | "ARCHIVED";
  createdAt: string;
  copies?: LibraryBookCopyDTO[];
}

export interface BookIssueRecord {
  id: string;
  institutionId: string;
  bookId: string;
  copyId?: string | null;
  accessionNumber?: string | null;
  barcode?: string | null;
  bookTitle: string;
  isbn: string;
  borrowerUserId: string;
  borrowerName: string;
  borrowerRole: "STUDENT" | "TEACHER" | "STAFF";
  borrowerIdentifier?: string;
  issueDate: string;
  dueDate: string;
  returnDate?: string;
  renewalCount: number;
  lastRenewedAt?: string | null;
  status: "ISSUED" | "RETURNED" | "OVERDUE" | "LOST" | "DAMAGED";
  fineAmount: number;
  estimatedFine?: number;
  isOverdue?: boolean;
  daysOverdue?: number;
  finePaid?: boolean;
  fineWaived?: boolean;
  conditionOnReturn?: string | null;
  lostOrDamagedReason?: string | null;
  issuedByUserId?: string;
  returnedByUserId?: string;
  remarks?: string;
}

export interface LibraryReservationDTO {
  id: string;
  institutionId: string;
  bookId: string;
  copyId?: string | null;
  accessionNumber?: string | null;
  bookTitle: string;
  isbn: string;
  author: string;
  requesterUserId: string;
  requesterRole: string;
  requesterName: string;
  requesterIdentifier?: string | null;
  status: "PENDING" | "READY" | "FULFILLED" | "CANCELLED" | "EXPIRED";
  queuePosition: number;
  reservedAt: string;
  expiresAt?: string | null;
  fulfilledAt?: string | null;
  cancelledAt?: string | null;
  notes?: string | null;
}

const DEFAULT_POLICY: Omit<LibraryPolicyDTO, "institutionId"> = {
  divisionId: null,
  studentMaxBooks: 3,
  studentLoanDays: 14,
  staffMaxBooks: 5,
  staffLoanDays: 30,
  maxRenewals: 2,
  renewalDays: 7,
  dailyOverdueFine: 5,
  graceDays: 0,
  lostBookFineMultiplier: 1,
  lostBookProcessingFee: 100,
  reservationExpiryHours: 48,
  allowSelfReservation: true,
};

function toNum(v: unknown, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

function buildCopyCodes(
  institutionId: string,
  isbn: string,
  index: number,
  accessionPrefix?: string
): { accessionNumber: string; barcode: string; qrCode: string } {
  const prefix = (accessionPrefix || isbn.replace(/[^A-Za-z0-9]/g, "").slice(-6) || "BK")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "");
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  const seq = String(index).padStart(3, "0");
  const accessionNumber = `ACC-${prefix}-${seq}-${suffix}`;
  const barcode = `LIB${accessionNumber.replace(/[^A-Z0-9]/g, "")}`;
  const qrCode = `SST-LIB:${institutionId.slice(0, 8)}:${accessionNumber}`;
  return { accessionNumber, barcode, qrCode };
}

function mapPolicyRow(institutionId: string, row: any | null): LibraryPolicyDTO {
  if (!row) {
    return { institutionId, ...DEFAULT_POLICY };
  }
  return {
    id: row.id,
    institutionId: row.institutionId,
    divisionId: row.divisionId ?? null,
    studentMaxBooks: Number(row.studentMaxBooks ?? DEFAULT_POLICY.studentMaxBooks),
    studentLoanDays: Number(row.studentLoanDays ?? DEFAULT_POLICY.studentLoanDays),
    staffMaxBooks: Number(row.staffMaxBooks ?? DEFAULT_POLICY.staffMaxBooks),
    staffLoanDays: Number(row.staffLoanDays ?? DEFAULT_POLICY.staffLoanDays),
    maxRenewals: Number(row.maxRenewals ?? DEFAULT_POLICY.maxRenewals),
    renewalDays: Number(row.renewalDays ?? DEFAULT_POLICY.renewalDays),
    dailyOverdueFine: toNum(row.dailyOverdueFine, DEFAULT_POLICY.dailyOverdueFine),
    graceDays: Number(row.graceDays ?? DEFAULT_POLICY.graceDays),
    lostBookFineMultiplier: toNum(row.lostBookFineMultiplier, DEFAULT_POLICY.lostBookFineMultiplier),
    lostBookProcessingFee: toNum(row.lostBookProcessingFee, DEFAULT_POLICY.lostBookProcessingFee),
    reservationExpiryHours: Number(
      row.reservationExpiryHours ?? DEFAULT_POLICY.reservationExpiryHours
    ),
    allowSelfReservation:
      row.allowSelfReservation !== undefined
        ? Boolean(row.allowSelfReservation)
        : DEFAULT_POLICY.allowSelfReservation,
  };
}

function mapCopyRow(c: any): LibraryBookCopyDTO {
  return {
    id: c.id,
    institutionId: c.institutionId,
    bookId: c.bookId,
    accessionNumber: c.accessionNumber,
    barcode: c.barcode ?? null,
    qrCode: c.qrCode ?? null,
    condition: c.condition || "GOOD",
    status: c.status || "AVAILABLE",
    rackLocation: c.rackLocation ?? null,
    acquiredAt: c.acquiredAt ? new Date(c.acquiredAt).toISOString().slice(0, 10) : null,
    notes: c.notes ?? null,
    createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
  };
}

function mapBookRow(b: any): LibraryBook {
  return {
    id: b.id,
    institutionId: b.institutionId,
    divisionId: b.divisionId ?? null,
    title: b.title,
    isbn: b.isbn,
    author: b.author,
    category: b.category || "General",
    publisher: b.publisher ?? undefined,
    edition: b.edition ?? undefined,
    publicationYear: b.publicationYear ?? null,
    language: b.language ?? null,
    callNumber: b.callNumber ?? null,
    price: b.price !== null && b.price !== undefined ? toNum(b.price) : null,
    totalCopies: Number(b.totalCopies ?? 0),
    availableCopies: Number(b.availableCopies ?? 0),
    shelfLocation: b.shelfLocation ?? undefined,
    description: b.description ?? undefined,
    status: b.status === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
    createdAt: b.createdAt ? new Date(b.createdAt).toISOString() : new Date().toISOString(),
    ...(Array.isArray(b.copies) ? { copies: b.copies.map(mapCopyRow) } : {}),
  };
}

export function computeOverdueFine(
  dueDate: Date,
  asOfDate: Date,
  policy: Pick<LibraryPolicyDTO, "dailyOverdueFine" | "graceDays">
): { daysOverdue: number; fineAmount: number } {
  if (asOfDate.getTime() <= dueDate.getTime()) {
    return { daysOverdue: 0, fineAmount: 0 };
  }
  const daysOverdue = Math.ceil(
    (asOfDate.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (daysOverdue <= Math.max(0, policy.graceDays)) {
    return { daysOverdue, fineAmount: 0 };
  }
  const billableDays = daysOverdue - Math.max(0, policy.graceDays);
  return {
    daysOverdue,
    fineAmount: roundMoney(billableDays * Math.max(0, policy.dailyOverdueFine)),
  };
}

function mapIssueRow(
  r: any,
  policy: Pick<LibraryPolicyDTO, "dailyOverdueFine" | "graceDays"> = DEFAULT_POLICY
): BookIssueRecord {
  const now = new Date();
  const dueDate = new Date(r.dueDate);
  const active = r.status === "ISSUED" || r.status === "OVERDUE";
  const { daysOverdue, fineAmount: estimatedFine } = active
    ? computeOverdueFine(dueDate, now, policy)
    : { daysOverdue: 0, fineAmount: toNum(r.fineAmount, 0) };

  const storedFine = toNum(r.fineAmount, 0);
  const isOverdue = active && dueDate.getTime() < now.getTime();
  const effectiveStatus =
    isOverdue && r.status === "ISSUED"
      ? "OVERDUE"
      : ((r.status as BookIssueRecord["status"]) || "ISSUED");

  return {
    id: r.id,
    institutionId: r.institutionId,
    bookId: r.bookId,
    copyId: r.copyId ?? null,
    accessionNumber: r.copy?.accessionNumber ?? null,
    barcode: r.copy?.barcode ?? null,
    bookTitle: r.book?.title || "Library Book",
    isbn: r.book?.isbn || "",
    borrowerUserId: r.borrowerUserId,
    borrowerName: r.borrowerName,
    borrowerRole: (r.borrowerRole as BookIssueRecord["borrowerRole"]) || "STUDENT",
    borrowerIdentifier: r.borrowerIdentifier ?? undefined,
    issueDate: new Date(r.issueDate).toISOString(),
    dueDate: dueDate.toISOString(),
    returnDate: r.returnDate ? new Date(r.returnDate).toISOString() : undefined,
    renewalCount: Number(r.renewalCount ?? 0),
    lastRenewedAt: r.lastRenewedAt ? new Date(r.lastRenewedAt).toISOString() : null,
    status: effectiveStatus,
    fineAmount: active ? storedFine : storedFine,
    estimatedFine: active ? estimatedFine : storedFine,
    isOverdue,
    daysOverdue,
    finePaid: Boolean(r.finePaid),
    fineWaived: Boolean(r.fineWaived),
    conditionOnReturn: r.conditionOnReturn ?? null,
    lostOrDamagedReason: r.lostOrDamagedReason ?? null,
    issuedByUserId: r.issuedByUserId ?? undefined,
    returnedByUserId: r.returnedByUserId ?? undefined,
    remarks: r.remarks ?? undefined,
  };
}

function mapReservationRow(r: any): LibraryReservationDTO {
  return {
    id: r.id,
    institutionId: r.institutionId,
    bookId: r.bookId,
    copyId: r.copyId ?? null,
    accessionNumber: r.copy?.accessionNumber ?? null,
    bookTitle: r.book?.title || "Library Book",
    isbn: r.book?.isbn || "",
    author: r.book?.author || "",
    requesterUserId: r.requesterUserId,
    requesterRole: r.requesterRole,
    requesterName: r.requesterName,
    requesterIdentifier: r.requesterIdentifier ?? null,
    status: r.status,
    queuePosition: Number(r.queuePosition ?? 1),
    reservedAt: new Date(r.reservedAt).toISOString(),
    expiresAt: r.expiresAt ? new Date(r.expiresAt).toISOString() : null,
    fulfilledAt: r.fulfilledAt ? new Date(r.fulfilledAt).toISOString() : null,
    cancelledAt: r.cancelledAt ? new Date(r.cancelledAt).toISOString() : null,
    notes: r.notes ?? null,
  };
}

async function writeLibraryAudit(
  institutionId: string,
  actorUserId: string | undefined,
  action: string,
  entityType: string,
  entityId: string,
  payload: Record<string, unknown>
) {
  try {
    if (typeof (db as any).$executeRawUnsafe !== "function") return;
    await (db as any).$executeRawUnsafe(
      `INSERT INTO audit_logs ("id", "institutionId", "actorUserId", "action", "entityType", "entityId", "newValuesJson", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      crypto.randomUUID(),
      institutionId,
      actorUserId || null,
      action,
      entityType,
      entityId,
      JSON.stringify(payload)
    );
  } catch {
    // Non-blocking audit log fallback
  }
}

async function resolvePolicyTx(
  tx: any,
  institutionId: string,
  divisionId?: string | null
): Promise<LibraryPolicyDTO> {
  if (!tx.libraryPolicy || typeof tx.libraryPolicy.findFirst !== "function") {
    return { institutionId, ...DEFAULT_POLICY };
  }
  if (divisionId) {
    const divPolicy = await tx.libraryPolicy.findFirst({
      where: { institutionId, divisionId },
    });
    if (divPolicy) return mapPolicyRow(institutionId, divPolicy);
  }
  const defaultPolicy = await tx.libraryPolicy.findFirst({
    where: { institutionId, divisionId: null },
  });
  return mapPolicyRow(institutionId, defaultPolicy);
}

/**
 * Get institution library policy (or default policy values if unconfigured)
 */
export async function getLibraryPolicy(
  institutionId: string,
  divisionId?: string | null
): Promise<LibraryPolicyDTO> {
  return resolvePolicyTx(db, institutionId, divisionId);
}

/**
 * Create or update institution / division library policy
 */
export async function upsertLibraryPolicy(
  institutionId: string,
  data: Partial<LibraryPolicyDTO>,
  actorUserId?: string
): Promise<LibraryPolicyDTO> {
  const divisionId = data.divisionId || null;

  const saved = await db.$transaction(async (tx: any) => {
    const existing = await tx.libraryPolicy.findFirst({
      where: { institutionId, divisionId },
    });

    const payload = {
      studentMaxBooks: Math.max(1, Math.min(20, Number(data.studentMaxBooks ?? existing?.studentMaxBooks ?? DEFAULT_POLICY.studentMaxBooks))),
      studentLoanDays: Math.max(1, Math.min(180, Number(data.studentLoanDays ?? existing?.studentLoanDays ?? DEFAULT_POLICY.studentLoanDays))),
      staffMaxBooks: Math.max(1, Math.min(30, Number(data.staffMaxBooks ?? existing?.staffMaxBooks ?? DEFAULT_POLICY.staffMaxBooks))),
      staffLoanDays: Math.max(1, Math.min(365, Number(data.staffLoanDays ?? existing?.staffLoanDays ?? DEFAULT_POLICY.staffLoanDays))),
      maxRenewals: Math.max(0, Math.min(10, Number(data.maxRenewals ?? existing?.maxRenewals ?? DEFAULT_POLICY.maxRenewals))),
      renewalDays: Math.max(1, Math.min(90, Number(data.renewalDays ?? existing?.renewalDays ?? DEFAULT_POLICY.renewalDays))),
      dailyOverdueFine: Math.max(0, toNum(data.dailyOverdueFine ?? existing?.dailyOverdueFine, DEFAULT_POLICY.dailyOverdueFine)),
      graceDays: Math.max(0, Math.min(30, Number(data.graceDays ?? existing?.graceDays ?? DEFAULT_POLICY.graceDays))),
      lostBookFineMultiplier: Math.max(0, Math.min(5, toNum(data.lostBookFineMultiplier ?? existing?.lostBookFineMultiplier, DEFAULT_POLICY.lostBookFineMultiplier))),
      lostBookProcessingFee: Math.max(0, toNum(data.lostBookProcessingFee ?? existing?.lostBookProcessingFee, DEFAULT_POLICY.lostBookProcessingFee)),
      reservationExpiryHours: Math.max(1, Math.min(336, Number(data.reservationExpiryHours ?? existing?.reservationExpiryHours ?? DEFAULT_POLICY.reservationExpiryHours))),
      allowSelfReservation:
        data.allowSelfReservation !== undefined
          ? Boolean(data.allowSelfReservation)
          : existing
            ? Boolean(existing.allowSelfReservation)
            : DEFAULT_POLICY.allowSelfReservation,
    };

    if (existing) {
      return tx.libraryPolicy.update({
        where: { id: existing.id },
        data: payload,
      });
    }
    return tx.libraryPolicy.create({
      data: {
        institutionId,
        divisionId,
        ...payload,
      },
    });
  });

  await writeLibraryAudit(institutionId, actorUserId, "LIBRARY_POLICY_UPDATED", "LIBRARY_POLICY", saved.id, {
    divisionId,
    studentMaxBooks: saved.studentMaxBooks,
    staffMaxBooks: saved.staffMaxBooks,
    dailyOverdueFine: Number(saved.dailyOverdueFine),
  });

  return mapPolicyRow(institutionId, saved);
}

/**
 * 1. Fetch library books catalog scoped strictly to institution
 */
export async function getLibraryBooks(
  institutionId: string,
  filters?: {
    search?: string;
    category?: string;
    availableOnly?: boolean;
    divisionId?: string;
    includeArchived?: boolean;
    includeCopies?: boolean;
  }
): Promise<LibraryBook[]> {
  const andClauses: any[] = [];
  if (filters?.divisionId) {
    andClauses.push({ OR: [{ divisionId: filters.divisionId }, { divisionId: null }] });
  }
  const where: any = {
    institutionId,
    ...(filters?.includeArchived ? {} : { status: "ACTIVE" }),
    ...(andClauses.length > 0 ? { AND: andClauses } : {}),
    ...(filters?.availableOnly ? { availableCopies: { gt: 0 } } : {}),
  };

  if (filters?.category && filters.category !== "ALL") {
    where.category = { equals: filters.category, mode: "insensitive" };
  }

  if (filters?.search && filters.search.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { author: { contains: q, mode: "insensitive" } },
      { isbn: { contains: q, mode: "insensitive" } },
      { category: { contains: q, mode: "insensitive" } },
      { callNumber: { contains: q, mode: "insensitive" } },
      {
        copies: {
          some: {
            OR: [
              { accessionNumber: { contains: q, mode: "insensitive" } },
              { barcode: { contains: q, mode: "insensitive" } },
              { qrCode: { contains: q, mode: "insensitive" } },
            ],
          },
        },
      },
    ];
  }

  const records = await db.libraryBook.findMany({
    where,
    include: {
      copies: filters?.includeCopies
        ? { orderBy: { accessionNumber: "asc" } }
        : {
            select: {
              id: true,
              institutionId: true,
              bookId: true,
              accessionNumber: true,
              barcode: true,
              qrCode: true,
              condition: true,
              status: true,
              rackLocation: true,
              createdAt: true,
            },
            orderBy: { accessionNumber: "asc" },
          },
    },
    orderBy: { createdAt: "desc" },
    take: 250,
  });

  return records.map(mapBookRow);
}

/**
 * Fetch physical copies (accession numbers, barcodes, QR codes) for a book
 */
export async function getBookCopies(
  institutionId: string,
  bookId: string
): Promise<LibraryBookCopyDTO[]> {
  const copies = await db.libraryBookCopy.findMany({
    where: { institutionId, bookId },
    orderBy: { accessionNumber: "asc" },
  });
  return copies.map(mapCopyRow);
}

/**
 * Scan/lookup a physical copy by accessionNumber, barcode, or qrCode within institution
 */
export async function lookupCopyByCode(institutionId: string, code: string) {
  const trimmed = code.trim();
  if (!trimmed) {
    throw new Error("Scan code or accession number is required.");
  }

  const copy = await db.libraryBookCopy.findFirst({
    where: {
      institutionId,
      OR: [
        { accessionNumber: { equals: trimmed, mode: "insensitive" } },
        { barcode: { equals: trimmed, mode: "insensitive" } },
        { qrCode: { equals: trimmed, mode: "insensitive" } },
      ],
    },
    include: {
      book: true,
      issues: {
        where: { institutionId, status: { in: ["ISSUED", "OVERDUE"] } },
        orderBy: { issueDate: "desc" },
        take: 1,
      },
    },
  });

  if (!copy) {
    return null;
  }

  const policy = await getLibraryPolicy(institutionId, copy.book?.divisionId);
  const activeIssue = copy.issues?.[0]
    ? mapIssueRow({ ...copy.issues[0], book: copy.book, copy }, policy)
    : null;

  return {
    copy: mapCopyRow(copy),
    book: mapBookRow(copy.book),
    activeIssue,
  };
}

/**
 * 2. Add a new book + physical copy records to the library inventory
 */
export async function addLibraryBook(
  institutionId: string,
  data: {
    title: string;
    isbn: string;
    author: string;
    category?: string;
    publisher?: string;
    edition?: string;
    publicationYear?: number | null;
    language?: string;
    callNumber?: string;
    price?: number | null;
    totalCopies?: number;
    shelfLocation?: string;
    description?: string;
    divisionId?: string | null;
    accessionPrefix?: string;
    copies?: Array<{
      accessionNumber?: string;
      barcode?: string;
      qrCode?: string;
      rackLocation?: string;
      condition?: string;
    }>;
  },
  actorUserId?: string
): Promise<LibraryBook> {
  if (!data.title?.trim() || !data.isbn?.trim() || !data.author?.trim()) {
    throw new Error("Book title, ISBN, and author are mandatory.");
  }

  const isbn = data.isbn.trim();
  const duplicate = await db.libraryBook.findFirst({
    where: {
      institutionId,
      isbn: { equals: isbn, mode: "insensitive" },
    },
  });
  if (duplicate) {
    throw new Error(
      `A book with ISBN '${isbn}' already exists in your library inventory ('${duplicate.title}').`
    );
  }

  const explicitCopies = Array.isArray(data.copies) && data.copies.length > 0 ? data.copies : null;
  const totalCopies = explicitCopies
    ? explicitCopies.length
    : Math.max(1, Number(data.totalCopies || 1));

  const created = await db.$transaction(async (tx: any) => {
    const book = await tx.libraryBook.create({
      data: {
        institutionId,
        divisionId: data.divisionId || null,
        title: data.title.trim(),
        isbn,
        author: data.author.trim(),
        category: data.category?.trim() || "General",
        publisher: data.publisher?.trim() || null,
        edition: data.edition?.trim() || null,
        publicationYear: data.publicationYear ? Number(data.publicationYear) : null,
        language: data.language?.trim() || "English",
        callNumber: data.callNumber?.trim() || null,
        shelfLocation: data.shelfLocation?.trim() || "Main Stack",
        price:
          data.price !== undefined && data.price !== null && data.price !== ("" as any)
            ? Number(data.price)
            : null,
        description: data.description?.trim() || null,
        totalCopies,
        availableCopies: totalCopies,
        status: "ACTIVE",
        createdByUserId: actorUserId || null,
      },
    });

    const copyInputs = [];
    for (let i = 0; i < totalCopies; i += 1) {
      const custom = explicitCopies?.[i];
      const generated = buildCopyCodes(institutionId, isbn, i + 1, data.accessionPrefix);
      const accessionNumber = custom?.accessionNumber?.trim() || generated.accessionNumber;
      copyInputs.push({
        institutionId,
        bookId: book.id,
        accessionNumber,
        barcode: custom?.barcode?.trim() || generated.barcode,
        qrCode: custom?.qrCode?.trim() || generated.qrCode,
        condition: custom?.condition?.trim().toUpperCase() || "GOOD",
        status: "AVAILABLE",
        rackLocation: custom?.rackLocation?.trim() || data.shelfLocation?.trim() || "Main Stack",
      });
    }

    if (tx.libraryBookCopy?.createMany) {
      await tx.libraryBookCopy.createMany({ data: copyInputs });
    } else if (tx.libraryBookCopy?.create) {
      for (const ci of copyInputs) {
        await tx.libraryBookCopy.create({ data: ci });
      }
    }

    const withCopies = await tx.libraryBook.findFirst({
      where: { id: book.id, institutionId },
      include: { copies: { orderBy: { accessionNumber: "asc" } } },
    });

    return withCopies || book;
  });

  await writeLibraryAudit(institutionId, actorUserId, "LIBRARY_BOOK_ADDED", "BOOK", created.id, {
    title: created.title,
    isbn: created.isbn,
    totalCopies: created.totalCopies,
  });

  return mapBookRow(created);
}

/**
 * Add additional physical copies with accession numbers, barcodes, and QR codes to an existing book
 */
export async function addBookCopies(
  institutionId: string,
  bookId: string,
  input: {
    count?: number;
    accessionPrefix?: string;
    rackLocation?: string;
    copies?: Array<{
      accessionNumber?: string;
      barcode?: string;
      qrCode?: string;
      rackLocation?: string;
      condition?: string;
    }>;
  },
  actorUserId?: string
): Promise<LibraryBookCopyDTO[]> {
  const createdCopies = await db.$transaction(async (tx: any) => {
    const book = await tx.libraryBook.findFirst({
      where: { id: bookId, institutionId },
    });
    if (!book) {
      throw new Error("Library book not found or access denied.");
    }

    const existingCount = await tx.libraryBookCopy.count({
      where: { institutionId, bookId },
    });

    const explicit = Array.isArray(input.copies) && input.copies.length > 0 ? input.copies : null;
    const count = explicit ? explicit.length : Math.max(1, Math.min(50, Number(input.count || 1)));

    const rows = [];
    for (let i = 0; i < count; i += 1) {
      const custom = explicit?.[i];
      const generated = buildCopyCodes(
        institutionId,
        book.isbn,
        existingCount + i + 1,
        input.accessionPrefix
      );
      const copy = await tx.libraryBookCopy.create({
        data: {
          institutionId,
          bookId,
          accessionNumber: custom?.accessionNumber?.trim() || generated.accessionNumber,
          barcode: custom?.barcode?.trim() || generated.barcode,
          qrCode: custom?.qrCode?.trim() || generated.qrCode,
          condition: custom?.condition?.trim().toUpperCase() || "GOOD",
          status: "AVAILABLE",
          rackLocation:
            custom?.rackLocation?.trim() ||
            input.rackLocation?.trim() ||
            book.shelfLocation ||
            "Main Stack",
        },
      });
      rows.push(copy);
    }

    await tx.libraryBook.update({
      where: { id: bookId },
      data: {
        totalCopies: { increment: count },
        availableCopies: { increment: count },
      },
    });

    return rows;
  });

  await writeLibraryAudit(institutionId, actorUserId, "LIBRARY_COPIES_ADDED", "BOOK", bookId, {
    addedCount: createdCopies.length,
    accessionNumbers: createdCopies.map((c: any) => c.accessionNumber),
  });

  return createdCopies.map(mapCopyRow);
}

/**
 * 3. Update book details or inventory copies
 */
export async function updateLibraryBook(
  institutionId: string,
  bookId: string,
  data: Partial<LibraryBook>,
  actorUserId?: string
): Promise<LibraryBook> {
  const updated = await db.$transaction(async (tx: any) => {
    const existing = await tx.libraryBook.findFirst({
      where: { id: bookId, institutionId },
    });
    if (!existing) {
      throw new Error("Library book record not found or access denied.");
    }

    let nextTotal = existing.totalCopies;
    let nextAvailable = existing.availableCopies;

    if (data.totalCopies !== undefined) {
      const requestedTotal = Math.max(1, Number(data.totalCopies));
      const inUseCount = Math.max(0, existing.totalCopies - existing.availableCopies);
      if (requestedTotal < inUseCount) {
        throw new Error(
          `Cannot reduce total copies below ${inUseCount} because ${inUseCount} copies are currently issued, reserved, or damaged/lost.`
        );
      }
      const delta = requestedTotal - existing.totalCopies;
      nextTotal = requestedTotal;
      nextAvailable = Math.max(0, existing.availableCopies + delta);

      if (delta > 0) {
        const existingCopyCount = await tx.libraryBookCopy.count({
          where: { institutionId, bookId },
        });
        for (let i = 0; i < delta; i += 1) {
          const generated = buildCopyCodes(institutionId, data.isbn || existing.isbn, existingCopyCount + i + 1);
          await tx.libraryBookCopy.create({
            data: {
              institutionId,
              bookId,
              accessionNumber: generated.accessionNumber,
              barcode: generated.barcode,
              qrCode: generated.qrCode,
              condition: "GOOD",
              status: "AVAILABLE",
              rackLocation: data.shelfLocation ?? existing.shelfLocation ?? "Main Stack",
            },
          });
        }
      }
    }

    return tx.libraryBook.update({
      where: { id: bookId },
      data: {
        ...(data.title ? { title: data.title.trim() } : {}),
        ...(data.isbn ? { isbn: data.isbn.trim() } : {}),
        ...(data.author ? { author: data.author.trim() } : {}),
        ...(data.category ? { category: data.category.trim() } : {}),
        ...(data.publisher !== undefined ? { publisher: data.publisher || null } : {}),
        ...(data.edition !== undefined ? { edition: data.edition || null } : {}),
        ...(data.publicationYear !== undefined
          ? { publicationYear: data.publicationYear ? Number(data.publicationYear) : null }
          : {}),
        ...(data.language !== undefined ? { language: data.language || null } : {}),
        ...(data.callNumber !== undefined ? { callNumber: data.callNumber || null } : {}),
        ...(data.price !== undefined
          ? { price: data.price !== null ? Number(data.price) : null }
          : {}),
        ...(data.shelfLocation !== undefined ? { shelfLocation: data.shelfLocation || null } : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
        totalCopies: nextTotal,
        availableCopies: nextAvailable,
      },
      include: { copies: { orderBy: { accessionNumber: "asc" } } },
    });
  });

  await writeLibraryAudit(institutionId, actorUserId, "LIBRARY_BOOK_UPDATED", "BOOK", bookId, {
    title: updated.title,
    totalCopies: updated.totalCopies,
  });

  return mapBookRow(updated);
}

/**
 * Archive a library book safely (blocks if active issues exist)
 */
export async function archiveLibraryBook(
  institutionId: string,
  bookId: string,
  actorUserId?: string
): Promise<void> {
  await db.$transaction(async (tx: any) => {
    const existing = await tx.libraryBook.findFirst({
      where: { id: bookId, institutionId },
    });
    if (!existing) {
      throw new Error("Book not found or access denied.");
    }

    const activeIssuesCount = await tx.libraryIssue.count({
      where: {
        institutionId,
        bookId,
        status: { in: ["ISSUED", "OVERDUE"] },
      },
    });
    if (activeIssuesCount > 0) {
      throw new Error(
        `Cannot archive '${existing.title}' while ${activeIssuesCount} copy/copies are actively issued.`
      );
    }

    await tx.libraryBook.update({
      where: { id: bookId },
      data: { status: "ARCHIVED" },
    });

    await tx.libraryReservation.updateMany({
      where: { institutionId, bookId, status: { in: ["PENDING", "READY"] } },
      data: { status: "CANCELLED", cancelledAt: new Date(), notes: "Book archived by librarian." },
    });
  });

  await writeLibraryAudit(institutionId, actorUserId, "LIBRARY_BOOK_ARCHIVED", "BOOK", bookId, {});
}

/**
 * 4. Issue a book (or specific accession copy) to a student or teacher/staff
 */
export async function issueBook(
  institutionId: string,
  data: {
    bookId?: string;
    copyId?: string;
    scanCode?: string;
    borrowerUserId: string;
    borrowerRole: "STUDENT" | "TEACHER" | "STAFF";
    borrowerName: string;
    borrowerIdentifier?: string;
    dueDateDays?: number;
    actorUserId?: string;
    remarks?: string;
  }
): Promise<BookIssueRecord> {
  if (!data.borrowerUserId || (!data.bookId && !data.copyId && !data.scanCode)) {
    throw new Error("Book (or copy scan code) and borrower user ID are required to issue a book.");
  }

  const issueRecord = await db.$transaction(async (tx: any) => {
    let targetBookId = data.bookId || "";
    let explicitCopy: any = null;

    if (data.copyId || data.scanCode) {
      const scanTrimmed = data.scanCode?.trim();
      explicitCopy = await tx.libraryBookCopy.findFirst({
        where: {
          institutionId,
          ...(data.copyId ? { id: data.copyId } : {}),
          ...(scanTrimmed
            ? {
                OR: [
                  { accessionNumber: { equals: scanTrimmed, mode: "insensitive" } },
                  { barcode: { equals: scanTrimmed, mode: "insensitive" } },
                  { qrCode: { equals: scanTrimmed, mode: "insensitive" } },
                ],
              }
            : {}),
        },
      });
      if (!explicitCopy) {
        throw new Error("Scanned copy / accession number was not found in your institution's library.");
      }
      targetBookId = explicitCopy.bookId;
    }

    // Row-lock the book record to serialize concurrent checkouts
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`
        SELECT id FROM library_books
        WHERE id::text = ${targetBookId} AND "institutionId" = ${institutionId}
        FOR UPDATE
      `;
    }

    const bookRecord = await tx.libraryBook.findFirst({
      where: { id: targetBookId, institutionId, status: "ACTIVE" },
    });
    if (!bookRecord) {
      throw new Error("Library book not found or does not belong to your institution.");
    }

    const policy = await resolvePolicyTx(tx, institutionId, bookRecord.divisionId);

    // Check borrower reservation if copy is RESERVED
    const borrowerReservation = tx.libraryReservation
      ? await tx.libraryReservation.findFirst({
          where: {
            institutionId,
            bookId: targetBookId,
            requesterUserId: data.borrowerUserId,
            status: { in: ["READY", "PENDING"] },
          },
          orderBy: { queuePosition: "asc" },
        })
      : null;

    if (explicitCopy) {
      const canClaimReservedCopy =
        explicitCopy.status === "RESERVED" &&
        borrowerReservation &&
        (!borrowerReservation.copyId || borrowerReservation.copyId === explicitCopy.id);
      if (explicitCopy.status !== "AVAILABLE" && !canClaimReservedCopy) {
        throw new Error(
          `Copy '${explicitCopy.accessionNumber}' of '${bookRecord.title}' is currently ${explicitCopy.status} and cannot be issued.`
        );
      }
    } else if (Number(bookRecord.availableCopies || 0) <= 0 && !borrowerReservation?.copyId) {
      throw new Error(
        `Cannot issue book '${bookRecord.title}': No copies currently available (all copies in circulation).`
      );
    }

    // Check borrower's active issues (duplicate guard + borrowing limit)
    const activeIssues = await tx.libraryIssue.findMany({
      where: {
        institutionId,
        borrowerUserId: data.borrowerUserId,
        status: { in: ["ISSUED", "OVERDUE"] },
      },
    });

    const duplicateIssue = activeIssues.find((issue: any) => issue.bookId === targetBookId);
    if (duplicateIssue) {
      throw new Error(
        `Borrower '${data.borrowerName}' already has an active copy of '${bookRecord.title}' issued.`
      );
    }

    const isStudent = data.borrowerRole === "STUDENT";
    const maxLimit = isStudent ? policy.studentMaxBooks : policy.staffMaxBooks;
    if (activeIssues.length >= maxLimit) {
      throw new Error(
        `Borrowing limit reached: ${data.borrowerName} already has ${activeIssues.length}/${maxLimit} active ${
          isStudent ? "student" : "staff"
        } loans.`
      );
    }

    // Select physical copy to assign
    let copyToIssue = explicitCopy;
    if (!copyToIssue && tx.libraryBookCopy) {
      if (borrowerReservation?.copyId) {
        copyToIssue = await tx.libraryBookCopy.findFirst({
          where: { id: borrowerReservation.copyId, institutionId, status: "RESERVED" },
        });
      }
      if (!copyToIssue) {
        copyToIssue = await tx.libraryBookCopy.findFirst({
          where: { institutionId, bookId: targetBookId, status: "AVAILABLE" },
          orderBy: { accessionNumber: "asc" },
        });
      }
    }

    const wasCopyAvailable = !copyToIssue || copyToIssue.status === "AVAILABLE";

    if (copyToIssue && tx.libraryBookCopy) {
      await tx.libraryBookCopy.update({
        where: { id: copyToIssue.id },
        data: { status: "ISSUED" },
      });
    }

    const issueDate = new Date();
    const defaultDays = isStudent ? policy.studentLoanDays : policy.staffLoanDays;
    const days = Math.max(1, Number(data.dueDateDays || defaultDays));
    const dueDate = new Date(issueDate.getTime() + days * 24 * 60 * 60 * 1000);

    const created = await tx.libraryIssue.create({
      data: {
        institutionId,
        bookId: targetBookId,
        copyId: copyToIssue?.id || null,
        borrowerUserId: data.borrowerUserId,
        borrowerRole: data.borrowerRole,
        borrowerName: data.borrowerName,
        borrowerIdentifier: data.borrowerIdentifier || null,
        issueDate,
        dueDate,
        status: "ISSUED",
        fineAmount: 0,
        issuedByUserId: data.actorUserId || null,
        remarks: data.remarks || null,
      },
      include: {
        book: true,
        copy: true,
      },
    });

    if (borrowerReservation && tx.libraryReservation) {
      await tx.libraryReservation.update({
        where: { id: borrowerReservation.id },
        data: {
          status: "FULFILLED",
          fulfilledAt: issueDate,
          copyId: copyToIssue?.id || borrowerReservation.copyId || null,
        },
      });
    }

    if (wasCopyAvailable) {
      const nextAvailable = Math.max(0, Number(bookRecord.availableCopies || 1) - 1);
      await tx.libraryBook.updateMany({
        where: { id: targetBookId, institutionId },
        data: { availableCopies: nextAvailable },
      });
    }

    return mapIssueRow(created, policy);
  });

  await writeLibraryAudit(
    institutionId,
    data.actorUserId,
    "LIBRARY_BOOK_ISSUED",
    "BOOK_ISSUE",
    issueRecord.id,
    {
      bookTitle: issueRecord.bookTitle,
      accessionNumber: issueRecord.accessionNumber,
      borrowerName: data.borrowerName,
      dueDate: issueRecord.dueDate,
    }
  );

  return issueRecord;
}

/**
 * 5. Return an issued book, compute overdue fines per LibraryPolicy, and handle reservations/condition
 */
export async function returnBook(
  institutionId: string,
  data: {
    issueId: string;
    actorUserId?: string;
    remarks?: string;
    conditionOnReturn?: "GOOD" | "FAIR" | "DAMAGED" | "LOST";
    fineWaived?: boolean;
  }
): Promise<BookIssueRecord> {
  const result = await db.$transaction(async (tx: any) => {
    const issueRecord = await tx.libraryIssue.findFirst({
      where: { id: data.issueId, institutionId },
      include: { book: true, copy: true },
    });

    if (!issueRecord) {
      throw new Error("Book issue record not found or access denied.");
    }
    if (!["ISSUED", "OVERDUE"].includes(issueRecord.status)) {
      throw new Error("This book copy has already been returned or closed.");
    }

    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`
        SELECT id FROM library_books
        WHERE id::text = ${issueRecord.bookId} AND "institutionId" = ${institutionId}
        FOR UPDATE
      `;
    }

    const policy = await resolvePolicyTx(tx, institutionId, issueRecord.book?.divisionId);
    const returnDate = new Date();
    const dueDate = new Date(issueRecord.dueDate);
    const condition = (data.conditionOnReturn || "GOOD").toUpperCase();

    const overdueCalc = computeOverdueFine(dueDate, returnDate, policy);
    let fineAmount = data.fineWaived ? 0 : overdueCalc.fineAmount;

    if ((condition === "LOST" || condition === "DAMAGED") && !data.fineWaived) {
      const bookPrice = toNum(issueRecord.book?.price, 0);
      const replacementCost = roundMoney(
        bookPrice * policy.lostBookFineMultiplier + policy.lostBookProcessingFee
      );
      fineAmount = roundMoney(fineAmount + replacementCost);
    }

    const nextIssueStatus =
      condition === "LOST" ? "LOST" : condition === "DAMAGED" ? "DAMAGED" : "RETURNED";

    const updatedIssue = await tx.libraryIssue.update({
      where: { id: data.issueId },
      data: {
        returnDate,
        status: nextIssueStatus,
        fineAmount,
        fineWaived: Boolean(data.fineWaived),
        conditionOnReturn: condition,
        lostOrDamagedReason:
          condition === "LOST" || condition === "DAMAGED" ? data.remarks || condition : null,
        returnedByUserId: data.actorUserId || null,
        remarks: data.remarks || issueRecord.remarks || null,
      },
      include: { book: true, copy: true },
    });

    if (nextIssueStatus === "RETURNED") {
      // Check if there is a PENDING reservation in FIFO queue
      const nextReservation = tx.libraryReservation
        ? await tx.libraryReservation.findFirst({
            where: { institutionId, bookId: issueRecord.bookId, status: "PENDING" },
            orderBy: [{ queuePosition: "asc" }, { reservedAt: "asc" }],
          })
        : null;

      if (nextReservation && issueRecord.copyId && tx.libraryBookCopy) {
        const expiresAt = new Date(
          returnDate.getTime() + policy.reservationExpiryHours * 60 * 60 * 1000
        );
        await tx.libraryBookCopy.update({
          where: { id: issueRecord.copyId },
          data: { status: "RESERVED", condition },
        });
        await tx.libraryReservation.update({
          where: { id: nextReservation.id },
          data: {
            status: "READY",
            copyId: issueRecord.copyId,
            expiresAt,
          },
        });
      } else {
        if (issueRecord.copyId && tx.libraryBookCopy) {
          await tx.libraryBookCopy.update({
            where: { id: issueRecord.copyId },
            data: { status: "AVAILABLE", condition },
          });
        }
        const nextAvailable = Math.min(
          issueRecord.book.totalCopies,
          Number(issueRecord.book.availableCopies || 0) + 1
        );
        await tx.libraryBook.update({
          where: { id: issueRecord.bookId },
          data: { availableCopies: nextAvailable },
        });
      }
    } else {
      // LOST or DAMAGED: keep unavailable (do not increment availableCopies)
      if (issueRecord.copyId && tx.libraryBookCopy) {
        await tx.libraryBookCopy.update({
          where: { id: issueRecord.copyId },
          data: {
            status: condition,
            condition,
            notes: data.remarks || `Marked ${condition} on return`,
          },
        });
      }
    }

    return mapIssueRow(updatedIssue, policy);
  });

  await writeLibraryAudit(
    institutionId,
    data.actorUserId,
    result.status === "RETURNED" ? "LIBRARY_BOOK_RETURNED" : `LIBRARY_BOOK_${result.status}`,
    "BOOK_ISSUE",
    data.issueId,
    {
      bookTitle: result.bookTitle,
      status: result.status,
      fineAmount: result.fineAmount,
      returnDate: result.returnDate,
    }
  );

  return result;
}

/**
 * Renew an active library issue (checks LibraryPolicy.maxRenewals and pending reservations)
 */
export async function renewBookIssue(
  institutionId: string,
  data: {
    issueId: string;
    actorUserId?: string;
    isSelfService?: boolean;
    remarks?: string;
  }
): Promise<BookIssueRecord> {
  const renewed = await db.$transaction(async (tx: any) => {
    const issue = await tx.libraryIssue.findFirst({
      where: { id: data.issueId, institutionId },
      include: { book: true, copy: true },
    });
    if (!issue) {
      throw new Error("Book issue record not found or access denied.");
    }
    if (data.isSelfService && issue.borrowerUserId !== data.actorUserId) {
      throw new Error("You can only renew books issued to your own account.");
    }
    if (!["ISSUED", "OVERDUE"].includes(issue.status)) {
      throw new Error("Only active issued books can be renewed.");
    }

    const policy = await resolvePolicyTx(tx, institutionId, issue.book?.divisionId);
    if (issue.renewalCount >= policy.maxRenewals) {
      throw new Error(
        `Maximum renewal limit (${policy.maxRenewals}) reached for '${issue.book?.title || "this book"}'.`
      );
    }

    // Block renewal if another patron is waiting in the reservation queue
    const waitingReservation = await tx.libraryReservation.findFirst({
      where: {
        institutionId,
        bookId: issue.bookId,
        status: { in: ["PENDING", "READY"] },
        requesterUserId: { not: issue.borrowerUserId },
      },
    });
    if (waitingReservation) {
      throw new Error(
        "Cannot renew: another member has an active reservation waiting for this book."
      );
    }

    const now = new Date();
    const baseDate = new Date(issue.dueDate) > now ? new Date(issue.dueDate) : now;
    const nextDueDate = new Date(baseDate.getTime() + policy.renewalDays * 24 * 60 * 60 * 1000);

    const updated = await tx.libraryIssue.update({
      where: { id: issue.id },
      data: {
        dueDate: nextDueDate,
        renewalCount: { increment: 1 },
        lastRenewedAt: now,
        status: "ISSUED",
        remarks: data.remarks || issue.remarks || null,
      },
      include: { book: true, copy: true },
    });

    return mapIssueRow(updated, policy);
  });

  await writeLibraryAudit(
    institutionId,
    data.actorUserId,
    "LIBRARY_BOOK_RENEWED",
    "BOOK_ISSUE",
    renewed.id,
    {
      bookTitle: renewed.bookTitle,
      renewalCount: renewed.renewalCount,
      newDueDate: renewed.dueDate,
    }
  );

  return renewed;
}

/**
 * Mark an active issue OR a shelf copy as LOST or DAMAGED
 */
export async function markBookLostOrDamaged(
  institutionId: string,
  data: {
    issueId?: string;
    copyId?: string;
    condition: "LOST" | "DAMAGED";
    reason?: string;
    customFineAmount?: number;
    actorUserId?: string;
  }
) {
  if (data.issueId) {
    const res = await returnBook(institutionId, {
      issueId: data.issueId,
      actorUserId: data.actorUserId,
      conditionOnReturn: data.condition,
      remarks: data.reason,
      fineWaived: data.customFineAmount === 0,
    });
    if (
      data.customFineAmount !== undefined &&
      data.customFineAmount >= 0 &&
      data.customFineAmount !== res.fineAmount
    ) {
      const updated = await db.libraryIssue.update({
        where: { id: data.issueId },
        data: { fineAmount: roundMoney(Number(data.customFineAmount)) },
        include: { book: true, copy: true },
      });
      return mapIssueRow(updated);
    }
    return res;
  }

  if (!data.copyId) {
    throw new Error("Either issueId or copyId is required.");
  }

  const copyResult = await db.$transaction(async (tx: any) => {
    const copy = await tx.libraryBookCopy.findFirst({
      where: { id: data.copyId, institutionId },
      include: { book: true },
    });
    if (!copy) {
      throw new Error("Book copy not found or access denied.");
    }
    if (copy.status === "ISSUED") {
      throw new Error("Copy is currently issued; mark it lost/damaged via the active loan.");
    }

    const wasAvailable = copy.status === "AVAILABLE";
    const updatedCopy = await tx.libraryBookCopy.update({
      where: { id: copy.id },
      data: {
        status: data.condition,
        condition: data.condition,
        notes: data.reason || copy.notes || null,
      },
    });

    if (wasAvailable) {
      await tx.libraryBook.update({
        where: { id: copy.bookId },
        data: {
          availableCopies: Math.max(0, Number(copy.book.availableCopies || 1) - 1),
        },
      });
    }

    return mapCopyRow(updatedCopy);
  });

  await writeLibraryAudit(
    institutionId,
    data.actorUserId,
    `LIBRARY_COPY_${data.condition}`,
    "BOOK_COPY",
    data.copyId,
    { condition: data.condition, reason: data.reason }
  );

  return copyResult;
}

/**
 * Mark assessed fine on an issue as paid or waived
 */
export async function settleIssueFine(
  institutionId: string,
  issueId: string,
  action: "PAID" | "WAIVED",
  actorUserId?: string
): Promise<BookIssueRecord> {
  const existing = await db.libraryIssue.findFirst({
    where: { id: issueId, institutionId },
  });
  if (!existing) {
    throw new Error("Issue record not found or access denied.");
  }

  const updated = await db.libraryIssue.update({
    where: { id: issueId },
    data:
      action === "WAIVED"
        ? { fineWaived: true, fineAmount: 0 }
        : { finePaid: true },
    include: { book: true, copy: true },
  });

  await writeLibraryAudit(institutionId, actorUserId, `LIBRARY_FINE_${action}`, "BOOK_ISSUE", issueId, {
    fineAmount: Number(updated.fineAmount),
  });

  return mapIssueRow(updated);
}

/**
 * Reservations: Create, list, cancel, or mark ready
 */
export async function createReservation(
  institutionId: string,
  data: {
    bookId: string;
    requesterUserId: string;
    requesterRole: "STUDENT" | "TEACHER" | "STAFF" | "ADMIN";
    requesterName: string;
    requesterIdentifier?: string;
    notes?: string;
    isSelfService?: boolean;
  }
): Promise<LibraryReservationDTO> {
  if (!data.bookId || !data.requesterUserId) {
    throw new Error("Book ID and requester user ID are required.");
  }

  const created = await db.$transaction(async (tx: any) => {
    const book = await tx.libraryBook.findFirst({
      where: { id: data.bookId, institutionId, status: "ACTIVE" },
    });
    if (!book) {
      throw new Error("Library book not found or unavailable.");
    }

    const policy = await resolvePolicyTx(tx, institutionId, book.divisionId);
    if (data.isSelfService && !policy.allowSelfReservation) {
      throw new Error("Self-service book reservations are currently disabled by library policy.");
    }

    const activeLoan = await tx.libraryIssue.findFirst({
      where: {
        institutionId,
        bookId: data.bookId,
        borrowerUserId: data.requesterUserId,
        status: { in: ["ISSUED", "OVERDUE"] },
      },
    });
    if (activeLoan) {
      throw new Error("You already have this book currently issued.");
    }

    const existingRes = await tx.libraryReservation.findFirst({
      where: {
        institutionId,
        bookId: data.bookId,
        requesterUserId: data.requesterUserId,
        status: { in: ["PENDING", "READY"] },
      },
    });
    if (existingRes) {
      throw new Error("An active reservation already exists for this book.");
    }

    const queueCount = await tx.libraryReservation.count({
      where: {
        institutionId,
        bookId: data.bookId,
        status: { in: ["PENDING", "READY"] },
      },
    });

    // If a copy is currently AVAILABLE, hold it immediately as READY!
    const availableCopy = await tx.libraryBookCopy.findFirst({
      where: { institutionId, bookId: data.bookId, status: "AVAILABLE" },
      orderBy: { accessionNumber: "asc" },
    });

    const now = new Date();
    let status: "PENDING" | "READY" = "PENDING";
    let copyId: string | null = null;
    let expiresAt: Date | null = null;

    if (availableCopy && queueCount === 0) {
      status = "READY";
      copyId = availableCopy.id;
      expiresAt = new Date(now.getTime() + policy.reservationExpiryHours * 60 * 60 * 1000);
      await tx.libraryBookCopy.update({
        where: { id: availableCopy.id },
        data: { status: "RESERVED" },
      });
      await tx.libraryBook.update({
        where: { id: book.id },
        data: { availableCopies: Math.max(0, Number(book.availableCopies || 1) - 1) },
      });
    }

    return tx.libraryReservation.create({
      data: {
        institutionId,
        bookId: data.bookId,
        copyId,
        requesterUserId: data.requesterUserId,
        requesterRole: data.requesterRole,
        requesterName: data.requesterName,
        requesterIdentifier: data.requesterIdentifier || null,
        status,
        queuePosition: queueCount + 1,
        reservedAt: now,
        expiresAt,
        notes: data.notes || null,
      },
      include: { book: true, copy: true },
    });
  });

  await writeLibraryAudit(
    institutionId,
    data.requesterUserId,
    "LIBRARY_BOOK_RESERVED",
    "BOOK_RESERVATION",
    created.id,
    { bookId: data.bookId, status: created.status }
  );

  return mapReservationRow(created);
}

export async function getReservations(
  institutionId: string,
  filters?: { requesterUserId?: string; requesterUserIds?: string[]; bookId?: string; status?: string }
): Promise<LibraryReservationDTO[]> {
  const rows = await db.libraryReservation.findMany({
    where: {
      institutionId,
      ...(filters?.requesterUserIds && filters.requesterUserIds.length > 0
        ? { requesterUserId: { in: filters.requesterUserIds } }
        : filters?.requesterUserId
          ? { requesterUserId: filters.requesterUserId }
          : {}),
      ...(filters?.bookId ? { bookId: filters.bookId } : {}),
      ...(filters?.status && filters.status !== "ALL" ? { status: filters.status } : {}),
    },
    include: { book: true, copy: true },
    orderBy: [{ reservedAt: "desc" }],
    take: 250,
  });

  return rows.map(mapReservationRow);
}

export async function cancelReservation(
  institutionId: string,
  reservationId: string,
  actorUserId?: string,
  isAdmin = false
): Promise<LibraryReservationDTO> {
  const updated = await db.$transaction(async (tx: any) => {
    const res = await tx.libraryReservation.findFirst({
      where: { id: reservationId, institutionId },
      include: { book: true, copy: true },
    });
    if (!res) {
      throw new Error("Reservation not found or access denied.");
    }
    if (!isAdmin && res.requesterUserId !== actorUserId) {
      throw new Error("You can only cancel your own reservations.");
    }
    if (!["PENDING", "READY"].includes(res.status)) {
      throw new Error(`Reservation is already ${res.status}.`);
    }

    const cancelled = await tx.libraryReservation.update({
      where: { id: res.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
      include: { book: true, copy: true },
    });

    // Release reserved copy to next PENDING reservation or back to AVAILABLE
    if (res.copyId) {
      const nextPending = await tx.libraryReservation.findFirst({
        where: { institutionId, bookId: res.bookId, status: "PENDING" },
        orderBy: [{ queuePosition: "asc" }, { reservedAt: "asc" }],
      });
      if (nextPending) {
        const policy = await resolvePolicyTx(tx, institutionId, res.book?.divisionId);
        await tx.libraryReservation.update({
          where: { id: nextPending.id },
          data: {
            status: "READY",
            copyId: res.copyId,
            expiresAt: new Date(Date.now() + policy.reservationExpiryHours * 60 * 60 * 1000),
          },
        });
      } else {
        await tx.libraryBookCopy.update({
          where: { id: res.copyId },
          data: { status: "AVAILABLE" },
        });
        await tx.libraryBook.update({
          where: { id: res.bookId },
          data: {
            availableCopies: Math.min(
              res.book.totalCopies,
              Number(res.book.availableCopies || 0) + 1
            ),
          },
        });
      }
    }

    return mapReservationRow(cancelled);
  });

  await writeLibraryAudit(
    institutionId,
    actorUserId,
    "LIBRARY_RESERVATION_CANCELLED",
    "BOOK_RESERVATION",
    reservationId,
    {}
  );

  return updated;
}

/**
 * 6. Get issued books list with optional borrower/status/overdue filters
 */
export async function getIssuedBooks(
  institutionId: string,
  filters?: { borrowerUserId?: string; borrowerUserIds?: string[]; status?: string; overdueOnly?: boolean }
): Promise<BookIssueRecord[]> {
  const policy = await getLibraryPolicy(institutionId);
  const now = new Date();

  const where: any = { institutionId };
  if (filters?.borrowerUserIds && filters.borrowerUserIds.length > 0) {
    where.borrowerUserId = { in: filters.borrowerUserIds };
  } else if (filters?.borrowerUserId) {
    where.borrowerUserId = filters.borrowerUserId;
  }
  if (filters?.overdueOnly) {
    where.status = { in: ["ISSUED", "OVERDUE"] };
    where.dueDate = { lt: now };
  } else if (filters?.status && filters.status !== "ALL") {
    if (filters.status === "OVERDUE") {
      where.status = { in: ["ISSUED", "OVERDUE"] };
      where.dueDate = { lt: now };
    } else {
      where.status = filters.status;
    }
  }

  const records = await db.libraryIssue.findMany({
    where,
    include: {
      book: true,
      copy: true,
    },
    orderBy: { issueDate: "desc" },
    take: 250,
  });

  return records.map((r: any) => mapIssueRow(r, policy));
}

/**
 * 7. Get Library Circulation, Overdue & Inventory Report
 */
export async function getLibraryCirculationReport(
  institutionId: string,
  divisionId?: string,
  dateRange?: { startDate?: Date; endDate?: Date }
) {
  const [books, allIssues, reservations, policy] = await Promise.all([
    getLibraryBooks(institutionId, divisionId ? { divisionId } : undefined),
    getIssuedBooks(institutionId),
    getReservations(institutionId),
    getLibraryPolicy(institutionId, divisionId),
  ]);

  let issues = allIssues;
  if (divisionId) {
    const [divStudents, divMemberships] = await Promise.all([
      db.student.findMany({
        where: { institutionId, currentDivisionId: divisionId, userId: { not: null } },
        select: { userId: true },
      }),
      db.divisionMembership.findMany({
        where: { institutionId, divisionId },
        select: { userId: true },
      }),
    ]);
    const allowedUserIds = new Set<string>([
      ...divStudents.map((s) => s.userId).filter((u): u is string => Boolean(u)),
      ...divMemberships.map((m) => m.userId).filter(Boolean),
    ]);
    issues = allIssues.filter((i) => allowedUserIds.has(i.borrowerUserId));
  }

  if (dateRange?.startDate || dateRange?.endDate) {
    issues = issues.filter((i) => {
      const dt = new Date(i.issueDate);
      if (dateRange.startDate && dt < dateRange.startDate) return false;
      if (dateRange.endDate && dt > dateRange.endDate) return false;
      return true;
    });
  }

  const totalTitles = books.length;
  const totalCopies = books.reduce((acc, b) => acc + b.totalCopies, 0);
  const availableCopies = books.reduce((acc, b) => acc + b.availableCopies, 0);

  let lostCopies = 0;
  let damagedCopies = 0;
  for (const b of books) {
    for (const c of b.copies || []) {
      if (c.status === "LOST") lostCopies += 1;
      if (c.status === "DAMAGED") damagedCopies += 1;
    }
  }

  const activeIssues = issues.filter((i) => i.status === "ISSUED" || i.status === "OVERDUE");
  const returnedIssues = issues.filter((i) => i.status === "RETURNED");
  const lostIssues = issues.filter((i) => i.status === "LOST");
  const damagedIssues = issues.filter((i) => i.status === "DAMAGED");
  const overdueIssues = activeIssues.filter((i) => i.isOverdue);

  const totalFinesCollected = roundMoney(
    issues.reduce((acc, i) => acc + (i.fineAmount || 0), 0)
  );
  const pendingEstimatedFines = roundMoney(
    overdueIssues.reduce((acc, i) => acc + (i.estimatedFine || 0), 0)
  );
  const activeReservationsCount = reservations.filter(
    (r) => r.status === "PENDING" || r.status === "READY"
  ).length;

  const categoryMap = new Map<string, { category: string; titles: number; totalCopies: number; availableCopies: number }>();
  for (const b of books) {
    const key = b.category || "General";
    const cur = categoryMap.get(key) || {
      category: key,
      titles: 0,
      totalCopies: 0,
      availableCopies: 0,
    };
    cur.titles += 1;
    cur.totalCopies += b.totalCopies;
    cur.availableCopies += b.availableCopies;
    categoryMap.set(key, cur);
  }

  return {
    inventory: {
      totalTitles,
      totalCopies,
      availableCopies,
      circulatingCopies: Math.max(0, totalCopies - availableCopies - lostCopies - damagedCopies),
      lostCopies,
      damagedCopies,
    },
    circulation: {
      totalTransactions: issues.length,
      activeIssuesCount: activeIssues.length,
      returnedCount: returnedIssues.length,
      overdueCount: overdueIssues.length,
      lostCount: lostIssues.length,
      damagedCount: damagedIssues.length,
      totalFinesCollected,
      pendingEstimatedFines,
      activeReservationsCount,
    },
    policy,
    overdueIssues: overdueIssues.slice(0, 100),
    categoryBreakdown: Array.from(categoryMap.values()).sort((a, b) => b.titles - a.titles),
    recentTransactions: issues.slice(0, 20),
  };
}

export {
  getLegacyLibraryBooks,
  addLegacyLibraryBook,
  updateLegacyLibraryBook,
  issueLegacyBook,
  returnLegacyBook,
  getLegacyIssuedBooks,
  getLegacyLibraryCirculationReport,
} from "./library-legacy.service";
