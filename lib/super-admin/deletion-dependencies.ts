type ErrorWithCode = {
  code?: unknown;
  name?: unknown;
  modelName?: unknown;
  operation?: unknown;
  message?: unknown;
  meta?: unknown;
  cause?: unknown;
  originalError?: unknown;
  driverAdapterError?: unknown;
  errors?: unknown;
};

export class DeletionDependencyQueryError extends Error {
  readonly model: string;
  readonly operation: string;

  constructor(model: string, operation: string, cause: unknown) {
    super(`Safe deletion dependency query failed: ${model}.${operation}`, { cause });
    this.name = "DeletionDependencyQueryError";
    this.model = model;
    this.operation = operation;
  }
}

export type RegistryIdentity = { id: string; name: string; code: string | null };
export type RegistryMappingStatus = "MATCHED" | "IDENTITY_CONFLICT" | "ID_MISMATCH" | "AMBIGUOUS" | "MISSING_APPLICATION";

const normalizeIdentityValue = (value: string | null | undefined) => value?.trim().replace(/\s+/g, " ").toLocaleLowerCase() ?? "";

export function isSameRegistryIdentity(platform: RegistryIdentity, application: RegistryIdentity) {
  return platform.id === application.id
    && platform.name === application.name
    && platform.code === application.code;
}

export function reconcileInstitutionRegistries<TPlatform extends RegistryIdentity, TApplication extends RegistryIdentity>(
  platformInstitutions: TPlatform[],
  applicationInstitutions: TApplication[],
) {
  return platformInstitutions.map((platform) => {
    const exact = applicationInstitutions.find((application) => application.id === platform.id);
    const candidates = applicationInstitutions.filter((application) => {
      if (application.id === platform.id) return false;
      const sameCode = normalizeIdentityValue(platform.code) && normalizeIdentityValue(application.code) === normalizeIdentityValue(platform.code);
      const sameName = normalizeIdentityValue(application.name) === normalizeIdentityValue(platform.name);
      return Boolean(sameCode || sameName);
    });

    let status: RegistryMappingStatus;
    if (exact && isSameRegistryIdentity(platform, exact)) status = "MATCHED";
    else if (exact) status = "IDENTITY_CONFLICT";
    else if (candidates.length > 1) status = "AMBIGUOUS";
    else if (candidates.length === 1) status = "ID_MISMATCH";
    else status = "MISSING_APPLICATION";

    return { platform, application: status === "MATCHED" ? exact! : null, status, candidates };
  });
}

function errorChain(error: unknown): ErrorWithCode[] {
  const chain: ErrorWithCode[] = [];
  const pending: unknown[] = [error];
  const seen = new Set<object>();
  while (pending.length > 0 && chain.length < 12) {
    const current = pending.shift();
    if (typeof current !== "object" || current === null || seen.has(current)) continue;
    seen.add(current);
    const value = current as ErrorWithCode;
    chain.push(value);
    pending.push(value.cause, value.originalError, value.driverAdapterError);
    if (Array.isArray(value.errors)) pending.push(...value.errors.slice(0, 4));
    if (typeof value.meta === "object" && value.meta !== null) pending.push(value.meta);
  }
  return chain;
}

