import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { getClientIp } from "../lib/security/client-ip";

const envKeys = ["NODE_ENV", "VERCEL", "VERCEL_ENV", "TRUSTED_PROXY_PROVIDER"] as const;

function withEnv(values: Partial<Record<(typeof envKeys)[number], string | undefined>>, run: () => void) {
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  try {
    for (const key of envKeys) {
      if (key in values) {
        const value = values[key];
        if (value === undefined) delete (process.env as Record<string, string | undefined>)[key];
        else (process.env as Record<string, string | undefined>)[key] = value;
      } else {
        delete (process.env as Record<string, string | undefined>)[key];
      }
    }
    run();
  } finally {
    for (const key of envKeys) {
      const value = previous[key];
      if (value === undefined) delete (process.env as Record<string, string | undefined>)[key];
      else (process.env as Record<string, string | undefined>)[key] = value;
    }
  }
}

test("Vercel client IP is read only from its configured canonical header", () => {
  withEnv({ NODE_ENV: "production", VERCEL: "1" }, () => {
    const req = new NextRequest("https://erp.example/api/auth/login", {
      headers: {
        "x-vercel-forwarded-for": "2001:4860:4860::8888",
        "x-forwarded-for": "198.51.100.99",
      },
    });
    assert.equal(getClientIp(req), "2001:4860:4860::8888");
  });
});

test("spoofed forwarding headers are ignored when no proxy provider is configured", () => {
  withEnv({ NODE_ENV: "production" }, () => {
    const req = new NextRequest("https://erp.example/api/auth/login", {
      headers: {
        "x-vercel-forwarded-for": "203.0.113.20",
        "cf-connecting-ip": "203.0.113.21",
        "x-real-ip": "203.0.113.22",
        "x-forwarded-for": "203.0.113.23, 198.51.100.10",
      },
    });
    assert.equal(getClientIp(req), "unknown");
  });
});

test("Cloudflare headers are used only when Cloudflare is explicitly configured", () => {
  withEnv({ NODE_ENV: "production", TRUSTED_PROXY_PROVIDER: "cloudflare" }, () => {
    const req = new NextRequest("https://erp.example/api/auth/login", {
      headers: { "cf-connecting-ip": "198.51.100.42", "x-forwarded-for": "203.0.113.8" },
    });
    assert.equal(getClientIp(req), "198.51.100.42");
  });
});

test("unverified production traffic is unknown; local development uses loopback", () => {
  const req = new NextRequest("http://localhost/api/auth/login", {
    headers: { "x-forwarded-for": "8.8.8.8" },
  });
  withEnv({ NODE_ENV: "production" }, () => assert.equal(getClientIp(req), "unknown"));
  withEnv({ NODE_ENV: "development" }, () => assert.equal(getClientIp(req), "127.0.0.1"));
});
