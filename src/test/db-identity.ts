/**
 * Database identity for test-isolation safety checks.
 *
 * The test suite must never run against the development database. Comparing
 * connection strings as raw text is not enough: the same database can be
 * reached through different URLs — most commonly a Neon pooled endpoint
 * (`…-pooler.<region>.neon.tech`) and its direct counterpart (`…​.<region>.
 * neon.tech`). These functions reduce a connection URL to the identity that
 * matters — normalized endpoint host, port, and database name — so equivalent
 * URLs are recognised as the same database.
 *
 * Fail-closed by design: anything that cannot be safely identified (malformed
 * URL, missing database name, undecodable parts) returns `null`, and
 * `assertSafeTestDatabaseConfig` then refuses to run. Error messages never
 * include connection URLs or credentials.
 */

export type DatabaseIdentity = {
  host: string;
  port: string;
  database: string;
};

const DEFAULT_PG_PORT = "5432";
const NEON_HOST = /(^|\.)neon\.tech$/;

/**
 * Neon's pooled endpoints append `-pooler` to the endpoint id (the first DNS
 * label); the direct endpoint uses the same id without the suffix. Strip it so
 * both forms normalize to one identity. Non-Neon hosts are compared verbatim.
 */
function normalizeHost(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!NEON_HOST.test(host)) {
    return host;
  }
  const labels = host.split(".");
  labels[0] = labels[0].replace(/-pooler$/, "");
  return labels.join(".");
}

function decodeDatabaseName(pathname: string): string | null {
  if (!pathname.startsWith("/")) {
    return null;
  }
  const raw = pathname.slice(1);
  if (raw === "" || raw.includes("/")) {
    return null;
  }
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Reduce a PostgreSQL connection URL to its database identity, or `null` when
 * the identity cannot be safely determined (caller must fail closed).
 */
export function parseDatabaseIdentity(
  connectionString: string,
): DatabaseIdentity | null {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return null;
  }

  const host = normalizeHost(url.hostname);
  const database = decodeDatabaseName(url.pathname);
  if (!host || !database) {
    return null;
  }

  return { host, port: url.port || DEFAULT_PG_PORT, database };
}

export function isSameDatabase(
  a: DatabaseIdentity,
  b: DatabaseIdentity,
): boolean {
  return a.host === b.host && a.port === b.port && a.database === b.database;
}

/**
 * Guard for the test run: throw unless the development and test URLs are both
 * configured, identifiable, and resolve to different databases. Messages are
 * deliberately free of URLs and credentials.
 */
export function assertSafeTestDatabaseConfig(
  devUrl: string | undefined,
  testUrl: string | undefined,
): void {
  if (!testUrl) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Integration tests need a dedicated Neon branch.",
    );
  }
  if (!devUrl) {
    throw new Error(
      "NEON_DATABASE_URL is not set. Cannot verify the test database is distinct from the development database — refusing to run tests.",
    );
  }

  const dev = parseDatabaseIdentity(devUrl);
  const test = parseDatabaseIdentity(testUrl);
  if (!dev || !test) {
    throw new Error(
      "Could not safely determine database identity from NEON_DATABASE_URL or TEST_DATABASE_URL — refusing to run tests.",
    );
  }

  if (isSameDatabase(dev, test)) {
    throw new Error(
      "TEST_DATABASE_URL and NEON_DATABASE_URL identify the same database — refusing to run tests against the development database.",
    );
  }
}
