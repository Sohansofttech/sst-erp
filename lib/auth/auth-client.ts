let authMeInFlight: Promise<any> | null = null;
let cachedAuthMe: { data: any; timestamp: number } | null = null;

/**
 * fetchAuthMe: Deduplicates concurrent in-flight calls to /api/auth/me
 * and caches valid session data client-side for 10 seconds.
 */
export async function fetchAuthMe(forceRefresh: boolean = false): Promise<any> {
  const now = Date.now();
  if (!forceRefresh && cachedAuthMe && now - cachedAuthMe.timestamp < 10_000) {
    return cachedAuthMe.data;
  }
  if (!forceRefresh && authMeInFlight) {
    return authMeInFlight;
  }
  authMeInFlight = fetch("/api/auth/me", { credentials: "include" })
    .then(async (res) => {
      if (res.status === 401) {
        cachedAuthMe = null;
        return { success: false, status: 401, error: "Unauthorized" };
      }
      return res.json();
    })
    .then((data) => {
      if (data?.success) {
        cachedAuthMe = { data, timestamp: Date.now() };
      }
      return data;
    })
    .finally(() => {
      authMeInFlight = null;
    });

  return authMeInFlight;
}

export function invalidateAuthMeCache(): void {
  cachedAuthMe = null;
  authMeInFlight = null;
}
