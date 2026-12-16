export type ResultsSummaryCardKey = "batches" | "published" | "processed" | "passRate" | "backlogs" | "gradingScale";
export type ResultsSummaryDestination =
  | { tab: "dashboard"; status: "ALL" | "Published" }
  | { tab: "processing" }
  | { tab: "reports"; backlogsOnly: boolean }
  | { tab: "config" };

export function getResultsSummaryDestination(key: ResultsSummaryCardKey): ResultsSummaryDestination {
  switch (key) {
    case "batches": return { tab: "dashboard", status: "ALL" };
    case "published": return { tab: "dashboard", status: "Published" };
    case "processed": return { tab: "processing" };
    case "passRate": return { tab: "reports", backlogsOnly: false };
    case "backlogs": return { tab: "reports", backlogsOnly: true };
    case "gradingScale": return { tab: "config" };
  }
}
