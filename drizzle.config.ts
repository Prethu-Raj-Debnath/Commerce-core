import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

if (!process.env.NEON_DATABASE_URL?.trim() && process.env.CI !== "true") {
  config({ path: process.env.DOTENV_CONFIG_PATH ?? ".env.local" });
}

const connectionString = process.env.NEON_DATABASE_URL?.trim();

if (!connectionString) {
  throw new Error(
    "NEON_DATABASE_URL must be set in the environment or configured env file.",
  );
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: connectionString },
  strict: true,
  verbose: true,
});
