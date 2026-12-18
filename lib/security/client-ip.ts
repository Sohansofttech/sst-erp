import { NextRequest } from "next/server";
import net from "net";

/** Resolve the client address only from the explicitly configured edge provider.
 * Raw X-Forwarded-For is deliberately never trusted: syntactic IP validation
 * does not prove that the header was written by a trusted proxy.
 */
export function getClientIp(req: NextRequest | Headers): string {
  const getHeader = (name: string): string | null => {
    if ("headers" in req && typeof req.headers.get === "function") {
      return req.headers.get(name);
    }
    if (typeof (req as Headers).get === "function") {
      return (req as Headers).get(name);
    }
    return null;
  };

  const provider = (process.env.TRUSTED_PROXY_PROVIDER ?? "").trim().toLowerCase();
  const isVercel = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV);

  if (isVercel || provider === "vercel") {
    const value = getHeader("x-vercel-forwarded-for")?.trim();
    if (value && net.isIP(value)) return value;
  } else if (provider === "cloudflare") {
    const value = getHeader("cf-connecting-ip")?.trim();
    if (value && net.isIP(value)) return value;
  } else if (provider === "nginx" || provider === "load-balancer") {
    // These providers must be configured to overwrite x-real-ip at ingress.
    const value = getHeader("x-real-ip")?.trim();
    if (value && net.isIP(value)) return value;
  }

  // Keep local development useful, but don't turn an unverified production
  // request into loopback (which downstream controls could treat as trusted).
  return process.env.NODE_ENV === "production" ? "unknown" : "127.0.0.1";
}
