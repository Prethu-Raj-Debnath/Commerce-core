/**
 * Shared helpers for catalog seed scripts.
 */

/**
 * A failure whose message is safe to print. Arbitrary errors (database,
 * Cloudinary, network internals) may carry connection details, so only this
 * class's messages reach the console at the top level.
 */
export class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedError";
  }
}

/**
 * Never print connection strings, hosts, keys, or emails. These guards only
 * ever produce fixed messages.
 */
export function assertSafeEnvironment(): void {
  if (process.env.NODE_ENV === "production") {
    throw new SeedError(
      "Refusing to run the demo catalog seed with NODE_ENV=production.",
    );
  }

  const activeDatabase = process.env.NEON_DATABASE_URL;
  const testDatabase = process.env.TEST_DATABASE_URL;

  if (
    activeDatabase !== undefined &&
    testDatabase !== undefined &&
    activeDatabase === testDatabase
  ) {
    throw new SeedError(
      "Refusing to run the demo catalog seed against the test database.",
    );
  }
}