function sanitizeDiagnosticMessage(value: string) {
  return value
    .replace(/\b(?:postgres(?:ql)?|https?):\/\/[^\s"']+/gi, "[redacted-url]")
    .replace(/\b(password|passwd|secret|token|authorization|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .slice(0, 500);
}

export function getDeletionDependencyDiagnostic(error: unknown, correlationId: string) {
  const chain = errorChain(error);
  const code = chain.map((item) => item.code).find((value): value is string => typeof value === "string") ?? null;
  const metadata = chain.map((item) => item.meta).find((value) => typeof value === "object" && value !== null) as Record<string, unknown> | undefined;
  const wrapper = chain.find((item) => item.name === "DeletionDependencyQueryError");
  const prismaError = chain.find((item) => typeof item.code === "string");
  const metadataMessage = typeof metadata?.message === "string" ? metadata.message : "";
  const errorMessages = chain.flatMap((item) => [
    typeof item.message === "string" ? item.message : "",
    typeof item.meta === "object" && item.meta !== null && typeof (item.meta as Record<string, unknown>).message === "string"
      ? (item.meta as Record<string, unknown>).message as string
      : "",
  ]).filter(Boolean);
  const underlyingMessages = chain.filter((item) => item.name !== "DeletionDependencyQueryError").flatMap((item) => [
    typeof item.message === "string" ? item.message : "",
    typeof item.meta === "object" && item.meta !== null && typeof (item.meta as Record<string, unknown>).message === "string"
      ? (item.meta as Record<string, unknown>).message as string
      : "",
  ]).filter(Boolean);
  const errorMessage = `${errorMessages.join(" ")} ${metadataMessage} ${typeof prismaError?.message === "string" ? prismaError.message : ""}`;
  const safeIdentifier = (value: unknown) => typeof value === "string" && /^[A-Za-z_][A-Za-z0-9_."]{0,127}$/.test(value) ? value.replaceAll('"', "") : null;
  const tableFromMessage = errorMessage.match(/\btable\s+["'`]?([A-Za-z_][A-Za-z0-9_."]{0,127})/i)?.[1];
  const columnFromMessage = errorMessage.match(/\bcolumn\s+["'`]([^"'`]{1,128})["'`]/i)?.[1];
  return {
    correlationId,
    name: prismaError?.name && typeof prismaError.name === "string" ? prismaError.name : chain[0]?.name && typeof chain[0].name === "string" ? chain[0].name : "UnknownError",
    code,
    sqlState: chain.map((item) => {
      if (typeof item.code === "string" && /^\d{5}$/.test(item.code)) return item.code;
      const nested = typeof item.meta === "object" && item.meta !== null ? item.meta as Record<string, unknown> : null;
      const value = nested?.code ?? nested?.sqlstate;
      return typeof value === "string" && /^\d{5}$/.test(value) ? value : null;
    }).find((value): value is string => value !== null) ?? null,
    message: sanitizeDiagnosticMessage((underlyingMessages.length ? underlyingMessages : errorMessages).sort((a, b) => b.length - a.length)[0]?.replace(/\s+/g, " ").trim() ?? "Unknown dependency query error"),
    model: wrapper && typeof (wrapper as { model?: unknown }).model === "string" ? (wrapper as { model: string }).model : null,
    operation: wrapper && typeof wrapper.operation === "string" ? wrapper.operation : null,
    table: safeIdentifier(metadata?.table) ?? safeIdentifier(tableFromMessage),
    column: safeIdentifier(metadata?.column) ?? safeIdentifier(columnFromMessage),
  };
}

export function getDeletionDependencyFailure(error: unknown) {
  const chain = errorChain(error);
  const source = chain.find((item) => typeof item.code === "string") ?? chain[0] ?? {};
  const code = typeof source.code === "string" ? source.code : null;
  const name = typeof source.name === "string" ? source.name : "UnknownError";
  const diagnostic = getDeletionDependencyDiagnostic(error, "");
  const permissionCode = chain.map((item) => {
    if (typeof item.code === "string" && ["42501", "42502"].includes(item.code)) return item.code;
    const meta = typeof item.meta === "object" && item.meta !== null ? item.meta as Record<string, unknown> : null;
    const nestedCode = meta?.code ?? meta?.sqlstate;
    return typeof nestedCode === "string" && ["42501", "42502"].includes(nestedCode) ? nestedCode : null;
  }).find((value): value is string => value !== null);
  const permissionDenied = Boolean(permissionCode)
    || code === "P1010"
    || chain.some((item) => typeof item.message === "string" && /permission denied for (?:table|relation|schema)/i.test(item.message))
    || chain.some((item) => typeof item.meta === "object" && item.meta !== null && typeof (item.meta as Record<string, unknown>).message === "string" && /permission denied for (?:table|relation|schema)/i.test((item.meta as Record<string, unknown>).message as string));

  if (permissionDenied) {
    const deniedTable = diagnostic.table;
    const modelTable = diagnostic.model === "PlatformInstitution" ? 'public."Institution"'
      : diagnostic.model === "Institution" ? "public.institutions"
        : diagnostic.model === "InstitutionMembership" ? 'public."InstitutionMembership"'
          : null;
    const table = deniedTable
      ? `public.${deniedTable === "Institution" ? '"Institution"' : `"${deniedTable}"`}`
      : modelTable;
    const grantHint = table ? ` Ask the database owner to grant SELECT on ${table} to the configured effective Super Admin role (erp_super_admin).` : " Ask the database owner to grant the missing SELECT permission to the configured effective Super Admin role (erp_super_admin).";
    return {
      code: permissionCode ?? code,
      name,
      message: `The configured Super Admin database role was denied access${permissionCode ?? code ? ` (${permissionCode ?? code})` : ""}${table ? ` to ${table}` : ""}${diagnostic.model ? ` while loading ${diagnostic.model}.${diagnostic.operation ?? "dependency data"}` : " while loading deletion dependencies"}.${grantHint} No deletion action is available until access is corrected.`,
    };
  }

  if (["P1001", "P1002", "P1017", "P2024"].includes(code ?? "")) {
    return {
      code,
      name,
      message: `The Super Admin database could not be reached${code ? ` (${code})` : ""}. Verify the database host and network, then retry. Institution deletion remains blocked until registry verification succeeds.`,
    };
  }
  if (code === "P1000") {
    return {
      code,
      name,
      message: "The Super Admin database rejected its configured credentials. Contact the database administrator; archival is blocked.",
    };
  }
  if (code === "P2021" || code === "P2022") {
    return {
      code,
      name,
      message: `The database schema is missing required ${code === "P2021" ? "table" : "column"}${diagnostic.table ? ` ${diagnostic.table}` : ""}${diagnostic.column ? `.${diagnostic.column}` : ""}${diagnostic.model ? ` used by ${diagnostic.model}.${diagnostic.operation ?? "query"}` : ""}. Review the approved schema before retrying; institution deletion is blocked.`,
    };
  }
  if (code === "P1010" || code === "P1011" || code === "P1012" || code === "P1013" || code === "P1014") {
    return { code, name, message: `The database denied or rejected the registry query (${code}). Ask the database administrator to review Super Admin role permissions; institution deletion is blocked.` };
  }
  if (name === "DeletionRegistryMappingError") {
    return { code, name, message: "An institution does not have a matching application-registry record. Deletion is blocked until the registry mapping is reviewed." };
  }
  if (code === "P2003" || code === "P2014" || code === "P2025") {
    return { code, name, message: `The database reported an invalid or missing relation while verifying registry identities (${code}). Review the indicated model and relation before retrying; institution deletion is blocked.` };
  }
  return {
    code,
    name,
    message: "Institution registry verification failed. Review the Super Admin server log and database schema; deletion is blocked until both registry records can be verified.",
  };
}
