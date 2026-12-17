export type CanonicalSupportPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export function normalizeSupportPriority(priority: string): CanonicalSupportPriority | null {
  switch (priority.trim().toUpperCase()) {
    case "LOW": return "LOW";
    case "NORMAL":
    case "MEDIUM": return "MEDIUM";
    case "HIGH": return "HIGH";
    case "URGENT":
    case "CRITICAL": return "CRITICAL";
    default: return null;
  }
}

export function supportPriorityLabel(priority: string): string {
  switch (normalizeSupportPriority(priority)) {
    case "LOW": return "Low";
    case "MEDIUM": return "Medium";
    case "HIGH": return "High";
    case "CRITICAL": return "Critical";
    default: return priority;
  }
}

export function supportPriorityClass(priority: string): string {
  return (normalizeSupportPriority(priority) ?? "MEDIUM").toLowerCase();
}
