import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import * as http from "node:http";
import * as https from "node:https";

const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".home.arpa",
  ".corp",
  ".test",
  ".invalid",
  ".example",
  ".onion",
];

export interface SafeRemoteImageTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}

export type RemoteImageHostResolver = (
  hostname: string
) => Promise<Array<{ address: string; family: number }>>;

function isBlockedIpv4(address: string): boolean {
  const octets = address.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)
  ) {
    return true;
  }

  const [a, b, c] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPublicIpv6(address: string): boolean {
  // Global unicast is within 2000::/3. This excludes unspecified, loopback,
  // IPv4-mapped, translation, unique-local, link-local, and multicast ranges.
  const firstHextet = Number.parseInt(address.split(":", 1)[0] || "0", 16);
  if (firstHextet < 0x2000 || firstHextet > 0x3fff) return false;

  const [first, second] = address.split(":");
  const secondHextet = Number.parseInt(second || "0", 16);

  // IANA special-purpose, documentation, and 6to4 transition ranges.
  if (first === "2001" && secondHextet <= 0x01ff) return false; // 2001::/23
  if (first === "2001" && secondHextet === 0x0db8) return false; // 2001:db8::/32
  if (first === "2002") return false; // 2002::/16
  if (first === "3fff" && secondHextet <= 0x0fff) return false; // 3fff::/20

  return true;
}

export function isPublicRemoteImageAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !isBlockedIpv4(address);
  if (family === 6) return isPublicIpv6(address);
  return false;
}

export function isSafeRemoteImageUrlSyntax(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (url.username || url.password) return false;

    const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!hostname || hostname === "localhost" || hostname.endsWith(".")) return false;
    if (BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) return false;

    const family = isIP(hostname);
    if (family) return isPublicRemoteImageAddress(hostname);

    // Single-label names are local search-domain names, not public logo hosts.
    return hostname.includes(".");
  } catch {
    return false;
  }
}

const defaultHostResolver: RemoteImageHostResolver = async (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

export async function resolveSafeRemoteImageTarget(
  rawUrl: string,
  hostResolver: RemoteImageHostResolver = defaultHostResolver,
  timeoutMs = 4_000
): Promise<SafeRemoteImageTarget | null> {
  if (!isSafeRemoteImageUrlSyntax(rawUrl)) return null;

  const url = new URL(rawUrl);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const literalFamily = isIP(hostname);
  try {
    let resolverTimer: ReturnType<typeof setTimeout> | undefined;
    let records: Array<{ address: string; family: number }>;
    try {
      records = literalFamily
        ? [{ address: hostname, family: literalFamily }]
        : await Promise.race([
            hostResolver(hostname),
            new Promise<never>((_resolve, reject) => {
              resolverTimer = setTimeout(
                () => reject(new Error("Logo host resolution timed out.")),
                timeoutMs
              );
            }),
          ]);
    } finally {
      if (resolverTimer) clearTimeout(resolverTimer);
    }

    // Reject mixed public/private DNS answers. The request below connects to a
    // selected validated address directly, so a later DNS answer cannot rebind it.
    if (
      records.length === 0 ||
      records.some(
        (record) =>
          record.family !== isIP(record.address) ||
          !isPublicRemoteImageAddress(record.address)
      )
    ) {
      return null;
    }

    const chosen = records[0];
    return {
      url,
      address: chosen.address,
      family: chosen.family as 4 | 6,
    };
  } catch {
    return null;
  }
}

export function isAllowedRemoteImageResponse(
  statusCode: number | undefined,
  contentType: string | undefined,
  contentLength: string | undefined,
  maxBytes: number
): boolean {
  if (statusCode !== 200) return false; // Redirects are deliberately not followed.
  const normalizedType = (contentType || "").split(";", 1)[0].trim().toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(normalizedType)) {
    return false;
  }
  if (!contentLength) return true;
  const size = Number(contentLength);
  return Number.isSafeInteger(size) && size > 0 && size <= maxBytes;
}

export async function fetchSafeRemoteImageBuffer(
  rawUrl: string,
  options: { maxBytes: number; timeoutMs?: number }
): Promise<Buffer | null> {
  const target = await resolveSafeRemoteImageTarget(rawUrl);
  if (!target) return null;

  const { url, address, family } = target;
  const isHttps = url.protocol === "https:";
  const requester = isHttps ? https : http;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const requestOptions: https.RequestOptions = {
    hostname: address,
    family,
    port: url.port ? Number(url.port) : isHttps ? 443 : 80,
    path: `${url.pathname}${url.search}`,
    method: "GET",
    headers: {
      Accept: "image/png,image/jpeg,image/webp,image/gif",
      Host: url.host,
    },
    ...(isHttps && !isIP(hostname) ? { servername: hostname } : {}),
  };

  return new Promise((resolve) => {
    let settled = false;
    const timeoutMs = options.timeoutMs ?? 4_000;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const finish = (buffer: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(buffer);
    };

    const request = requester.request(requestOptions, (response) => {
      if (
        !isAllowedRemoteImageResponse(
          response.statusCode,
          response.headers["content-type"],
          response.headers["content-length"],
          options.maxBytes
        )
      ) {
        response.resume();
        finish(null);
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      response.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buffer.length;
        if (totalBytes > options.maxBytes) {
          response.destroy();
          finish(null);
          return;
        }
        chunks.push(buffer);
      });
      response.on("end", () => finish(totalBytes > 0 ? Buffer.concat(chunks) : null));
      response.on("error", () => finish(null));
      response.on("aborted", () => finish(null));
    });

    deadline = setTimeout(() => request.destroy(new Error("Logo request timed out.")), timeoutMs);
    request.setTimeout(timeoutMs, () => request.destroy(new Error("Logo request timed out.")));
    request.on("error", () => finish(null));
    request.end();
  });
}
