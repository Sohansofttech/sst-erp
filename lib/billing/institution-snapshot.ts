export function getHistoricalInstitutionName(
  institution: { name: string } | null | undefined,
  snapshot: unknown,
) {
  if (institution?.name) return institution.name;
  if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
    const name = (snapshot as Record<string, unknown>).name;
    if (typeof name === "string" && name.trim()) return name;
  }
  return "Archived institution";
}

let cachedInvoiceSnapshotColumn: boolean | null = null;

/**
 * Checks whether `Invoice.institutionSnapshot` exists in the live database schema
 * before projecting it in Prisma `select` clauses.
 */
export async function hasInvoiceSnapshotColumn(client: {
  $queryRaw?: (...args: any[]) => Promise<any>;
}): Promise<boolean> {
  if (cachedInvoiceSnapshotColumn !== null) return cachedInvoiceSnapshotColumn;
  if (typeof client?.$queryRaw !== "function") {
    return true;
  }
  try {
    const rows: Array<{ column_name: string }> = await client.$queryRaw`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'Invoice'
        AND column_name = 'institutionSnapshot'
      LIMIT 1
    `;
    cachedInvoiceSnapshotColumn = Array.isArray(rows) && rows.length > 0;
    return cachedInvoiceSnapshotColumn;
  } catch {
    cachedInvoiceSnapshotColumn = false;
    return false;
  }
}
