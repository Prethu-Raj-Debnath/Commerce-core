/**
 * Intentionally empty baseline seed.
 *
 * Seed domain data only after the Commerce Data Model is introduced in Issue #4.
 * This command exists now so all seeds use one explicit, repeatable entry point.
 */
async function seed() {
  console.info("No seed data defined yet.");
}

seed().catch((error: unknown) => {
  console.error("Database seed failed.", error);
  process.exitCode = 1;
});
