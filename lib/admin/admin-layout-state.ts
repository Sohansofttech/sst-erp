import type { InstitutionTypeKey } from "@/lib/institution-type-config";

export type InstitutionProfileLoadStatus =
  | "loading"
  | "ready"
  | "unauthenticated"
  | "forbidden"
  | "error";

export type AdminGateViewState =
  | "render_children"
  | "loading"
  | "auth_required"
  | "forbidden"
  | "api_error"
  | "missing_institution_type"
  | "module_not_allowed";

export interface ResolveAdminGateViewParams {
  gatedPath: boolean;
  isProfileLoading: boolean;
  profileStatus: InstitutionProfileLoadStatus;
  profileError: string | null;
  institutionKind: InstitutionTypeKey | null;
  pathAllowed: boolean;
}

/**
 * Resolves what AdminLayout should render for a gated admin route without
 * conflating API/auth failures with a genuinely missing institution type.
 */
export function resolveAdminGateViewState(
  params: ResolveAdminGateViewParams,
): AdminGateViewState {
  if (!params.gatedPath) {
    return "render_children";
  }

  if (params.isProfileLoading || params.profileStatus === "loading") {
    return "loading";
  }

  if (params.profileStatus === "unauthenticated") {
    return "auth_required";
  }

  if (params.profileStatus === "forbidden") {
    return "forbidden";
  }

  if (params.profileStatus === "error" || params.profileError) {
    return "api_error";
  }

  if (params.institutionKind === null) {
    return "missing_institution_type";
  }

  if (!params.pathAllowed) {
    return "module_not_allowed";
  }

  return "render_children";
}
