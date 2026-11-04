/**
 * Notifications module — transactional email via Resend (DEC-010).
 *
 * The only file that imports the Resend SDK, mirroring Payments' isolation
 * pattern (DEC-002). The client is created lazily on first send so importing
 * this module never requires `RESEND_API_KEY`.
 *
 * Logging: a failure logs a fixed message plus the provider error name only.
 * The recipient, subject, body, links, tokens, ids, and API keys never appear
 * in a log line. This function never throws.
 */
import { Resend } from "resend";

import type { OrderConfirmationData } from "../templates/order-confirmation";
import { renderOrderConfirmation } from "../templates/order-confirmation";

export type SendOrderConfirmationResult = {
  sent: boolean;
  reason?: string;
};

let resendClient: Resend | null = null;
let warnedMissingEmailFrom = false;

function getClient(apiKey: string): Resend {
  if (resendClient === null) {
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

/**
 * Same resolution rules as `src/lib/auth/index.ts`: `EMAIL_FROM` when set; in
 * production a missing sender is a skip (never a crash); outside production
 * fall back to Resend's sandbox sender with a one-time warning.
 */
function resolveEmailFrom(): string | null {
  const from = process.env.EMAIL_FROM;
  if (from) {
    return from;
  }

  if (process.env.NODE_ENV === "production") {
    console.error(
      "EMAIL_FROM is not set; skipping order confirmation email.",
    );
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

/** The provider error's name/type only — never its message or payload. */
function errorType(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string" &&
    error.name !== ""
  ) {
    return error.name;
  }

  return typeof error;
}

export async function sendOrderConfirmationEmail(
  data: OrderConfirmationData,
): Promise<SendOrderConfirmationResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error(
      "RESEND_API_KEY is not set; skipping order confirmation email.",
    );
    return { sent: false, reason: "not_configured" };
  }

  const from = resolveEmailFrom();
  if (from === null) {
    return { sent: false, reason: "no_sender" };
  }

  try {
    const rendered = renderOrderConfirmation(data);

    // The installed SDK (resend@6.18.1) resolves API failures as
    // `{ data: null, error: ErrorResponse }` instead of throwing, so both
    // outcomes are checked.
    const result = await getClient(apiKey).emails.send({
      from,
      to: data.email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    if (result.error !== null) {
      console.error("Order confirmation email failed.", {
        type: errorType(result.error),
      });
      return { sent: false, reason: "send_failed" };
    }

    return { sent: true };
  } catch (error) {
    console.error("Order confirmation email failed.", {
      type: errorType(error),
    });
    return { sent: false, reason: "send_failed" };
  }
}
