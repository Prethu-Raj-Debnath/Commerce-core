import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle"; // corrected path — confirmed against current docs
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
import { Resend } from "resend";

import { db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import {
  renderResetPasswordEmail,
  renderVerifyEmail,
} from "@/modules/notifications/templates/auth-emails";

const resend = new Resend(process.env.RESEND_API_KEY);

let warnedMissingEmailFrom = false;

function resolveEmailFrom(): string | null {
  const from = process.env.EMAIL_FROM;
  if (from) {
    return from;
  }

  if (process.env.NODE_ENV === "production") {
    console.error("EMAIL_FROM is not set; skipping email send.");
    return null;
  }

  if (!warnedMissingEmailFrom) {
    warnedMissingEmailFrom = true;
    console.warn(
      'EMAIL_FROM is not set; falling back to "onboarding@resend.dev".',
    );
  }

  return "onboarding@resend.dev";
}

function sendEmail(options: {
  to: string;
  subject: string;
  html: string;
  text: string;
}) {
  // Deliberately not awaited — avoids timing-attack surface on auth endpoints.
  // Scheduled with `after()` so serverless runtimes finish the send after the
  // response; `after()` throws outside a request scope, so fall back to firing
  // the task without awaiting it.
  const from = resolveEmailFrom();
  if (!from) {
    return;
  }

  const task = () =>
    resend.emails
      .send({ from, ...options })
      .then((result) => {
        if (result.error !== null) {
          console.error("Failed to send email:", { name: result.error.name });
        }
      })
      .catch((err) => {
        console.error("Failed to send email:", {
          name: err instanceof Error ? err.name : typeof err,
        });
      });

  try {
    after(task);
  } catch {
    void task();
  }
}

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,

  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { ...schema, user: schema.users },
  }),

  // CRITICAL: users.id is a native Postgres `uuid` column with
  // `defaultRandom()`, but session/account/verification.id are `text` with
  // NO db-level default (DEC-022). A global `generateId: "uuid"` would work
  // but makes better-auth always generate the value in JS and override
  // `users.id`'s own defaultRandom() — dead code, and inconsistent with
  // every other UUID PK in the schema, which relies on defaultRandom().
  // This callback only special-cases `user`: `false` defers to Postgres's
  // own default, matching every other table. session/account/verification
  // still get an explicit UUID-formatted string (documented pattern), same
  // as the global option would give them — DEC-022's `text` column type is
  // untouched either way. See DEC-025.
  advanced: {
    database: {
      generateId: (options) => {
        if (options.model === "user" || options.model === "users") {
          return false; // let Postgres's defaultRandom() generate it
        }
        return crypto.randomUUID(); // session, account, verification
      },
    },
  },

  user: {
    additionalFields: {
      role: {
        type: "string",
        input: false, // server-owned — prevents signup payload from self-granting admin
      },
    },
  },

  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
    },
  },

  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"], // DEC-023
    },
  },

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true, // DEC-023
    revokeSessionsOnPasswordReset: true, // DEC-023
    sendResetPassword: async ({ user, url }) => {
      const rendered = renderResetPasswordEmail(url);
      sendEmail({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    },
  },

  emailVerification: {
    sendOnSignUp: true, // DEC-023
    autoSignInAfterVerification: true, // DEC-023
    sendVerificationEmail: async ({ user, url }) => {
      const rendered = renderVerifyEmail(url);
      sendEmail({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    },
  },

  plugins: [nextCookies()], // must be last
});