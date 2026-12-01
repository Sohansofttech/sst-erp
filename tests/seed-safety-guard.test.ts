import assert from "node:assert/strict";
import { test } from "node:test";
import { abortIfNotLocalTestDb } from "../prisma/seed";

const env = process.env as Record<string, string | undefined>;

test("SEC-02: abortIfNotLocalTestDb rejects execution in production environment", () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalDbUrl = env.DATABASE_URL;

  try {
    env.NODE_ENV = "production";
    env.DATABASE_URL = "postgresql://postgres:password@localhost:5434/erp_sst_test";

    assert.throws(
      () => abortIfNotLocalTestDb(),
      /Seeding is strictly forbidden when NODE_ENV is 'production'/,
      "Must reject when NODE_ENV is production"
    );
  } finally {
    env.NODE_ENV = originalNodeEnv;
    env.DATABASE_URL = originalDbUrl;
  }
});

test("SEC-02: abortIfNotLocalTestDb rejects when production cloud indicators are detected", () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalDbUrl = env.DATABASE_URL;
  const originalVercel = env.VERCEL;

  try {
    env.NODE_ENV = "development";
    env.VERCEL = "1";
    env.DATABASE_URL = "postgresql://postgres:password@localhost:5434/erp_sst_test";

    assert.throws(
      () => abortIfNotLocalTestDb(),
      /Seeding is strictly forbidden in production cloud environments \(VERCEL detected\)/,
      "Must reject when VERCEL is detected"
    );
  } finally {
    env.NODE_ENV = originalNodeEnv;
    env.DATABASE_URL = originalDbUrl;
    if (originalVercel !== undefined) {
      env.VERCEL = originalVercel;
    } else {
      delete env.VERCEL;
    }
  }
});

test("SEC-02: abortIfNotLocalTestDb rejects remote database hostnames", () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalDbUrl = env.DATABASE_URL;

  try {
    env.NODE_ENV = "development";
    env.DATABASE_URL = "postgresql://postgres:password@db.supabase.co:5434/erp_sst_test";

    assert.throws(
      () => abortIfNotLocalTestDb(),
      /Unsafe database hostname/,
      "Must reject non-localhost database host"
    );
  } finally {
    env.NODE_ENV = originalNodeEnv;
    env.DATABASE_URL = originalDbUrl;
  }
});

test("SEC-02: abortIfNotLocalTestDb rejects non-test port and database names", () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalDbUrl = env.DATABASE_URL;

  try {
    env.NODE_ENV = "development";
    // Wrong port (5432 is standard prod/dev port)
    env.DATABASE_URL = "postgresql://postgres:password@localhost:5432/erp_sst_test";
    assert.throws(
      () => abortIfNotLocalTestDb(),
      /Unexpected database port/,
      "Must reject standard port 5432"
    );

    // Wrong database name (e.g. production sst_erp)
    env.DATABASE_URL = "postgresql://postgres:password@localhost:5434/sst_erp";
    assert.throws(
      () => abortIfNotLocalTestDb(),
      /Unexpected database name/,
      "Must reject non-test database name"
    );
  } finally {
    env.NODE_ENV = originalNodeEnv;
    env.DATABASE_URL = originalDbUrl;
  }
});

test("SEC-02: abortIfNotLocalTestDb passes with valid local test configuration", () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalDbUrl = env.DATABASE_URL;

  try {
    env.NODE_ENV = "development";
    delete env.VERCEL;
    delete env.AWS_EXECUTION_ENV;
    delete env.PRODUCTION_DATABASE_URL;
    env.DATABASE_URL = "postgresql://postgres:password@localhost:5434/erp_sst_test";

    // Should not throw
    assert.doesNotThrow(() => abortIfNotLocalTestDb());
  } finally {
    env.NODE_ENV = originalNodeEnv;
    env.DATABASE_URL = originalDbUrl;
  }
});
