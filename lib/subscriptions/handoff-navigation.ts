export function withHandoffReturnOrigin(redirectUrl: string, origin: string): string {
  const url = new URL(redirectUrl);
  const fragment = new URLSearchParams(url.hash.slice(1));
  fragment.set("return", origin);
  url.hash = fragment.toString();
  return url.toString();
}

export function getHandoffReturnUrl(fragment: string, currentOrigin: string): string {
  const fallback = "/admin/subscriptions";
  const origin = new URLSearchParams(fragment.replace(/^#/, "")).get("return");
  if (!origin) return fallback;

  try {
    const source = new URL(origin);
    const current = new URL(currentOrigin);
    if (source.origin !== origin || source.username || source.password) return fallback;

    const isLocal = (hostname: string) =>
      ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
    const isProductionHost = (hostname: string) =>
      hostname === "ssterp.in" || hostname.endsWith(".ssterp.in");

    const allowedLocal =
      isLocal(source.hostname) && isLocal(current.hostname) &&
      source.protocol === "http:" && current.protocol === "http:";
    const allowedProduction =
      isProductionHost(source.hostname) && isProductionHost(current.hostname) &&
      source.protocol === "https:" && current.protocol === "https:" &&
      !source.port && !current.port;
    if (!allowedLocal && !allowedProduction) return fallback;

    return new URL("/admin/subscriptions", source.origin).toString();
  } catch {
    return fallback;
  }
}
