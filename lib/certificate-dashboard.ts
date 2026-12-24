export type CertificateDashboardCard =
  | "total-requests"
  | "submitted"
  | "under-review"
  | "approved"
  | "issued-active"
  | "rejected"
  | "revoked";

export type CertificateDashboardDestination = {
  tab: "applications" | "issued";
  status: "ALL" | "Submitted" | "Under Review" | "Approved" | "Active" | "Rejected" | "Revoked / Cancelled";
};

export const CERTIFICATE_DASHBOARD_DESTINATIONS: Record<
  CertificateDashboardCard,
  CertificateDashboardDestination
> = {
  "total-requests": { tab: "applications", status: "ALL" },
  submitted: { tab: "applications", status: "Submitted" },
  "under-review": { tab: "applications", status: "Under Review" },
  approved: { tab: "applications", status: "Approved" },
  "issued-active": { tab: "issued", status: "Active" },
  rejected: { tab: "applications", status: "Rejected" },
  revoked: { tab: "issued", status: "Revoked / Cancelled" },
};

export function normalizeCertificateApplicationStatus(status: string) {
  const labels: Record<string, string> = {
    SUBMITTED: "Submitted",
    UNDER_REVIEW: "Under Review",
    UNDER_VERIFICATION: "Under Review",
    DOCUMENTS_REQUIRED: "Additional Info Required",
    APPROVED: "Approved",
    REJECTED: "Rejected",
    GENERATED: "Generated",
    DISPATCHED: "Issued",
    ISSUED: "Issued",
    CANCELLED: "Cancelled",
  };
  return labels[status] || status;
}

export function normalizeIssuedCertificateStatus(status: string) {
  const labels: Record<string, string> = {
    ACTIVE: "Active",
    REISSUED: "Reissued / Superseded",
    REVOKED: "Revoked / Cancelled",
    EXPIRED: "Expired",
  };
  return labels[status] || status;
}

export function getCertificateDashboardMetrics(
  applications: readonly { status: string }[],
  issued: readonly { status: string }[]
) {
  return {
    totalRequests: applications.length,
    submitted: applications.filter((application) => application.status === "Submitted").length,
    underReview: applications.filter((application) => application.status === "Under Review").length,
    approved: applications.filter((application) => application.status === "Approved").length,
    issuedActive: issued.filter((certificate) => certificate.status === "Active").length,
    rejected: applications.filter((application) => application.status === "Rejected").length,
    revoked: issued.filter((certificate) => certificate.status === "Revoked / Cancelled").length,
  };
}
