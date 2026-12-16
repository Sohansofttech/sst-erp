import type { StaffItem } from "@/types/institution";

export type StaffSummaryFilter = "ALL" | "ACTIVE" | "FULL_TIME" | "ON_LEAVE_INACTIVE";
export type StaffDirectoryView = "all" | "active" | "deactivated";

export function isStaffDeactivated(staff: Pick<StaffItem, "status">): boolean {
  return staff.status === "Inactive";
}

export function getStaffSummaryCounts(staff: StaffItem[]) {
  return {
    total: staff.length,
    active: staff.filter((item) => item.status === "Active").length,
    fullTime: staff.filter((item) => item.employmentType === "Full-Time").length,
    onLeaveOrInactive: staff.filter((item) => item.status === "On Leave" || item.status === "Inactive").length,
    deactivated: staff.filter(isStaffDeactivated).length,
  };
}

export function matchesStaffSummaryFilter(staff: StaffItem, filter: StaffSummaryFilter): boolean {
  switch (filter) {
    case "ACTIVE":
      return staff.status === "Active";
    case "FULL_TIME":
      return staff.employmentType === "Full-Time";
    case "ON_LEAVE_INACTIVE":
      return staff.status === "On Leave" || staff.status === "Inactive";
    default:
      return true;
  }
}

export function matchesStaffDirectoryView(staff: StaffItem, view: StaffDirectoryView): boolean {
  if (view === "active") return staff.status === "Active" || staff.status === "On Leave";
  if (view === "deactivated") return isStaffDeactivated(staff);
  return true;
}
