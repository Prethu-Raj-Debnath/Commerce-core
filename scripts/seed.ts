/**
 * Seed entry point.
 *
 * Currently seeds the store administrator (DEC-028). Idempotent: re-running
 * never duplicates the admin. Domain/catalog seed data is added alongside the
 * issues that introduce those tables.
 */
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { pgErrorCode } from "@/lib/db/errors";
import { account, users } from "@/lib/db/schema";

async function seedAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME ?? "Admin";

  if (!email || !password) {
    console.info(
      "ADMIN_EMAIL / ADMIN_PASSWORD not set — skipping admin seed.",
    );
    return;
  }

  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing) {
    const needsPromotion =
      existing.role !== "admin" || !existing.emailVerified;

    if (needsPromotion) {
      await db
        .update(users)
        .set({ role: "admin", emailVerified: true, updatedAt: new Date() })
        .where(eq(users.id, existing.id));
      console.info(`Promoted existing user ${email} to admin.`);
    } else {
      console.info(`Admin ${email} already exists — nothing to do.`);
    }
    return;
  }

  // Hash with better-auth's own hasher so the credential account it expects
  // for `signIn.email` is valid. `emailVerified` is forced true so the seed
  // admin can sign in without an inbox (DEC-028).
  const passwordHash = await hashPassword(password);

  await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ name, email, emailVerified: true, role: "admin" })
      .returning();

    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: user.id,
      providerId: "credential",
      userId: user.id,
      password: passwordHash,
    });
  });

  console.info(`Created admin ${email}.`);
}

async function seed(): Promise<void> {
  await seedAdmin();
}

seed().catch((error: unknown) => {
  console.error("Database seed failed.", {
    name: error instanceof Error ? error.name : typeof error,
    code: pgErrorCode(error),
  });
  process.exitCode = 1;
});
