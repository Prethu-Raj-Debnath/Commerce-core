import { describe, expect, it } from "vitest";

import { isNeonConnectionString } from "@/lib/db/driver";
import {
  assertSafeTestDatabaseConfig,
  isSameDatabase,
  parseDatabaseIdentity,
} from "@/test/db-identity";

// Synthetic fixtures only — no real endpoints or credentials.
const DEV_POOL =
  "postgresql://user:pass@ep-alpha-123-pooler.c-3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
const DEV_DIRECT =
  "postgresql://user:pass@ep-alpha-123.c-3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const OTHER_BRANCH_POOL =
  "postgresql://user:pass@ep-beta-456-pooler.c-3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const OTHER_BRANCH_DIRECT =
  "postgresql://user:pass@ep-beta-456.c-3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const OTHER_DBNAME =
  "postgresql://user:pass@ep-beta-456-pooler.c-3.ap-southeast-1.aws.neon.tech/otherdb?sslmode=require";

function catchError(fn: () => void): Error {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected the call to throw, but it did not");
}

describe("parseDatabaseIdentity", () => {
  it("recognizes a Neon pooled and direct endpoint as the same database", () => {
    const pooled = parseDatabaseIdentity(DEV_POOL);
    const direct = parseDatabaseIdentity(DEV_DIRECT);
    expect(pooled).not.toBeNull();
    expect(direct).not.toBeNull();
    expect(isSameDatabase(pooled!, direct!)).toBe(true);
  });

  it("separates different Neon branches", () => {
    const a = parseDatabaseIdentity(DEV_POOL);
    const b = parseDatabaseIdentity(OTHER_BRANCH_POOL);
    expect(isSameDatabase(a!, b!)).toBe(false);
  });

  it("separates different database names on the same endpoint", () => {
    const a = parseDatabaseIdentity(OTHER_BRANCH_POOL);
    const b = parseDatabaseIdentity(OTHER_DBNAME);
    expect(isSameDatabase(a!, b!)).toBe(false);
  });

  it("normalizes default and explicit default ports to the same identity", () => {
    const noPort = parseDatabaseIdentity(DEV_DIRECT);
    const explicit = parseDatabaseIdentity(
      "postgresql://user:pass@ep-alpha-123.c-3.ap-southeast-1.aws.neon.tech:5432/neondb",
    );
    expect(isSameDatabase(noPort!, explicit!)).toBe(true);
  });

  it("normalizes hostname case and a trailing dot", () => {
    const a = parseDatabaseIdentity(DEV_DIRECT);
    const b = parseDatabaseIdentity(
      "postgresql://user:pass@EP-ALPHA-123.c-3.ap-southeast-1.aws.neon.tech./neondb",
    );
    expect(isSameDatabase(a!, b!)).toBe(true);
  });

  it("treats non-Neon hosts verbatim (pooler-style names are not paired)", () => {
    const a = parseDatabaseIdentity("postgresql://user:pass@db.example.com/shop");
    const b = parseDatabaseIdentity(
      "postgresql://user:pass@db-pooler.example.com/shop",
    );
    expect(isSameDatabase(a!, b!)).toBe(false);
  });

  it("returns null for malformed URLs", () => {
    expect(parseDatabaseIdentity("not a url")).toBeNull();
    expect(parseDatabaseIdentity("://missing-scheme")).toBeNull();
    expect(parseDatabaseIdentity("")).toBeNull();
    expect(parseDatabaseIdentity("postgresql://user:p#ass@host/db")).toBeNull();
  });

  it("returns null when the database name cannot be determined", () => {
    expect(parseDatabaseIdentity("postgresql://user:pass@host")).toBeNull();
    expect(parseDatabaseIdentity("postgresql://user:pass@host/")).toBeNull();
    expect(parseDatabaseIdentity("postgresql://user:pass@host/a/b")).toBeNull();
    expect(parseDatabaseIdentity("postgresql://user:pass@host/%zz")).toBeNull();
  });
});

