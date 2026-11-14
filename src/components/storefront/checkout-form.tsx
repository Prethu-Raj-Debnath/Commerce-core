"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { countries } from "@/lib/countries";

const GENERIC_ERROR = "Something went wrong. Please try again.";
const CONFLICT_ERROR =
  "A payment for your cart is already in progress. Please finish it, or wait a few minutes and try again.";
const PAYMENT_IN_PROGRESS_ERROR =
  "Your previous payment is still being confirmed. If you already paid, check your email or your orders; otherwise wait a few minutes and try again.";
const CHECKOUT_IN_PROGRESS_ERROR =
  "Another checkout for this cart is in progress. Please wait a moment and try again.";
const BAD_REQUEST_ERROR = "Please check your details and try again.";
const UNPROCESSABLE_FALLBACK =
  "Your cart can't be checked out. Review it and try again.";
const PROVIDER_ERROR =
  "We couldn't reach the payment provider. Please try again.";

export type CheckoutFormValues = {
  email: string;
  /**
   * Guest-only typo guard. It is never sent to the server; the checkout schema
   * receives only the confirmed email.
   */
  confirmEmail: string;
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Only the error message survives — raw server bodies are never rendered. */
async function readServerMessage(response: Response): Promise<string | null> {
  try {
    const payload: unknown = await response.json();
    if (isRecord(payload) && isRecord(payload.error)) {
      const message = payload.error.message;
      return typeof message === "string" ? message : null;
    }
  } catch {
    return null;
  }
  return null;
}

function mapError(status: number, serverMessage: string | null): string {
  if (status === 400) {
    return BAD_REQUEST_ERROR;
  }
  if (status === 409) {
    if (serverMessage === "Payment in progress.") {
      return PAYMENT_IN_PROGRESS_ERROR;
    }
    if (serverMessage === "Checkout in progress.") {
      return CHECKOUT_IN_PROGRESS_ERROR;
    }
    return CONFLICT_ERROR;
  }
  if (status === 422) {
    return serverMessage ?? UNPROCESSABLE_FALLBACK;
  }
  if (status === 502) {
    return PROVIDER_ERROR;
  }
  return GENERIC_ERROR;
}

/**
 * Form-level validation shared by the component and its unit tests. Guests
 * must confirm their email because a typo strands the order without an
 * account; a signed-in user's address comes from the session.
 *
 * Confirmation compares trimmed, case-insensitive values because checkout
 * normalises the email to lowercase — a case-only difference is not a typo.
 * Returning a message is what blocks submission; this function never sends.
 */
export function validateCheckoutForm(
  values: CheckoutFormValues,
  isGuest: boolean,
): string | null {
  if (values.email.trim() === "" || !values.email.includes("@")) {
    return "Enter an email address that contains @.";
  }
  if (isGuest) {
    if (values.confirmEmail.trim() === "") {
      return "Confirm your email address.";
    }
    if (
      values.confirmEmail.trim().toLowerCase() !==
      values.email.trim().toLowerCase()
    ) {
      return "Email addresses do not match.";
    }
  }
  if (values.name.trim() === "") {
    return "Enter your full name.";
  }
  if (values.line1.trim() === "") {
    return "Enter your address.";
  }
  if (values.city.trim() === "") {
    return "Enter your city.";
  }
  if (values.postalCode.trim() === "") {
    return "Enter your postal code.";
  }
  if (!/^[A-Za-z]{2}$/.test(values.country.trim())) {
    return "Enter a two-letter country code, e.g. US.";
  }
  return null;
}

function buildRequestBody(values: CheckoutFormValues): {
  email: string;
  shipping: Record<string, string>;
} {
  const line2 = values.line2.trim();
  const region = values.region.trim();

  return {
    email: values.email.trim(),
    shipping: {
      name: values.name.trim(),
      line1: values.line1.trim(),
      ...(line2 === "" ? {} : { line2 }),
      city: values.city.trim(),
      ...(region === "" ? {} : { region }),
      postalCode: values.postalCode.trim(),
      country: values.country.trim().toUpperCase(),
    },
  };
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Checkout form (DEC-031, DEC-036). Sends only the customer's email and
 * shipping address; prices, totals, and session data stay server-side and this
 * component never computes or stores them.
 *
 * Double-submit safety: a ref guard plus the disabled state ignore a second
 * submit while one is in flight. On success the controls stay disabled because
 * the page is navigating to the provider; they are re-enabled only after an
 * error.
 */
export function CheckoutForm({
  defaultEmail,
  isGuest,
}: {
  defaultEmail: string;
  isGuest: boolean;
}) {
  const [values, setValues] = useState<CheckoutFormValues>({
    email: defaultEmail,
    confirmEmail: "",
    name: "",
    line1: "",
    line2: "",
    city: "",
    region: "",
    postalCode: "",
    country: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const alertRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    if (error !== null) {
      alertRef.current?.focus();
    }
  }, [error]);

  function update(field: keyof CheckoutFormValues, value: string): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (inFlight.current) {
      return;
    }

    const validationError = validateCheckoutForm(values, isGuest);
    if (validationError !== null) {
      setError(validationError);
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildRequestBody(values)),
      });

      if (!response.ok) {
        setError(mapError(response.status, await readServerMessage(response)));
        inFlight.current = false;
        setSubmitting(false);
        return;
      }

      const payload: unknown = await response.json();
      const redirectUrl =
        isRecord(payload) && typeof payload.redirectUrl === "string"
          ? payload.redirectUrl
          : null;

      if (redirectUrl !== null && isHttpsUrl(redirectUrl)) {
        window.location.assign(redirectUrl);
        return;
      }

      setError(GENERIC_ERROR);
      inFlight.current = false;
      setSubmitting(false);
    } catch {
      setError(GENERIC_ERROR);
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {error !== null && (
        <p
          ref={alertRef}
          role="alert"
          tabIndex={-1}
          className="text-sm text-destructive"
        >
          {error}
        </p>
      )}

      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold">Contact</legend>

        <div className="space-y-1">
          <label htmlFor="checkout-email" className="text-sm font-medium">
            Email
          </label>
          <Input
            id="checkout-email"
            type="email"
            autoComplete="email"
            value={values.email}
            onChange={(event) => update("email", event.target.value)}
            disabled={submitting}
          />
        </div>

        {isGuest && (
          <>
            <div className="space-y-1">
              <label
                htmlFor="checkout-confirm-email"
                className="text-sm font-medium"
              >
                Confirm email
              </label>
              <Input
                id="checkout-confirm-email"
                type="email"
                autoComplete="off"
                value={values.confirmEmail}
                onChange={(event) => update("confirmEmail", event.target.value)}
                disabled={submitting}
              />
              <p className="text-sm text-muted-foreground">
                We use this address to send your order link.
              </p>
            </div>

            <p className="text-sm text-muted-foreground">
              Have an account?{" "}
              <Link
                href="/sign-in?callbackUrl=%2Fcheckout"
                className="underline hover:text-foreground"
              >
                Sign in
              </Link>
            </p>
          </>
        )}
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold">Shipping address</legend>

        <div className="space-y-1">
          <label htmlFor="checkout-name" className="text-sm font-medium">
            Full name
          </label>
          <Input
            id="checkout-name"
            type="text"
            autoComplete="name"
            value={values.name}
            onChange={(event) => update("name", event.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="checkout-country" className="text-sm font-medium">
            Country
          </label>
          <select
            id="checkout-country"
            autoComplete="country"
            value={values.country}
            onChange={(event) => update("country", event.target.value)}
            disabled={submitting}
            className="h-10 w-full rounded-lg border border-input bg-transparent px-3 text-sm"
          >
            <option value="">Select a country</option>
            {countries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="checkout-line1" className="text-sm font-medium">
            Address line 1
          </label>
          <Input
            id="checkout-line1"
            type="text"
            autoComplete="address-line1"
            value={values.line1}
            onChange={(event) => update("line1", event.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="checkout-line2" className="text-sm font-medium">
            Address line 2 (optional)
          </label>
          <Input
            id="checkout-line2"
            type="text"
            autoComplete="address-line2"
            value={values.line2}
            onChange={(event) => update("line2", event.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="checkout-city" className="text-sm font-medium">
              City
            </label>
            <Input
              id="checkout-city"
              type="text"
              autoComplete="address-level2"
              value={values.city}
              onChange={(event) => update("city", event.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="checkout-region" className="text-sm font-medium">
              State / region (optional)
            </label>
            <Input
              id="checkout-region"
              type="text"
              autoComplete="address-level1"
              value={values.region}
              onChange={(event) => update("region", event.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="checkout-postal-code"
              className="text-sm font-medium"
            >
              Postal code
            </label>
            <Input
              id="checkout-postal-code"
              type="text"
              autoComplete="postal-code"
              value={values.postalCode}
              onChange={(event) => update("postalCode", event.target.value)}
              disabled={submitting}
            />
          </div>
        </div>
      </fieldset>

      <Button type="submit" size="lg" className="w-full" disabled={submitting}>
        Continue to payment
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        You&apos;ll enter your payment details securely on the next step.
      </p>
    </form>
  );
}
