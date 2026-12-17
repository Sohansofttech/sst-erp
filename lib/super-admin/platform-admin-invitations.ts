export type ExistingPlatformAccountKind =
  | "PLATFORM_ADMIN"
  | "INSTITUTION_ADMIN"
  | "ORDINARY_USER"
  | "PENDING_INVITATION"
  | "AUTH_ACCOUNT";

type PlatformUserCandidate = {
  id: string;
  name: string;
  email: string;
  platformRole: string;
  status: string;
  hasPendingInvite: boolean;
  hasInstitutionMembership: boolean;
};

type ApplicationUserCandidate = {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  platformRole: string | null;
  status: string | null;
  isActive: boolean;
};

type InvitationCandidate = {
  name: string;
  email: string;
  role: string;
  status: string;
};

type AuthUserCandidate = {
  id: string;
  name: string;
  email: string;
  status: string;
};

export type ExistingPlatformAccount = {
  kind: ExistingPlatformAccountKind;
  id: string | null;
  name: string;
  email: string;
  role: string;
  status: string;
  canAssignPlatformRole: boolean;
  message: string;
};

export function normalizePlatformAdminEmail(email: string) {
  return email.trim().toLowerCase();
}

export function classifyExistingPlatformAccount(input: {
  platformUser: PlatformUserCandidate | null;
  applicationUser: ApplicationUserCandidate | null;
  institutionInvitation: InvitationCandidate | null;
  authUser: AuthUserCandidate | null;
}): ExistingPlatformAccount | null {
  const { platformUser, applicationUser, institutionInvitation, authUser } = input;
  if (!platformUser && !applicationUser && !institutionInvitation && !authUser) return null;

  const name = platformUser?.name || applicationUser?.name || institutionInvitation?.name || authUser?.name || "Existing user";
  const email = normalizePlatformAdminEmail(platformUser?.email || applicationUser?.email || institutionInvitation?.email || authUser?.email || "");
  const isAppPlatformAdmin = applicationUser?.role === "SUPER_ADMIN" || applicationUser?.platformRole === "SUPER_ADMIN";
  const isPlatformAdmin = platformUser?.platformRole === "SUPER_ADMIN" || isAppPlatformAdmin;
  const isInstitutionAdmin = Boolean(
    platformUser?.hasInstitutionMembership ||
    applicationUser?.role === "ADMIN" ||
    applicationUser?.role === "INSTITUTION_ADMIN",
  );

  if (
    platformUser?.hasPendingInvite ||
    (institutionInvitation && !isPlatformAdmin) ||
    (authUser?.status === "Pending invitation" && !platformUser && !applicationUser)
  ) {
    const inviteExpired = institutionInvitation?.status === "Invitation expired";
    return {
      kind: "PENDING_INVITATION",
      id: platformUser?.id ?? applicationUser?.id ?? authUser?.id ?? null,
      name,
      email,
      role: institutionInvitation?.role || (platformUser?.platformRole === "SUPER_ADMIN" ? "Super Admin" : "Institution administrator"),
      status: institutionInvitation?.status || "Pending email confirmation",
      canAssignPlatformRole: false,
      message: inviteExpired
        ? "A previous institution invitation for this email has expired. Have the institution administrator review or renew it before requesting platform access."
        : "An invitation for this email is already pending. Ask the recipient to use that email or have a Super Admin reconcile the existing invitation before sending another.",
    };
  }

  if (isPlatformAdmin) {
    return {
      kind: "PLATFORM_ADMIN",
      id: platformUser?.id ?? applicationUser?.id ?? null,
      name,
      email,
      role: "Super Admin",
      status: platformUser?.status ?? (applicationUser?.isActive ? "ACTIVE" : applicationUser?.status ?? "INACTIVE"),
      canAssignPlatformRole: false,
      message: "This email already belongs to a platform administrator. Use the platform user records below to review its status or role.",
    };
  }

  if (isInstitutionAdmin) {
    const canAssign = Boolean(platformUser && platformUser.platformRole === "NONE" && platformUser.status !== "LOCKED");
    return {
      kind: "INSTITUTION_ADMIN",
      id: platformUser?.id ?? applicationUser?.id ?? null,
      name,
      email,
      role: "Institution administrator",
      status: platformUser?.status ?? (applicationUser?.isActive ? "ACTIVE" : applicationUser?.status ?? "INACTIVE"),
      canAssignPlatformRole: canAssign,
      message: canAssign
        ? "This account already administers an institution. You may explicitly grant it a platform role while preserving its existing identity and institution permissions."
        : platformUser?.status === "LOCKED"
          ? "This institution administrator account is locked. Review its status in the platform user records before changing its role."
        : "This email belongs to an institution administrator account. Do not create a duplicate; ask the account owner to review platform access with a Super Admin.",
    };
  }

  if (platformUser && platformUser.platformRole === "NONE") {
    return {
      kind: "ORDINARY_USER",
      id: platformUser.id,
      name,
      email,
      role: "No platform role",
      status: platformUser.status,
      canAssignPlatformRole: platformUser.status !== "LOCKED",
      message: platformUser.status === "LOCKED"
        ? "This platform account is locked. Review its status in the platform user records before changing its role."
        : "This platform account has no platform role. A Super Admin can assign the role directly without creating a second account or changing its password.",
    };
  }

  if (applicationUser) {
    return {
      kind: "ORDINARY_USER",
      id: applicationUser.id,
      name,
      email,
      role: applicationUser.role || applicationUser.platformRole || "ERP user",
      status: applicationUser.isActive ? "ACTIVE" : applicationUser.status || "INACTIVE",
      canAssignPlatformRole: false,
      message: "This email already belongs to an ERP user. The account cannot be safely converted from this invitation form; ask a Super Admin to review the existing identity and access requirements.",
    };
  }

  return {
    kind: "AUTH_ACCOUNT",
    id: authUser?.id ?? platformUser?.id ?? null,
    name,
    email,
    role: authUser ? "No SST ERP role mapping" : platformUser?.platformRole ?? "No platform role",
    status: authUser?.status ?? platformUser?.status ?? "Existing account",
    canAssignPlatformRole: false,
    message: "This email is already registered with the authentication provider but has no safe matching platform account. Contact platform support to reconcile it; no duplicate account was created.",
  };
}
