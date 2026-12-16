export function readApiCollection<T>(
  payload: unknown,
  keys: readonly string[],
  resourceName: string,
): T[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(`${resourceName} response was not a valid object.`);
  }

  const response = payload as Record<string, unknown>;
  if (response.success === false) {
    const message = typeof response.error === "string" ? response.error : `Unable to load ${resourceName.toLowerCase()}.`;
    throw new Error(message);
  }

  for (const key of keys) {
    if (Array.isArray(response[key])) return response[key] as T[];
  }

  throw new Error(`${resourceName} response did not include a valid ${keys.join(" or ")} collection.`);
}

export type ApiResponseError = Error & { status?: number };

export async function readApiError(response: Response, fallback: string): Promise<ApiResponseError> {
  try {
    const payload: unknown = await response.json();
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
      const message = (payload as Record<string, unknown>).error;
      if (typeof message === "string" && message.trim()) {
        return Object.assign(new Error(message), { status: response.status });
      }
    }
  } catch {
    // Keep the endpoint-specific fallback when an error response has no JSON body.
  }
  return Object.assign(new Error(fallback), { status: response.status });
}

/**
 * Read a single-record object (with a string `id`) from common hostel API
 * response envelopes (`data`, `ticket`, `leaveRequest`, `block`, ...).
 * Throws a labelled error instead of letting callers merge `undefined`
 * into client state when the payload shape drifts.
 */
export function readApiRecord<T extends Record<string, unknown>>(
  payload: unknown,
  keys: readonly string[],
  label: string,
): T & { id: string } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(`${label} response was invalid.`);
  }
  const response = payload as Record<string, unknown>;
  if (response.success === false) {
    const message = typeof response.error === "string" ? response.error : `Unable to update ${label.toLowerCase()}.`;
    throw new Error(message);
  }
  for (const key of keys) {
    const candidate = response[key];
    if (
      candidate &&
      typeof candidate === "object" &&
      !Array.isArray(candidate) &&
      typeof (candidate as Record<string, unknown>).id === "string" &&
      (candidate as Record<string, unknown>).id
    ) {
      return candidate as T & { id: string };
    }
  }
  throw new Error(`${label} response did not include a valid record.`);
}

export async function loadMaintenanceTicketCollections<T>(
  fetcher: typeof fetch,
  filters: { status: string; category: string; priority: string; blockId: string },
  signal?: AbortSignal,
): Promise<T[]> {
  const statuses = filters.status === "PENDING" ? ["OPEN", "ASSIGNED", "IN_PROGRESS"] : [filters.status];
  const groups = await Promise.all(statuses.map(async (status) => {
    const params = new URLSearchParams();
    if (status !== "all") params.set("status", status);
    if (filters.category !== "all") params.set("category", filters.category);
    if (filters.priority !== "all") params.set("priority", filters.priority);
    if (filters.blockId !== "all") params.set("blockId", filters.blockId);
    params.set("limit", "100");

    const response = await fetcher(`/api/admin/hostel/maintenance?${params}`, { signal });
    if (!response.ok) throw await readApiError(response, "Unable to load maintenance tickets.");
    return readApiCollection<T>(await response.json(), ["data", "tickets"], "Maintenance tickets");
  }));
  return groups.flat();
}

export class LatestRequestTracker {
  private currentId = 0;

  begin(): number {
    this.currentId += 1;
    return this.currentId;
  }

  isCurrent(id: number): boolean {
    return this.currentId === id;
  }

  invalidate(id: number): void {
    if (this.isCurrent(id)) this.currentId += 1;
  }
}
