import "server-only";
import type { RolePrismaClient } from "@/lib/db/role-pools";

type ForeignKeyRow = {
  referencingSchema: string;
  referencingTable: string;
  referencedTable: string;
  constraintName: string;
  deleteAction: string;
  localColumns: string[];
  referencedColumns: string[];
};
type ForeignKeyColumnRow = Omit<ForeignKeyRow, "localColumns" | "referencedColumns"> & { localColumn: string; referencedColumn: string; ordinal: number };

type ForeignKeyReport = {
  table: string;
  constraint: string;
  rows: number;
  deleteAction: string;
  disposition: "BLOCKS_DELETION" | "RETAINED_ON_DELETE";
};

export type FilteredForeignKeyReference = {
  table: string;
  constraint: string;
  rows: number;
  deleteAction: string;
};

function quoteIdentifier(value: string) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error("Unsafe identifier in database foreign-key metadata.");
  return `"${value}"`;
}

function quoteLiteral(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Fail-closed catalog check for rows that are about to be explicitly removed. */
export async function inspectRecordForeignKeys(database: RolePrismaClient, referencedTable: string, ids: string[], changedReferencedColumns?: string[]) {
  if (ids.length === 0) return [];
  const foreignKeyColumns = await database.$queryRawUnsafe<ForeignKeyColumnRow[]>(`
    SELECT child_ns.nspname::text AS "referencingSchema", child.relname::text AS "referencingTable",
           parent.relname::text AS "referencedTable", constraint_row.conname::text AS "constraintName",
           constraint_row.confdeltype::text AS "deleteAction",
           child_column.attname::text AS "localColumn",
           parent_column.attname::text AS "referencedColumn",
           key_pair.ordinality::int AS ordinal
      FROM pg_constraint constraint_row
      JOIN pg_class child ON child.oid = constraint_row.conrelid
      JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
      JOIN pg_class parent ON parent.oid = constraint_row.confrelid
      JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
      CROSS JOIN LATERAL unnest(constraint_row.conkey, constraint_row.confkey) WITH ORDINALITY AS key_pair(local_attnum, referenced_attnum, ordinality)
      JOIN pg_attribute child_column ON child_column.attrelid = child.oid AND child_column.attnum = key_pair.local_attnum
      JOIN pg_attribute parent_column ON parent_column.attrelid = parent.oid AND parent_column.attnum = key_pair.referenced_attnum
     WHERE constraint_row.contype = 'f'
       AND child_ns.nspname NOT IN ('pg_catalog', 'information_schema')
       AND parent_ns.nspname = 'public'
       AND parent.relname = $1
     ORDER BY child.relname, constraint_row.conname, key_pair.ordinality
  `, referencedTable);

  const grouped = new Map<string, ForeignKeyRow>();
  for (const row of foreignKeyColumns) {
    const key = `${row.referencingSchema}.${row.referencingTable}:${row.constraintName}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.localColumns.push(row.localColumn);
      existing.referencedColumns.push(row.referencedColumn);
    } else {
      grouped.set(key, { referencingSchema: row.referencingSchema, referencingTable: row.referencingTable, referencedTable: row.referencedTable, constraintName: row.constraintName, deleteAction: row.deleteAction, localColumns: [row.localColumn], referencedColumns: [row.referencedColumn] });
    }
  }

  const relevantForeignKeys = [...grouped.values()].filter((fk) => !changedReferencedColumns || fk.referencedColumns.some((column) => changedReferencedColumns.includes(column)));
  const countStatements = relevantForeignKeys.map((fk) => {
    const table = `${quoteIdentifier(fk.referencingSchema)}.${quoteIdentifier(fk.referencingTable)}`;
    const parent = `public.${quoteIdentifier(referencedTable)}`;
    const keyMatch = fk.localColumns.map((localColumn, index) => `child_row.${quoteIdentifier(localColumn)} IS NOT DISTINCT FROM parent_row.${quoteIdentifier(fk.referencedColumns[index])}`).join(" AND ");
    return `SELECT ${quoteLiteral(`${fk.referencingSchema}.${fk.referencingTable}`)} AS "table", ${quoteLiteral(fk.constraintName)} AS "constraint", (SELECT COUNT(*)::int FROM ${table} child_row WHERE EXISTS (SELECT 1 FROM ${parent} parent_row WHERE ${keyMatch} AND parent_row."id"::text = ANY($1::text[]))) AS count`;
  });
  try {
    const rows = countStatements.length
      ? await database.$queryRawUnsafe<Array<{ table: string; constraint: string; count: number | bigint }>>(countStatements.join(" UNION ALL "), ids)
      : [];
    return rows.filter(({ count }) => Number(count) > 0).map(({ table, constraint, count }) => ({ table, constraint, rows: Number(count) }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database error";
    throw new Error(`Could not verify references to public.${referencedTable}: ${message}`, { cause: error });
  }
}

/**
 * Checks downstream references to rows selected by a trusted parent-column
 * filter. This is used before deleting institution-owned link rows whose
 * primary key is composite (for example MembershipRole) and cannot be passed
 * to inspectRecordForeignKeys' single-id interface.
 */
export async function inspectFilteredRecordForeignKeys(
  database: RolePrismaClient,
  referencedTable: string,
  filterColumn: string,
  filterValues: string[],
): Promise<FilteredForeignKeyReference[]> {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(referencedTable) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(filterColumn)) {
    throw new Error("Unsafe identifier while checking downstream database references.");
  }
  if (filterValues.length === 0) return [];

  const foreignKeyColumns = await database.$queryRawUnsafe<ForeignKeyColumnRow[]>(`
    SELECT child_ns.nspname::text AS "referencingSchema", child.relname::text AS "referencingTable",
           parent.relname::text AS "referencedTable", constraint_row.conname::text AS "constraintName",
           constraint_row.confdeltype::text AS "deleteAction",
           child_column.attname::text AS "localColumn",
           parent_column.attname::text AS "referencedColumn",
           key_pair.ordinality::int AS ordinal
      FROM pg_constraint constraint_row
      JOIN pg_class child ON child.oid = constraint_row.conrelid
      JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
      JOIN pg_class parent ON parent.oid = constraint_row.confrelid
      JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
      CROSS JOIN LATERAL unnest(constraint_row.conkey, constraint_row.confkey) WITH ORDINALITY AS key_pair(local_attnum, referenced_attnum, ordinality)
      JOIN pg_attribute child_column ON child_column.attrelid = child.oid AND child_column.attnum = key_pair.local_attnum
      JOIN pg_attribute parent_column ON parent_column.attrelid = parent.oid AND parent_column.attnum = key_pair.referenced_attnum
     WHERE constraint_row.contype = 'f'
       AND parent_ns.nspname = 'public'
       AND parent.relname = $1
       AND EXISTS (
           SELECT 1 FROM pg_attribute filter_attribute
            WHERE filter_attribute.attrelid = parent.oid
              AND filter_attribute.attname = $2
              AND filter_attribute.attnum > 0
              AND NOT filter_attribute.attisdropped
       )
     ORDER BY child_ns.nspname, child.relname, constraint_row.conname, key_pair.ordinality
  `, referencedTable, filterColumn);

  const grouped = new Map<string, ForeignKeyRow>();
  for (const row of foreignKeyColumns) {
    const key = `${row.referencingSchema}.${row.referencingTable}:${row.constraintName}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.localColumns.push(row.localColumn);
      existing.referencedColumns.push(row.referencedColumn);
    } else {
      grouped.set(key, {
        referencingSchema: row.referencingSchema,
        referencingTable: row.referencingTable,
        referencedTable: row.referencedTable,
        constraintName: row.constraintName,
        deleteAction: row.deleteAction,
        localColumns: [row.localColumn],
        referencedColumns: [row.referencedColumn],
      });
    }
  }

  const statements = [...grouped.values()].map((fk) => {
    const child = `${quoteIdentifier(fk.referencingSchema)}.${quoteIdentifier(fk.referencingTable)}`;
    const parent = `public.${quoteIdentifier(referencedTable)}`;
    const join = fk.localColumns.map((local, index) =>
      `child_row.${quoteIdentifier(local)} IS NOT DISTINCT FROM parent_row.${quoteIdentifier(fk.referencedColumns[index])}`,
    ).join(" AND ");
    return `SELECT ${quoteLiteral(`${fk.referencingSchema}.${fk.referencingTable}`)} AS "table", ${quoteLiteral(fk.constraintName)} AS "constraint", ${quoteLiteral(fk.deleteAction)} AS "deleteAction", (SELECT count(*)::int FROM ${child} child_row WHERE EXISTS (SELECT 1 FROM ${parent} parent_row WHERE ${join} AND parent_row.${quoteIdentifier(filterColumn)}::text = ANY($1::text[]))) AS count`;
  });

  try {
    const rows = statements.length
      ? await database.$queryRawUnsafe<Array<{ table: string; constraint: string; deleteAction: string; count: number | bigint }>>(statements.join(" UNION ALL "), filterValues)
      : [];
    return rows.filter(({ count }) => Number(count) > 0).map(({ table, constraint, deleteAction, count }) => ({ table, constraint, rows: Number(count), deleteAction }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database error";
    throw new Error(`Could not verify downstream references to institution-owned public.${referencedTable} rows: ${message}`, { cause: error });
  }
}

/** Counts every FK row referencing either institution registry, including relations absent from Prisma's relation graph. */
export async function inspectInstitutionForeignKeys(database: RolePrismaClient, applicationId: string, platformId: string, legacyDeletionRequestIds: string[] = []): Promise<ForeignKeyReport[]> {
  const foreignKeyColumns = await database.$queryRawUnsafe<ForeignKeyColumnRow[]>(`
    SELECT child_ns.nspname::text AS "referencingSchema", child.relname::text AS "referencingTable",
           parent.relname::text AS "referencedTable", constraint_row.conname::text AS "constraintName",
           constraint_row.confdeltype::text AS "deleteAction",
           child_column.attname::text AS "localColumn",
           parent_column.attname::text AS "referencedColumn",
           key_pair.ordinality::int AS ordinal
      FROM pg_constraint constraint_row
      JOIN pg_class child ON child.oid = constraint_row.conrelid
      JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
      JOIN pg_class parent ON parent.oid = constraint_row.confrelid
      JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
      CROSS JOIN LATERAL unnest(constraint_row.conkey, constraint_row.confkey) WITH ORDINALITY AS key_pair(local_attnum, referenced_attnum, ordinality)
      JOIN pg_attribute child_column ON child_column.attrelid = child.oid AND child_column.attnum = key_pair.local_attnum
      JOIN pg_attribute parent_column ON parent_column.attrelid = parent.oid AND parent_column.attnum = key_pair.referenced_attnum
     WHERE constraint_row.contype = 'f'
       AND child_ns.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
       AND child_ns.nspname NOT LIKE 'pg_temp_%'
       AND child_ns.nspname NOT LIKE 'pg_toast_temp_%'
       AND parent.relname IN ('Institution', 'institutions')
       AND parent_ns.nspname = 'public'
     ORDER BY child_ns.nspname, child.relname, constraint_row.conname, key_pair.ordinality
  `);

  const grouped = new Map<string, ForeignKeyRow>();
  for (const row of foreignKeyColumns) {
    const key = `${row.referencingSchema}.${row.referencingTable}:${row.constraintName}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.localColumns.push(row.localColumn);
      existing.referencedColumns.push(row.referencedColumn);
    } else {
      grouped.set(key, { referencingSchema: row.referencingSchema, referencingTable: row.referencingTable, referencedTable: row.referencedTable, constraintName: row.constraintName, deleteAction: row.deleteAction, localColumns: [row.localColumn], referencedColumns: [row.referencedColumn] });
    }
  }

  const countStatements = [...grouped.values()].map((fk) => {
    const selectedIdParameter = fk.referencedTable === "Institution" ? "$1" : "$2";
    const where = fk.localColumns.map((localColumn, index) => {
      const referencedValue = `(SELECT ${quoteIdentifier(fk.referencedColumns[index])}::text FROM public.${quoteIdentifier(fk.referencedTable)} WHERE "id"::text = ${selectedIdParameter}::text)`;
      // A missing parent produces NULL from the scalar subquery. Ordinary equality
      // is intentional: NULL child values do not reference an institution.
      return `${quoteIdentifier(localColumn)}::text = ${referencedValue}`;
    }).join(" AND ");
    const excludeLegacyDeletionRequests = legacyDeletionRequestIds.length > 0 && fk.referencingTable === "InstitutionDeletionRequest" && fk.referencedTable === "Institution" ? ` AND NOT ("id"::text = ANY($3::text[]))` : "";
    const table = `${quoteIdentifier(fk.referencingSchema)}.${quoteIdentifier(fk.referencingTable)}`;
    return `SELECT ${quoteLiteral(`${fk.referencingSchema}.${fk.referencingTable}`)} AS "table", ${quoteLiteral(fk.constraintName)} AS "constraint", ${quoteLiteral(fk.deleteAction)} AS "deleteAction", (SELECT COUNT(*)::int FROM ${table} WHERE ${where}${excludeLegacyDeletionRequests}) AS count`;
  });
  let rows: Array<{ table: string; constraint: string; deleteAction: string; count: number | bigint }>;
  try {
    rows = countStatements.length
      ? legacyDeletionRequestIds.length > 0
        ? await database.$queryRawUnsafe<Array<{ table: string; constraint: string; deleteAction: string; count: number | bigint }>>(countStatements.join(" UNION ALL "), platformId, applicationId, legacyDeletionRequestIds)
        : await database.$queryRawUnsafe<Array<{ table: string; constraint: string; deleteAction: string; count: number | bigint }>>(countStatements.join(" UNION ALL "), platformId, applicationId)
      : [];
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database error";
    throw new Error(`Could not verify institution foreign-key dependencies: ${message}`, { cause: error });
  }
  return rows.filter(({ count }) => Number(count) > 0).map(({ table, constraint, deleteAction, count }) => ({ table, constraint, rows: Number(count), deleteAction, disposition: deleteAction === "n" ? "RETAINED_ON_DELETE" : "BLOCKS_DELETION" }));
}
