import crypto from "crypto";

export function hashInvitationToken(rawToken: string) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateInvitationToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function invitationBaseUrl() {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_BASE_URL;
  if (configured) {
    let url: URL;
    try {
      url = new URL(configured);
    } catch {
      throw new Error("The invitation application URL is invalid.");
    }
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash ||
      (process.env.NODE_ENV === "production" &&
        (url.protocol !== "https:" || hostname === "localhost" || hostname.endsWith(".localhost") ||
          ["127.0.0.1", "0.0.0.0", "[::1]"].includes(hostname)))
    ) {
      throw new Error("Configure a public HTTPS application URL for institution invitations.");
    }
    return configured.replace(/\/$/, "");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXT_PUBLIC_APP_URL or NEXT_PUBLIC_SITE_URL must be configured for invitation activation links.");
  }
  return "http://localhost:3000";
}
