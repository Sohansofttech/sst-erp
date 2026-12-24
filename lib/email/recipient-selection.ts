export type EmailDispatchType = "DIRECT" | "ANNOUNCEMENT" | "INVITATION";
export type EmailTargetRole = "ALL" | "STUDENT" | "TEACHER" | "PARENT" | "STAFF";

export interface EmailRecipientOption {
  id: string;
  email: string;
  name: string;
  role: string;
  identifier?: string;
  department?: string;
  designation?: string;
  invitationStatus?: "ACTIVE" | "PENDING_SETUP" | "DISABLED";
  hasPassword?: boolean;
}

export interface PreselectedEmailRecipient {
  id: string;
  name: string;
  email: string;
  role: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmailRecipientRole(role?: string | null): string {
  const upper = String(role || "").trim().toUpperCase();
  if (upper === "GUARDIAN") return "PARENT";
  if (upper === "HOD") return "TEACHER";
  return upper;
}

export function getRecipientRoleBadgeLabel(role?: string | null): string {
  switch (normalizeEmailRecipientRole(role)) {
    case "STUDENT":
      return "Students";
    case "TEACHER":
      return "Faculty";
    case "PARENT":
      return "Guardians";
    case "STAFF":
      return "Staff";
    case "ALL":
      return "All Roles";
    default:
      return String(role || "Member");
  }
}

export function canShowRoleFilterDropdown(params: {
  lockRole: boolean;
  displayedRoleCount: number;
  emailType: EmailDispatchType;
}): boolean {
  return !params.lockRole && params.displayedRoleCount > 1 && params.emailType !== "INVITATION";
}

export function dedupeRecipientIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export function toggleRecipientId(selectedIds: string[], id: string): string[] {
  const cleanId = id.trim();
  if (!cleanId) return dedupeRecipientIds(selectedIds);
  const deduped = dedupeRecipientIds(selectedIds);
  return deduped.includes(cleanId)
    ? deduped.filter((item) => item !== cleanId)
    : [...deduped, cleanId];
}

export function areAllFilteredSelected(selectedIds: string[], filteredIds: string[]): boolean {
  const cleanFiltered = dedupeRecipientIds(filteredIds);
  if (cleanFiltered.length === 0) return false;
  const selectedSet = new Set(dedupeRecipientIds(selectedIds));
  return cleanFiltered.every((id) => selectedSet.has(id));
}

export function toggleSelectAllFilteredIds(selectedIds: string[], filteredIds: string[]): string[] {
  const cleanFiltered = dedupeRecipientIds(filteredIds);
  if (cleanFiltered.length === 0) return dedupeRecipientIds(selectedIds);
  if (areAllFilteredSelected(selectedIds, cleanFiltered)) {
    const filteredSet = new Set(cleanFiltered);
    return dedupeRecipientIds(selectedIds).filter((id) => !filteredSet.has(id));
  }
  return dedupeRecipientIds([...selectedIds, ...cleanFiltered]);
}

export function pruneSelectedIdsForRole(
  selectedIds: string[],
  recipientMap: ReadonlyMap<string, EmailRecipientOption>,
  newRole: string
): string[] {
  const cleanSelected = dedupeRecipientIds(selectedIds);
  const normalizedTarget = normalizeEmailRecipientRole(newRole);
  if (normalizedTarget === "ALL") return cleanSelected;

  return cleanSelected.filter((id) => {
    const recipient = recipientMap.get(id);
    if (!recipient) return false;
    return normalizeEmailRecipientRole(recipient.role) === normalizedTarget;
  });
}

export function pruneSelectedIdsForEmailType(
  selectedIds: string[],
  recipientMap: ReadonlyMap<string, EmailRecipientOption>,
  emailType: EmailDispatchType
): string[] {
  const cleanSelected = dedupeRecipientIds(selectedIds);
  if (emailType !== "INVITATION") return cleanSelected;
  return cleanSelected.filter((id) => {
    const recipient = recipientMap.get(id);
    return recipient ? normalizeEmailRecipientRole(recipient.role) === "STUDENT" : false;
  });
}

export function resolveSelectedRecipients(
  selectedIds: string[],
  recipientMap: ReadonlyMap<string, EmailRecipientOption>
): EmailRecipientOption[] {
  return dedupeRecipientIds(selectedIds)
    .map((id) => recipientMap.get(id))
    .filter((r): r is EmailRecipientOption => Boolean(r));
}

export function analyzeCcRecipients(
  ccInput: string,
  selectedRecipients: EmailRecipientOption[]
): {
  valid: string[];
  invalid: string[];
  duplicatesWithTo: string[];
} {
  if (!ccInput.trim()) {
    return { valid: [], invalid: [], duplicatesWithTo: [] };
  }

  const tokens = ccInput
    .split(/[,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const toEmailSet = new Set(
    selectedRecipients.map((r) => r.email?.trim().toLowerCase()).filter(Boolean)
  );

  const valid: string[] = [];
  const invalid: string[] = [];
  const duplicatesWithTo: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    if (!EMAIL_REGEX.test(token)) {
      invalid.push(token);
    } else if (toEmailSet.has(token)) {
      duplicatesWithTo.push(token);
    } else if (!seen.has(token)) {
      seen.add(token);
      valid.push(token);
    }
  }

  return { valid, invalid, duplicatesWithTo };
}

export function buildEmailDispatchPayload(params: {
  emailType: EmailDispatchType;
  selectedIds: string[];
  recipientMap: ReadonlyMap<string, EmailRecipientOption>;
  title: string;
  message: string;
  category: string;
  ccInput: string;
}):
  | {
      ok: true;
      payload: {
        action: "SEND_DIRECT" | "SEND_ANNOUNCEMENT" | "SEND_INVITATION";
        recipientIds: string[];
        title: string;
        message: string;
        category: string;
        cc?: string[];
      };
    }
  | { ok: false; error: string } {
  const cleanIds = dedupeRecipientIds(params.selectedIds);
  if (cleanIds.length === 0) {
    return { ok: false, error: "Please select at least one recipient." };
  }

  const selectedRecipients = resolveSelectedRecipients(cleanIds, params.recipientMap);
  const missingEmailRecipients = selectedRecipients.filter(
    (r) => !r.email || !r.email.trim()
  );
  if (missingEmailRecipients.length > 0) {
    return {
      ok: false,
      error: `Email address missing for: ${missingEmailRecipients
        .map((r) => r.name || r.id)
        .join(", ")}. Please update their profile before sending.`,
    };
  }

  const trimmedTitle = params.title.trim();
  const trimmedMessage = params.message.trim();
  if (params.emailType !== "INVITATION" && (!trimmedTitle || !trimmedMessage)) {
    return { ok: false, error: "Please provide both an email subject and message body." };
  }

  let validCcList: string[] = [];
  if (params.emailType !== "INVITATION" && params.ccInput.trim()) {
    const ccAnalysis = analyzeCcRecipients(params.ccInput, selectedRecipients);
    if (ccAnalysis.invalid.length > 0) {
      return {
        ok: false,
        error: `Invalid CC email address format: ${ccAnalysis.invalid.join(", ")}`,
      };
    }
    if (ccAnalysis.duplicatesWithTo.length > 0) {
      return {
        ok: false,
        error: `Duplicate recipient detected: ${ccAnalysis.duplicatesWithTo.join(
          ", "
        )} is already in the primary To recipient list. Please remove from CC.`,
      };
    }
    validCcList = ccAnalysis.valid;
  }

  const action =
    params.emailType === "ANNOUNCEMENT"
      ? "SEND_ANNOUNCEMENT"
      : params.emailType === "INVITATION"
      ? "SEND_INVITATION"
      : "SEND_DIRECT";

  return {
    ok: true,
    payload: {
      action,
      recipientIds: cleanIds,
      title:
        params.emailType === "INVITATION"
          ? trimmedTitle || "Portal Access Invitation"
          : trimmedTitle,
      message:
        params.emailType === "INVITATION"
          ? trimmedMessage || "Automated Invitation"
          : trimmedMessage,
      category: params.category,
      ...(validCcList.length > 0 ? { cc: validCcList } : {}),
    },
  };
}
