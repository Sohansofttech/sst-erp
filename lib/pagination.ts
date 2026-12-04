export class PaginationValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "PaginationValidationError";
  }
}

export interface PaginationParams {
  page: number;
  take: number;
  skip: number;
}

export interface PaginationMeta {
  page: number;
  take: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
export const PG_INT4_MAX = 2_147_483_647;

function parseStrictPositiveInt(raw: string | null, fieldName: string, defaultValue: number): number {
  if (raw === null || raw.trim() === "") {
    return defaultValue;
  }
  const trimmed = raw.trim();
  if (!POSITIVE_INT_PATTERN.test(trimmed)) {
    throw new PaginationValidationError(
      `Invalid '${fieldName}' parameter: must be a positive integer.`
    );
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new PaginationValidationError(
      `Invalid '${fieldName}' parameter: must be a positive integer.`
    );
  }
  return parsed;
}

/**
 * Validates and normalizes `page` and `take` (or `limit`) query parameters.
 * Rejects negative, zero, decimal, and non-numeric values with 400 PaginationValidationError,
 * and caps `take` at `maxTake` (default 100).
 */
export function parsePaginationParams(
  searchParams: URLSearchParams,
  options?: { defaultTake?: number; maxTake?: number; sizeParam?: "take" | "limit" }
): PaginationParams {
  const defaultTake = options?.defaultTake ?? 50;
  const maxTake = options?.maxTake ?? 100;
  const sizeParam = options?.sizeParam ?? "take";

  const page = parseStrictPositiveInt(searchParams.get("page"), "page", 1);
  const rawSize = searchParams.get(sizeParam) ?? (sizeParam === "take" ? searchParams.get("limit") : null);
  const requestedTake = parseStrictPositiveInt(rawSize, sizeParam, defaultTake);
  const take = Math.min(requestedTake, maxTake);
  const skip = (page - 1) * take;

  if (!Number.isSafeInteger(skip) || skip > PG_INT4_MAX) {
    throw new PaginationValidationError(
      "Invalid 'page' parameter: pagination offset exceeds maximum supported range."
    );
  }

  return {
    page,
    take,
    skip,
  };
}

/**
 * Service-layer defense-in-depth clamp for `take`/`limit` values.
 */
export function clampLimit(value: unknown, defaultValue = 50, maxTake = 100): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
    return defaultValue;
  }
  return Math.min(value, maxTake);
}

/**
 * Service-layer defense-in-depth clamp for `page` values.
 */
export function clampPage(value: unknown, defaultValue = 1): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
    return defaultValue;
  }
  return value;
}

export function buildPaginationMeta(page: number, take: number, total: number): PaginationMeta {
  const safeTotal = Math.max(0, total);
  const totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / take);
  return {
    page,
    take,
    total: safeTotal,
    totalPages,
    hasMore: page * take < safeTotal,
  };
}
