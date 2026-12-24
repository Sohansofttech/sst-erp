import type { StudentStatus } from "@/types/institution";

/** Map persisted student status to the directory lifecycle state. */
export function mapDbStudentLifecycleStatus(status: unknown): StudentStatus {
  const normalized = typeof status === "string" ? status.toUpperCase() : "";
  if (normalized === "ACTIVE") return "Active";
  if (normalized === "INACTIVE" || normalized === "ARCHIVED") return "Inactive";
  if (normalized === "SUSPENDED") return "Suspended";
  if (normalized === "ALUMNI") return "Alumni";
  return "Active";
}
