import "server-only";
import type { Prisma } from "@prisma/client";
import type { RolePrismaClient } from "@/lib/db/role-pools";
import { assertInstitutionIsNotProtected } from "@/lib/super-admin/protected-institutions";
import { inspectFilteredRecordForeignKeys, inspectInstitutionForeignKeys, inspectRecordForeignKeys } from "@/lib/super-admin/deletion-foreign-keys";

type DeletionTransaction = Prisma.TransactionClient & RolePrismaClient;

export function getInstitutionDeletionUserMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const normalized = message.toLowerCase();
  if (normalized.includes("protected")) return "This institution is protected and cannot be deleted.";
  if (normalized.includes("typed institution name") || normalized.includes("exactly match")) return "Type the exact selected institution name to confirm deletion.";
  if (normalized.includes("reason") && normalized.includes("20")) return "Provide a deletion reason between 20 and 2000 characters.";
  if (normalized.includes("checkout request")) return "This institution has billing checkout activity that cannot yet be detached safely. No changes were made.";
  if (normalized.includes("schema") || normalized.includes("institutionSnapshot") || normalized.includes("column does not exist")) {
    return "Institution deletion is not available until the reviewed history-retention update is installed. No changes were made.";
  }
  if (normalized.includes("registry") || normalized.includes("mapping") || normalized.includes("selected institution must be active")) {
    return "The institution records could not be verified safely. No changes were made.";
  }
  if (normalized.includes("blocked") || normalized.includes("related records") || normalized.includes("foreign key") || normalized.includes("reference")) {
    return "This institution still has records that cannot be detached safely. No changes were made.";
  }
  if (normalized.includes("could not verify")) return "The institution could not be verified safely. No changes were made.";
  return "Institution deletion failed. No changes were made. Please retry or contact your system administrator.";
}

function requireSafeForeignKeys(report: Awaited<ReturnType<typeof inspectInstitutionForeignKeys>>) {
  const retainedAuditTables = new Set(["public.AuditLog", "public.audit_logs"]);
  const blockers = report.filter(({ disposition, table }) => disposition === "BLOCKS_DELETION" || !retainedAuditTables.has(table));
  if (blockers.length) {
    const deleteActionLabels: Record<string, string> = { a: "NO ACTION", r: "RESTRICT", c: "CASCADE", n: "SET NULL", d: "SET DEFAULT" };
    const summary = blockers.map(({ table, constraint, rows, disposition, deleteAction }) => {
      const action = deleteActionLabels[deleteAction] ?? `UNKNOWN (${deleteAction})`;
      const reason = disposition === "RETAINED_ON_DELETE"
        ? `ON DELETE ${action} would detach records not covered by the audit-retention policy`
        : `ON DELETE ${action} is not permitted by the reviewed cleanup policy`;
      return `${table} (${constraint}): ${rows} row(s) reference the selected institution; ${reason}`;
    }).join("; ");
    throw new Error(`Institution deletion is blocked by related records: ${summary}. No records were deleted.`);
  }
}

type CleanedRecordSet = { table: string; ids: string[] };

async function assertNoRecordReferences(transaction: DeletionTransaction, table: string, ids: string[]) {
  const references = await inspectRecordForeignKeys(transaction, table, ids);
  if (references.length) {
    const summary = references.map(({ table: childTable, constraint, rows }) => `${childTable} (${constraint}): ${rows} row(s) reference rows in public.${table}`).join("; ");
    throw new Error(`Cannot safely change or remove selected institution-owned ${table} records while dependent rows remain: ${summary}. No records were deleted.`);
  }
}

async function assertNoFilteredRecordReferences(transaction: DeletionTransaction, table: string, filterColumn: string, values: string[]) {
  const references = await inspectFilteredRecordForeignKeys(transaction, table, filterColumn, values);
  if (references.length) {
    const actions: Record<string, string> = { a: "NO ACTION", r: "RESTRICT", c: "CASCADE", n: "SET NULL", d: "SET DEFAULT" };
    const summary = references.map(({ table: childTable, constraint, rows, deleteAction }) => `${childTable} (${constraint}): ${rows} row(s) reference selected ${table} rows; ON DELETE ${actions[deleteAction] ?? `UNKNOWN (${deleteAction})`}`).join("; ");
    throw new Error(`Cannot safely remove institution-owned ${table} records while downstream references remain: ${summary}. No records were deleted.`);
  }
}

