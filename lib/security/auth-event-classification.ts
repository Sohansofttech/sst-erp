export const AUTH_LOGIN_ACTIONS = [
  "AUTH_LOGIN_SUCCESS",
  "AUTH_LOGIN_FAILED",
  "SUPER_ADMIN_LOGIN",
  "MFA_LOGIN_SUCCESS",
  "MFA_LOGIN_FAILED",
  "MFA_BACKUP_CODE_USED",
] as const;

export type AuthLoginAction = (typeof AUTH_LOGIN_ACTIONS)[number];

export function isAuthenticationMetricEvent(action: string, result: string | null): boolean {
  return (AUTH_LOGIN_ACTIONS as readonly string[]).includes(action) && (result === "SUCCESS" || result === "FAILED");
}
