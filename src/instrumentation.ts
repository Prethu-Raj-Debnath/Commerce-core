/**
 * Fails production startup fast when required configuration is missing or
 * malformed (DEC-055). Scoped strictly to `VERCEL_ENV === "production"` so
 * Vercel Preview builds and local `pnpm build && pnpm start` are never blocked,
 * and skipped during the build phase itself.
 */
export async function register(): Promise<void> {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NODE_ENV !== "production" ||
    process.env.VERCEL_ENV !== "production" ||
    process.env.NEXT_PHASE === "phase-production-build"
  ) {
    return;
  }

  const { findEnvProblems } = await import("@/lib/config/env-check");
  const problems = findEnvProblems(process.env);

  if (problems.length > 0) {
    throw new Error(
      "Invalid production configuration:\n- " + problems.join("\n- "),
    );
  }
}