async function cleanVerifiedInstitutionRecords(transaction: DeletionTransaction, institutionId: string, institutionSnapshot: { id: string; name: string; code: string | null; status: string }) {
  const cleaned: CleanedRecordSet[] = [];
  const preserved: CleanedRecordSet[] = [];
  const completedAt = new Date();

  const invitations = await transaction.institutionAdminInvitation.findMany({ where: { institutionId }, select: { id: true, platformUserId: true } });
  if (invitations.length) {
    await assertNoRecordReferences(transaction, "InstitutionAdminInvitation", invitations.map(({ id }) => id));
    await transaction.institutionAdminInvitation.deleteMany({ where: { institutionId } });
    cleaned.push({ table: "public.InstitutionAdminInvitation", ids: invitations.map(({ id }) => id) });
  }

  const memberships = await transaction.institutionMembership.findMany({ where: { institutionId }, select: { id: true, userId: true } });
  if (memberships.length) {
    const membershipRoles = await transaction.membershipRole.findMany({ where: { institutionId }, select: { membershipId: true, roleId: true } });
    await assertNoFilteredRecordReferences(transaction, "MembershipRole", "institutionId", [institutionId]);
    await transaction.membershipRole.deleteMany({ where: { institutionId } });
    if (membershipRoles.length) cleaned.push({ table: 'public."MembershipRole" (institution membership-role links)', ids: membershipRoles.map(({ membershipId, roleId }) => `${membershipId}:${roleId}`) });
    await assertNoRecordReferences(transaction, "InstitutionMembership", memberships.map(({ id }) => id));
    await transaction.institutionMembership.deleteMany({ where: { institutionId } });
    cleaned.push({ table: "public.InstitutionMembership", ids: memberships.map(({ id }) => id) });
  }

  const supportSessions = await transaction.supportAccessSession.findMany({ where: { institutionId }, select: { id: true, ticketId: true, requestedById: true, approvedById: true, reason: true, allowedActions: true, status: true, startsAt: true, expiresAt: true, endedAt: true, createdAt: true } });
  if (supportSessions.length) {
    await assertNoRecordReferences(transaction, "SupportAccessSession", supportSessions.map(({ id }) => id));
    await transaction.supportAccessSession.updateMany({ where: { institutionId }, data: { status: "REVOKED", endedAt: completedAt } });
    await transaction.supportAccessSession.deleteMany({ where: { institutionId } });
    cleaned.push({ table: "public.SupportAccessSession", ids: supportSessions.map(({ id }) => id) });
  }

  const subscriptions = await transaction.institutionSubscription.findMany({
    where: { institutionId },
    select: { id: true, events: { select: { id: true } } },
  });
  const invoices = await transaction.invoice.findMany({
    where: { institutionId },
    select: { id: true, payments: { select: { id: true } }, checkoutRequest: { select: { id: true } } },
  });
  const checkoutRequestCount = invoices.filter(({ checkoutRequest }) => checkoutRequest !== null).length;
  if (checkoutRequestCount) {
    throw new Error("Billing checkout requests are still attached to this institution's invoices. Their institution identity cannot currently be detached safely. No records were changed.");
  }

  if (subscriptions.length) {
    await transaction.$executeRawUnsafe(`
      UPDATE public."InstitutionSubscription"
         SET "institutionSnapshot" =
               CASE
                 WHEN jsonb_typeof("institutionSnapshot") = 'object' THEN
                   "institutionSnapshot" ||
                   jsonb_build_object(
                     'id', COALESCE(NULLIF("institutionSnapshot"->>'id', ''), $1::text),
                     'name', COALESCE(NULLIF("institutionSnapshot"->>'name', ''), $2::text),
                     'code', COALESCE(NULLIF("institutionSnapshot"->>'code', ''), $3::text),
                     'status', COALESCE(NULLIF("institutionSnapshot"->>'status', ''), $4::text)
                   )
                 WHEN "institutionSnapshot" IS NULL THEN
                   jsonb_build_object('id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text)
                 ELSE
                   jsonb_build_object(
                     'priorSnapshot', "institutionSnapshot",
                     'id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text
                   )
               END,
             "institutionId" = NULL
       WHERE "institutionId"::text = $1::text
    `, institutionSnapshot.id, institutionSnapshot.name, institutionSnapshot.code, institutionSnapshot.status);
    const eventIds = subscriptions.flatMap(({ events }) => events.map(({ id }) => id));
    preserved.push({ table: 'public."InstitutionSubscription" (institution snapshot retained)', ids: subscriptions.map(({ id }) => id) });
    if (eventIds.length) preserved.push({ table: 'public."SubscriptionEvent" (subscription history retained)', ids: eventIds });
  }

  if (invoices.length) {
    const invoiceIds = invoices.map(({ id }) => id);
    await transaction.$executeRawUnsafe(`
      UPDATE public."Invoice"
         SET "institutionSnapshot" =
               CASE
                 WHEN jsonb_typeof("institutionSnapshot") = 'object' THEN
                   "institutionSnapshot" ||
                   jsonb_build_object(
                     'id', COALESCE(NULLIF("institutionSnapshot"->>'id', ''), $1::text),
                     'name', COALESCE(NULLIF("institutionSnapshot"->>'name', ''), $2::text),
                     'code', COALESCE(NULLIF("institutionSnapshot"->>'code', ''), $3::text),
                     'status', COALESCE(NULLIF("institutionSnapshot"->>'status', ''), $4::text)
                   )
                 WHEN "institutionSnapshot" IS NULL THEN
                   jsonb_build_object('id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text)
                 ELSE
                   jsonb_build_object(
                     'priorSnapshot', "institutionSnapshot",
                     'id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text
                   )
               END,
             "institutionId" = NULL
       WHERE "institutionId"::text = $1::text
    `, institutionSnapshot.id, institutionSnapshot.name, institutionSnapshot.code, institutionSnapshot.status);
    preserved.push({ table: 'public."Invoice" (institution snapshot retained)', ids: invoiceIds });
    const paymentIds = invoices.flatMap(({ payments }) => payments.map(({ id }) => id));
    if (paymentIds.length) preserved.push({ table: 'public."Payment" (linked billing history retained)', ids: paymentIds });
  }

  await transaction.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id"::text AS id FROM public.users WHERE "institutionId"::text = $1::text FOR UPDATE`, institutionId);
  const appUsers = await transaction.user.findMany({ where: { institutionId }, select: { id: true, platformRole: true, role: true } });
  const superAdmins = appUsers.filter(({ platformRole, role }) => platformRole === "SUPER_ADMIN" || role === "SUPER_ADMIN");
  if (superAdmins.length) throw new Error(`Institution deletion is blocked because public.users contains ${superAdmins.length} Super Admin account(s). Super Admin accounts are preserved.`);
  if (appUsers.length) {
    const institutionKeyReferences = await inspectRecordForeignKeys(transaction, "users", appUsers.map(({ id }) => id), ["institutionId"]);
    if (institutionKeyReferences.length) {
      const summary = institutionKeyReferences.map(({ table, constraint, rows }) => `${table} (${constraint}): ${rows} row(s) depend on the user institution key`).join("; ");
      throw new Error(`Cannot detach institution-bound application users while institution-key relationships remain: ${summary}. User accounts and their related history were preserved; no records were deleted.`);
    }
    await transaction.user.updateMany({ where: { institutionId }, data: { institutionId: null } });
    preserved.push({ table: "public.users (institution association detached; authentication accounts retained)", ids: appUsers.map(({ id }) => id) });
  }

  const roles = await transaction.role.findMany({ where: { institutionId }, select: { id: true } });
  if (roles.length) {
    const roleIds = roles.map(({ id }) => id);
    const [divisionMemberships, userAssignments, rolePermissions] = await Promise.all([
      transaction.divisionMembership.findMany({ where: { institutionId, roleId: { in: roleIds } }, select: { id: true } }),
      transaction.userRoleAssignment.findMany({ where: { institutionId, roleId: { in: roleIds } }, select: { id: true } }),
      transaction.rolePermission.findMany({ where: { roleId: { in: roleIds } }, select: { roleId: true, permissionId: true } }),
    ]);
    if (divisionMemberships.length) {
      await assertNoFilteredRecordReferences(transaction, "division_memberships", "institutionId", [institutionId]);
      await transaction.divisionMembership.deleteMany({ where: { institutionId, roleId: { in: roleIds } } });
      cleaned.push({ table: "public.division_memberships", ids: divisionMemberships.map(({ id }) => id) });
    }
    if (userAssignments.length) {
      await assertNoFilteredRecordReferences(transaction, "user_role_assignments", "institutionId", [institutionId]);
      await transaction.userRoleAssignment.deleteMany({ where: { institutionId, roleId: { in: roleIds } } });
      cleaned.push({ table: "public.user_role_assignments", ids: userAssignments.map(({ id }) => id) });
    }
    if (rolePermissions.length) {
      await assertNoFilteredRecordReferences(transaction, "RolePermission", "roleId", roleIds);
      await transaction.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
      cleaned.push({ table: "public.RolePermission (role-to-shared-permission links)", ids: rolePermissions.map(({ roleId, permissionId }) => `${roleId}:${permissionId}`) });
    }
    await assertNoRecordReferences(transaction, "Role", roleIds);
    await transaction.role.deleteMany({ where: { institutionId, id: { in: roleIds } } });
    cleaned.push({ table: "public.Role", ids: roleIds });
  }

  const retainedPlatformUserIds = [...new Set([
    ...invitations.map(({ platformUserId }) => platformUserId),
    ...memberships.map(({ userId }) => userId),
    ...supportSessions.flatMap(({ requestedById, approvedById }) => [requestedById, approvedById]).filter((id): id is string => id !== null),
  ])];
  if (retainedPlatformUserIds.length) preserved.push({ table: 'public."User" (platform accounts retained)', ids: retainedPlatformUserIds });

  return { cleaned, preserved, supportSessionSnapshots: supportSessions, completedAt };
}

