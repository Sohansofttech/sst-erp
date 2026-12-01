import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearClientSessionCache,
  fetchClientSession,
  getClientSessionCacheGeneration,
  getInstitutionBrandingStorageKey,
  invalidateClientSessionResponseCache,
  isClientSessionCacheGenerationCurrent,
} from "../lib/auth/client-session";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

test("session requests are deduplicated only for the same expected identity", async () => {
  const originalFetch = globalThis.fetch;
  const pendingResponses: Array<ReturnType<typeof deferred<Response>>> = [];
  const cacheModes: Array<RequestCache | undefined> = [];
  let requestCount = 0;
  globalThis.fetch = ((_input, init) => {
    requestCount += 1;
    cacheModes.push(init?.cache);
    const pending = deferred<Response>();
    pendingResponses.push(pending);
    return pending.promise;
  }) as typeof fetch;

  try {
    clearClientSessionCache();
    const sameSessionFirst = fetchClientSession(undefined, "session-a");
    const sameSessionSecond = fetchClientSession(undefined, "session-a");
    const otherSession = fetchClientSession(undefined, "session-b");

    assert.equal(requestCount, 2);
    assert.deepEqual(cacheModes, ["no-store", "no-store"]);

    pendingResponses[0].resolve({
      json: async () => ({ success: false, error: "Not authenticated" }),
    } as Response);
    pendingResponses[1].resolve({
      json: async () => ({ success: false, error: "Not authenticated" }),
    } as Response);
    await Promise.all([sameSessionFirst, sameSessionSecond, otherSession]);
  } finally {
    clearClientSessionCache();
    globalThis.fetch = originalFetch;
  }
});

test("clearing the session cache invalidates in-flight request generations", () => {
  const generation = getClientSessionCacheGeneration();
  assert.equal(isClientSessionCacheGenerationCurrent(generation), true);

  clearClientSessionCache();

  assert.notEqual(getClientSessionCacheGeneration(), generation);
  assert.equal(isClientSessionCacheGenerationCurrent(generation), false);
});

test("branding refresh invalidates cached sessions and tenant events are scoped", () => {
  const generation = getClientSessionCacheGeneration();
  invalidateClientSessionResponseCache();

  assert.equal(getClientSessionCacheGeneration(), generation + 1);
  assert.equal(getInstitutionBrandingStorageKey("tenant-a"), "sst:institution-branding:tenant-a");
  assert.notEqual(
    getInstitutionBrandingStorageKey("tenant-a"),
    getInstitutionBrandingStorageKey("tenant-b"),
  );
});

test("branding refresh refetches the same session instead of returning stale cached colors", async () => {
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = (async () => {
    requestCount += 1;
    const color = requestCount === 1 ? "#123B5A" : "#1E3A8A";
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          session: {
            userId: "student-1",
            email: "student@example.test",
            role: "STUDENT",
            fullName: "Test Student",
            institutionName: "Campus",
            institutionId: "tenant-a",
          },
          branding: {
            institutionId: "tenant-a",
            themeConfig: { sidebarBackground: color },
          },
        },
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  try {
    clearClientSessionCache();
    const first = await fetchClientSession(undefined, "session-a");
    const cached = await fetchClientSession(undefined, "session-a");
    assert.equal(requestCount, 1);
    assert.equal(
      (cached as { success: true; data: { branding: { themeConfig: { sidebarBackground: string } } } })
        .data.branding.themeConfig.sidebarBackground,
      "#123B5A",
    );

    invalidateClientSessionResponseCache();
    const refreshed = await fetchClientSession(undefined, "session-a");
    assert.equal(requestCount, 2);
    assert.equal(
      (refreshed as { success: true; data: { branding: { themeConfig: { sidebarBackground: string } } } })
        .data.branding.themeConfig.sidebarBackground,
      "#1E3A8A",
    );
    assert.equal(first.success, true);
  } finally {
    clearClientSessionCache();
    globalThis.fetch = originalFetch;
  }
});
