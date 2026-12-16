import assert from "node:assert/strict";
import test from "node:test";
import {
  CERTIFICATE_DASHBOARD_DESTINATIONS,
  getCertificateDashboardMetrics,
  normalizeCertificateApplicationStatus,
  normalizeIssuedCertificateStatus,
} from "../lib/certificate-dashboard";

test("each certificate summary card opens its existing filtered register", () => {
  assert.deepEqual(CERTIFICATE_DASHBOARD_DESTINATIONS, {
    "total-requests": { tab: "applications", status: "ALL" },
    submitted: { tab: "applications", status: "Submitted" },
    "under-review": { tab: "applications", status: "Under Review" },
    approved: { tab: "applications", status: "Approved" },
    "issued-active": { tab: "issued", status: "Active" },
    rejected: { tab: "applications", status: "Rejected" },
    revoked: { tab: "issued", status: "Revoked / Cancelled" },
  });
});

test("certificate dashboard metrics count actual normalized records", () => {
  const applications = ["SUBMITTED", "UNDER_VERIFICATION", "APPROVED", "REJECTED", "CANCELLED"]
    .map((status) => ({ status: normalizeCertificateApplicationStatus(status) }));
  const issued = ["ACTIVE", "REVOKED", "REISSUED", "EXPIRED"]
    .map((status) => ({ status: normalizeIssuedCertificateStatus(status) }));

  assert.deepEqual(getCertificateDashboardMetrics(applications, issued), {
    totalRequests: 5,
    submitted: 1,
    underReview: 1,
    approved: 1,
    issuedActive: 1,
    rejected: 1,
    revoked: 1,
  });
});