describe("assertSafeTestDatabaseConfig", () => {
  it("rejects identical URLs", () => {
    const error = catchError(() =>
      assertSafeTestDatabaseConfig(DEV_POOL, DEV_POOL),
    );
    expect(error.message).toMatch(/identify the same database/);
  });

  it("rejects the same database through pooled and direct endpoints", () => {
    const error = catchError(() =>
      assertSafeTestDatabaseConfig(DEV_DIRECT, DEV_POOL),
    );
    expect(error.message).toMatch(/identify the same database/);
  });

  it("rejects the same database when only query parameters differ", () => {
    const error = catchError(() =>
      assertSafeTestDatabaseConfig(
        DEV_POOL,
        "postgresql://user:pass@ep-alpha-123-pooler.c-3.ap-southeast-1.aws.neon.tech/neondb",
      ),
    );
    expect(error.message).toMatch(/identify the same database/);
  });

  it("rejects the same database in pooled and direct form regardless of which URL is which", () => {
    const one = catchError(() =>
      assertSafeTestDatabaseConfig(OTHER_BRANCH_DIRECT, OTHER_BRANCH_POOL),
    );
    expect(one.message).toMatch(/identify the same database/);

    const other = catchError(() =>
      assertSafeTestDatabaseConfig(OTHER_BRANCH_POOL, OTHER_BRANCH_DIRECT),
    );
    expect(other.message).toMatch(/identify the same database/);
  });

  it("accepts different Neon branches", () => {
    expect(() =>
      assertSafeTestDatabaseConfig(DEV_POOL, OTHER_BRANCH_POOL),
    ).not.toThrow();
    expect(() =>
      assertSafeTestDatabaseConfig(DEV_DIRECT, OTHER_BRANCH_DIRECT),
    ).not.toThrow();
  });

  it("accepts different database names", () => {
    expect(() =>
      assertSafeTestDatabaseConfig(DEV_POOL, OTHER_DBNAME),
    ).not.toThrow();
  });

  it("rejects missing test configuration", () => {
    const error = catchError(() => assertSafeTestDatabaseConfig(DEV_POOL, ""));
    expect(error.message).toMatch(/TEST_DATABASE_URL is not set/);
  });

  it("rejects missing development configuration", () => {
    const error = catchError(() =>
      assertSafeTestDatabaseConfig(undefined, OTHER_BRANCH_POOL),
    );
    expect(error.message).toMatch(/NEON_DATABASE_URL is not set/);
  });

  it("rejects malformed URLs instead of letting them through", () => {
    const badDev = catchError(() =>
      assertSafeTestDatabaseConfig("garbage", OTHER_BRANCH_POOL),
    );
    expect(badDev.message).toMatch(/could not safely determine/i);

    const badTest = catchError(() =>
      assertSafeTestDatabaseConfig(DEV_POOL, "garbage"),
    );
    expect(badTest.message).toMatch(/could not safely determine/i);
  });

  it("rejects URLs without a determinable database name", () => {
    const error = catchError(() =>
      assertSafeTestDatabaseConfig(DEV_POOL, "postgresql://user:pass@host"),
    );
    expect(error.message).toMatch(/could not safely determine/i);
  });

  it("never leaks credentials or connection URLs in error messages", () => {
    const error = catchError(() =>
      assertSafeTestDatabaseConfig(DEV_DIRECT, DEV_DIRECT),
    );
    expect(error.message).not.toContain("pass");
    expect(error.message).not.toContain("ep-alpha-123");
    expect(error.message).not.toContain("neon.tech");
    expect(error.message).not.toContain("postgresql://");
  });
});

describe("isNeonConnectionString (DEC-058)", () => {
  it("distinguishes managed Neon endpoints from standard TCP Postgres hosts", () => {
    expect(isNeonConnectionString(DEV_POOL)).toBe(true);
    expect(isNeonConnectionString(DEV_DIRECT)).toBe(true);
    expect(
      isNeonConnectionString(
        "postgresql://postgres:postgres@localhost:5432/commerce_core_test",
      ),
    ).toBe(false);
    expect(isNeonConnectionString("not-a-url")).toBe(false);
  });
});
