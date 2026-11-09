/**
 * Notifications module — transactional email via Resend (DEC-010, DEC-054).
 *
 * The only file that imports the Resend SDK, mirroring Payments' isolation
 * pattern (DEC-002). The client is created lazily on first send so importing
 * this module never requires `RESEND_API_KEY`.
 *
 * Logging: a failure logs a fixed message plus the provider error name only.
 * The recipient, subject, body, links, tokens, ids, and API keys never appear
 * in a log line. These functions never throw.
 */
import { Resend } from "resend";

import type { OrderConfirmationData } from "../templates/order-confirmation";
import { renderOrderConfirmation } from "../templates/order-confirmation";
import type { OrderLinkData } from "../templates/order-link";
import { renderOrderLink } from "../templates/order-link";

export type SendTransactionalEmailResult = {
  sent: boolean;
  reason?: string;
};

/** Kept as an alias for callers written against the original name. */
export type SendOrderConfirmationResult = SendTransactionalEmailResult;
export type SendOrderLinkResult = SendTransactionalEmailResult;

type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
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
function resolveEmailFrom(label: string): string | null {
  const from = process.env.EMAIL_FROM;
  if (from) {
    return from;
  }

  if (process.env.NODE_ENV === "production") {
    console.error(`EMAIL_FROM is not set; skipping ${label}.`);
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

async function sendPreparedEmail(
  to: string,
  label: string,
  render: () => RenderedEmail,
): Promise<SendTransactionalEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error(`RESEND_API_KEY is not set; skipping ${label}.`);
    return { sent: false, reason: "not_configured" };
  }

  const from = resolveEmailFrom(label);
  if (from === null) {
    return { sent: false, reason: "no_sender" };
  }

  try {
    const rendered = render();

    // The installed SDK (resend@6.18.1) resolves API failures as
    // `{ data: null, error: ErrorResponse }` instead of throwing, so both
    // outcomes are checked.
    const result = await getClient(apiKey).emails.send({
      from,
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    if (result.error !== null) {
      console.error(`${label} failed.`, {
        type: errorType(result.error),
      });
      return { sent: false, reason: "send_failed" };
    }

    return { sent: true };
  } catch (error) {
    console.error(`${label} failed.`, {
      type: errorType(error),
    });
    return { sent: false, reason: "send_failed" };
  }
}

export async function sendOrderConfirmationEmail(
  data: OrderConfirmationData,
): Promise<SendOrderConfirmationResult> {
  return sendPreparedEmail(
    data.email,
    "Order confirmation email",
    () => renderOrderConfirmation(data),
  );
}

/**
 * Send a replacement link for a guest order (DEC-054). The caller has already
 * claimed the resend cooldown in Orders and built the tokenized URL; this
 * function only renders and sends it, with the same configuration and logging
 * rules as the confirmation email.
 */
export async function sendOrderLinkEmail(
  data: OrderLinkData,
): Promise<SendOrderLinkResult> {
  return sendPreparedEmail(data.email, "Order link email", () =>
    renderOrderLink(data),
  );
}
