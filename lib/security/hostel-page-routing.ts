export type HostelPageExperience = "institution-admin" | "warden" | "denied";

export function getHostelPageExperience(role: string): HostelPageExperience {
  const normalizedRole = role.trim().toUpperCase();
  if (normalizedRole === "HOSTEL_WARDEN") return "warden";
  if (normalizedRole === "ADMIN" || normalizedRole === "INSTITUTION_ADMIN") return "institution-admin";
  return "denied";
}
