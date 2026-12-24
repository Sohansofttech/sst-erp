/**
 * Canonical production domain resolution for all outbound links (emails,
 * redirects, invitations).
 *
 * The canonical production host is `ssterp.in` — verified from repository
 * configuration (`app/page.tsx` metadataBase, `app/robots.ts`, `app/sitemap.ts`,
 * `lib/tenant-hostname.ts`). The legacy/incorrect host `erpsst.in` appears
 * nowhere in the codebase and must never be emitted.
 *
 * Resolution order (first valid absolute http/https URL wins):
 *   1. NEXT_PUBLIC_APP_URL
 *   2. NEXT_PUBLIC_SITE_URL
 *   3. APP_BASE_URL
 *
 * Safety:
 *   - In production, a configured URL whose host is NOT the canonical host is
 *     rejected and the canonical URL is used instead (never the wrong domain).
 *   - In production, a missing/invalid value returns "" so callers disable
 *     unreachable links (never localhost, never an incorrect domain). This
 *     preserves the existing fail-safe contract.
 *   - Outside production, any valid absolute http(s) URL is accepted so local
 *     development and preview deployments keep working.
 */

export const CANONICAL_PRODUCTION_HOST = "ssterp.in";
export const CANONICAL_APP_BASE_URL = `https://${CANONICAL_PRODUCTION_HOST}`;

export function isCanonicalHost(hostname: string): boolean {
  const host = (hostname || "").toLowerCase();
  return host === CANONICAL_PRODUCTION_HOST || host === `www.${CANONICAL_PRODUCTION_HOST}`;
}

export function resolveAppBaseUrl(): string {
  const raw = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_BASE_URL ||
    ""
  ).trim().replace(/\/$/, "");

  const isProd = process.env.NODE_ENV === "production";

  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        if (isProd && isCanonicalHost(parsed.hostname)) {
          return CANONICAL_APP_BASE_URL;
        }
        if (!isProd) {
          return raw;
        }
        console.error(
          `[URL] Configured app base URL host "${parsed.hostname}" is not the canonical ` +
            `host "${CANONICAL_PRODUCTION_HOST}". Using canonical ${CANONICAL_APP_BASE_URL}.`
        );
        return CANONICAL_APP_BASE_URL;
      }
      console.error(
        "[URL] Configured app base URL has an unsupported protocol; ignoring it. " +
          "Set NEXT_PUBLIC_APP_URL to an absolute http(s) URL."
      );
    } catch {
      console.error(
        "[URL] Configured app base URL is not a valid absolute URL; ignoring it. " +
          "Set NEXT_PUBLIC_APP_URL to an absolute http(s) URL."
      );
    }
  }

  if (isProd) {
    console.error(
      "[URL] Missing or invalid app base URL in production. Email links are disabled " +
        `to avoid generating unreachable URLs. Set NEXT_PUBLIC_APP_URL to the canonical ${CANONICAL_APP_BASE_URL}.`
    );
    return "";
  }

  return "http://localhost:3000";
}