async function lockRegistryIdentities(transaction: DeletionTransaction, institutionId: string) {
  const platform = await transaction.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id"::text AS id FROM public."Institution" WHERE "id"::text = $1::text FOR UPDATE`, institutionId);
  const application = await transaction.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id"::text AS id FROM public."institutions" WHERE "id"::text = $1::text FOR UPDATE`, institutionId);
  if (platform.length !== 1 || application.length !== 1) throw new Error("Both institution registries must contain exactly one selected ID before deletion.");
}

/** Uses the live PostgreSQL FK catalog; no static dependency-table list is required. */
export async function permanentlyDeleteInstitution(database: RolePrismaClient, input: { institutionId: string; reason: string; actingSuperAdminId: string; confirmedInstitutionName: string }) {
  assertInstitutionIsNotProtected(input.institutionId);
  const reason = input.reason.trim();
  if (reason.length < 20 || reason.length > 2000) throw new Error("Provide a deletion reason between 20 and 2000 characters.");

  return database.$transaction(async (rawTransaction) => {
    const transaction = rawTransaction as DeletionTransaction;
    await lockRegistryIdentities(transaction, input.institutionId);
    const [platformInstitution, applicationInstitution] = await Promise.all([
      transaction.platformInstitution.findUnique({ where: { id: input.institutionId }, select: { id: true, name: true, code: true, archivedAt: true, status: true } }),
      transaction.institution.findUnique({ where: { id: input.institutionId }, select: { id: true, name: true, code: true } }),
    ]);
    if (!platformInstitution || !applicationInstitution || platformInstitution.archivedAt) throw new Error("The selected institution must be active and present in both registries.");
    assertInstitutionIsNotProtected(platformInstitution.id);
    assertInstitutionIsNotProtected(applicationInstitution.id);
    if (platformInstitution.id !== applicationInstitution.id || platformInstitution.name !== applicationInstitution.name || platformInstitution.code !== applicationInstitution.code) {
      throw new Error("The two institution registries do not match by exact ID, name and code. No records were changed.");
    }
    if (input.confirmedInstitutionName !== platformInstitution.name) throw new Error("The typed institution name does not exactly match the selected institution.");
    const institutionSnapshot = {
      id: platformInstitution.id,
      name: platformInstitution.name,
      code: platformInstitution.code,
      status: platformInstitution.status,
    };

    // Legacy request rows are retained in the completion audit before this cleanup; they do not authorize deletion.
    const legacyDeletionRecords = await transaction.institutionDeletionRequest.findMany({
      where: { institutionId: input.institutionId },
      select: { id: true, requestedById: true, approvedById: true, reason: true, status: true, requestedAt: true, approvedAt: true, completedAt: true },
    });
    await assertNoRecordReferences(transaction, "InstitutionDeletionRequest", legacyDeletionRecords.map(({ id }) => id));
    const cleanup = await cleanVerifiedInstitutionRecords(transaction, input.institutionId, institutionSnapshot);
    const completedAt = cleanup.completedAt;
    const [platformAuditRows, applicationAuditRows] = await Promise.all([
      transaction.platformAuditLog.findMany({ where: { institutionId: input.institutionId }, select: { id: true } }),
      transaction.auditLog.findMany({ where: { institutionId: input.institutionId }, select: { id: true } }),
    ]);
    await transaction.$executeRawUnsafe(`
      UPDATE public."AuditLog"
         SET "metadata" = jsonb_set(
               CASE
                 WHEN jsonb_typeof("metadata") = 'object' THEN "metadata"
                 WHEN "metadata" IS NULL THEN '{}'::jsonb
                 ELSE jsonb_build_object('previousMetadata', "metadata")
               END,
               '{institutionSnapshot}',
               CASE
                 WHEN jsonb_typeof("metadata"->'institutionSnapshot') = 'object' THEN
                   ("metadata"->'institutionSnapshot') ||
                   jsonb_build_object(
                     'id', COALESCE(NULLIF("metadata"->'institutionSnapshot'->>'id', ''), $1::text),
                     'name', COALESCE(NULLIF("metadata"->'institutionSnapshot'->>'name', ''), $2::text),
                     'code', COALESCE(NULLIF("metadata"->'institutionSnapshot'->>'code', ''), $3::text),
                     'status', COALESCE(NULLIF("metadata"->'institutionSnapshot'->>'status', ''), $4::text)
                   )
                 WHEN "metadata"->'institutionSnapshot' IS NULL THEN
                   jsonb_build_object('id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text)
                 ELSE
                   jsonb_build_object(
                     'priorSnapshot', "metadata"->'institutionSnapshot',
                     'id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text
                   )
               END,
               true
             ),
             "institutionId" = NULL
       WHERE "institutionId"::text = $1::text
    `, input.institutionId, platformInstitution.name, platformInstitution.code, platformInstitution.status);
    await transaction.$executeRawUnsafe(`
      UPDATE public.audit_logs
         SET "institutionSnapshot" =
               CASE
                 WHEN jsonb_typeof("institutionSnapshot") = 'object' THEN
                   "institutionSnapshot" ||
                   jsonb_build_object(
                     'id', COALESCE(NULLIF("institutionSnapshot"->>'id', ''), $1::text),
                     'name', COALESCE(NULLIF("institutionSnapshot"->>'name', ''), $2::text),
                     'code', COALESCE(NULLIF("institutionSnapshot"->>'code', ''), $3::text),
                     'status', COALESCE(NULLIF("institutionSnapshot"->>'status', ''), $4::text)
                   )
                 WHEN "institutionSnapshot" IS NULL THEN
                   jsonb_build_object('id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text)
                 ELSE
                   jsonb_build_object(
                     'priorSnapshot', "institutionSnapshot",
                     'id', $1::text, 'name', $2::text, 'code', $3::text, 'status', $4::text
                   )
               END,
             "institutionId" = NULL
       WHERE "institutionId"::text = $1::text
    `, input.institutionId, platformInstitution.name, platformInstitution.code, platformInstitution.status);
    if (applicationAuditRows.length) cleanup.preserved.push({ table: "public.audit_logs (snapshot retained; institutionId set NULL)", ids: applicationAuditRows.map(({ id }) => id) });
    if (platformAuditRows.length) cleanup.preserved.push({ table: 'public."AuditLog" (metadata snapshot retained; institutionId set NULL)', ids: platformAuditRows.map(({ id }) => id) });
    const foreignKeys = await inspectInstitutionForeignKeys(transaction, input.institutionId, input.institutionId, legacyDeletionRecords.map(({ id }) => id));
    requireSafeForeignKeys(foreignKeys);
    await transaction.platformAuditLog.create({ data: {
      userId: input.actingSuperAdminId,
      institutionId: input.institutionId,
      action: "INSTITUTION_PERMANENTLY_DELETED",
      entity: "Institution",
      entityId: input.institutionId,
      result: "SUCCESS",
      metadata: {
        institutionId: input.institutionId,
        institutionName: platformInstitution.name,
        institutionCode: platformInstitution.code,
        institutionStatus: platformInstitution.status,
        institutionSnapshot,
        reason,
        actingSuperAdminId: input.actingSuperAdminId,
        completedAt: completedAt.toISOString(),
        outcome: "SUCCESS",
        safelyCleanedRecords: cleanup.cleaned,
        preservedRecords: cleanup.preserved,
      revokedAndRemovedSupportSessions: cleanup.supportSessionSnapshots.map((session) => ({ ...session, createdAt: session.createdAt.toISOString(), startsAt: session.startsAt?.toISOString() ?? null, expiresAt: session.expiresAt.toISOString(), endedAt: session.endedAt?.toISOString() ?? null })),
      retainedApplicationAuditIds: applicationAuditRows.map(({ id }) => id),
      retainedPlatformAuditIds: platformAuditRows.map(({ id }) => id),
        preservedAuditTables: foreignKeys.filter(({ disposition }) => disposition === "RETAINED_ON_DELETE"),
        retainedSetNullForeignKeys: foreignKeys.filter(({ disposition }) => disposition === "RETAINED_ON_DELETE"),
        legacyDeletionHistory: legacyDeletionRecords.map((record) => ({ ...record, requestedAt: record.requestedAt.toISOString(), approvedAt: record.approvedAt?.toISOString() ?? null, completedAt: record.completedAt?.toISOString() ?? null })),
      },
    } });
    await transaction.institutionDeletionRequest.deleteMany({ where: { institutionId: input.institutionId } });
    if (legacyDeletionRecords.length) cleanup.cleaned.push({ table: "public.InstitutionDeletionRequest (history copied to platform audit)", ids: legacyDeletionRecords.map(({ id }) => id) });
    const applicationDeleted = await transaction.institution.deleteMany({ where: { id: input.institutionId } });
    if (applicationDeleted.count !== 1) throw new Error("The application institution changed during deletion. The transaction was rolled back.");
    const platformDeleted = await transaction.platformInstitution.deleteMany({ where: { id: input.institutionId } });
    if (platformDeleted.count !== 1) throw new Error("The platform institution changed during deletion. The transaction was rolled back.");

    return { institutionId: input.institutionId, institutionName: platformInstitution.name, completedAt, cleanedRecords: cleanup.cleaned, preservedRecords: cleanup.preserved };
  }, { isolationLevel: "Serializable", maxWait: 10000, timeout: 30000 });
}
