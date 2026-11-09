import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMock, constructorSpy } = vi.hoisted(() => {
  type SendPayload = {
    from: string;
    to: string;
    subject: string;
    html: string;
    text: string;
  };
  type SendResult = {
    data: unknown;
    error: unknown;
    headers: unknown;
  };

  return {
    sendMock: vi.fn<(payload: SendPayload) => Promise<SendResult>>(),
    constructorSpy: vi.fn<(key: string) => void>(),
  };
});

vi.mock("resend", () => {
  class ResendMock {
    emails = { send: sendMock };

    constructor(key: string) {
      constructorSpy(key);
    }
  }

  return { Resend: ResendMock, default: ResendMock };
});

import { formatPrice } from "@/lib/utils";
import type { OrderConfirmationData } from "@/modules/notifications/templates/order-confirmation";
import type { OrderLinkData } from "@/modules/notifications/templates/order-link";

const RECIPIENT = "buyer@example.com";
const SUBJECT = "Order ORD-1001 confirmed";
const LINK_SUBJECT = "Your order ORD-1002 link";
const LINK_TOKEN = "link-secret";
const API_KEY = "re_test_key";
const SENDER = "orders@example.com";
const SUCCESS: { data: unknown; error: unknown; headers: unknown } = {
  data: { id: "email_1" },
  error: null,
  headers: null,
};

function orderLinkData(): OrderLinkData {
  return {
    orderNumber: 1002,
    email: RECIPIENT,
    orderUrl: `https://shop.example/orders/1002?token=${LINK_TOKEN}`,
  };
}

function confirmationData(): OrderConfirmationData {
  return {
    orderNumber: 1001,
    email: RECIPIENT,
    createdAt: new Date("2026-02-03T10:20:00.000Z"),
    items: [
      {
        productName: "Analytical Engine",
        optionLabel: "Size: M",
        quantity: 2,
        unitPrice: 2500,
        lineTotal: 5000,
      },
    ],
    subtotal: 5000,
    shippingTotal: 500,
    total: 5500,
    shipping: {
      name: "Ada Lovelace",
      line1: "1 Analytical Way",
      line2: null,
      city: "London",
      region: null,
      postalCode: "SW1A 1AA",
      country: "GB",
    },
    orderUrl: "https://shop.example/orders/1001?token=secret-token",
    formatMoney: formatPrice,
  };
}

async function loadEmailService() {
  vi.resetModules();
  return import("@/modules/notifications/services/email-service");
}

function assertNoSensitiveOutput(calls: unknown[][]): void {
  const logged = JSON.stringify(calls);

  expect(logged).not.toContain(RECIPIENT);
  expect(logged).not.toContain(SUBJECT);
  expect(logged).not.toContain("ORD-1001");
  expect(logged).not.toContain(LINK_SUBJECT);
  expect(logged).not.toContain("ORD-1002");
  expect(logged).not.toContain("http");
  expect(logged).not.toContain("secret-token");
  expect(logged).not.toContain(LINK_TOKEN);
  expect(logged).not.toContain(API_KEY);
}

beforeEach(() => {
  sendMock.mockReset();
  constructorSpy.mockReset();
  vi.stubEnv("RESEND_API_KEY", API_KEY);
  vi.stubEnv("EMAIL_FROM", SENDER);
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sendOrderConfirmationEmail — success", () => {
  it("returns { sent: true } and sends from the configured sender", async () => {
    sendMock.mockResolvedValue(SUCCESS);
    const { sendOrderConfirmationEmail } = await loadEmailService();

    // Importing the module must not construct a client.
    expect(constructorSpy).not.toHaveBeenCalled();

    const result = await sendOrderConfirmationEmail(confirmationData());

    expect(result).toEqual({ sent: true });
    expect(constructorSpy).toHaveBeenCalledTimes(1);
    expect(constructorSpy).toHaveBeenCalledWith(API_KEY);
    expect(sendMock).toHaveBeenCalledTimes(1);

    const payload = sendMock.mock.calls[0][0];
    expect(payload.from).toBe(SENDER);
    expect(payload.to).toBe(RECIPIENT);
    expect(payload.subject).toBe(SUBJECT);
    expect(payload.html).toContain("ORD-1001");
    expect(payload.text).toContain("ORD-1001");
  });

  it("constructs the client once and reuses it across sends", async () => {
    sendMock.mockResolvedValue(SUCCESS);
    const { sendOrderConfirmationEmail } = await loadEmailService();

    await sendOrderConfirmationEmail(confirmationData());
    await sendOrderConfirmationEmail(confirmationData());

    expect(constructorSpy).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledTimes(2);
  });
});

describe("sendOrderConfirmationEmail — provider failures", () => {
  it("returns send_failed for an API error result without throwing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMock.mockResolvedValue({
      data: null,
      error: {
        name: "rate_limit_exceeded",
        message: `provider detail ${RECIPIENT} ${SUBJECT} https://shop.example/orders/1001?token=secret-token`,
        statusCode: 429,
      },
      headers: null,
    });
    const { sendOrderConfirmationEmail } = await loadEmailService();

    const result = await sendOrderConfirmationEmail(confirmationData());

    expect(result).toEqual({ sent: false, reason: "send_failed" });
    expect(errorSpy).toHaveBeenCalledWith(
      "Order confirmation email failed.",
      { type: "rate_limit_exceeded" },
    );
    assertNoSensitiveOutput(errorSpy.mock.calls);
  });

  it("returns send_failed when the SDK throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMock.mockRejectedValue(
      new Error(
        `provider exploded ${RECIPIENT} ${SUBJECT} https://shop.example/orders/1001?token=secret-token`,
      ),
    );
    const { sendOrderConfirmationEmail } = await loadEmailService();

    const result = await sendOrderConfirmationEmail(confirmationData());

    expect(result).toEqual({ sent: false, reason: "send_failed" });
    expect(errorSpy).toHaveBeenCalledWith(
      "Order confirmation email failed.",
      { type: "Error" },
    );
    assertNoSensitiveOutput(errorSpy.mock.calls);
  });
});

describe("sendOrderConfirmationEmail — configuration", () => {
  it("returns not_configured and never constructs a client without an API key", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { sendOrderConfirmationEmail } = await loadEmailService();

    const result = await sendOrderConfirmationEmail(confirmationData());

    expect(result).toEqual({ sent: false, reason: "not_configured" });
    expect(constructorSpy).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
    assertNoSensitiveOutput(errorSpy.mock.calls);
  });

  it("returns no_sender in production when EMAIL_FROM is unset", async () => {
    vi.stubEnv("EMAIL_FROM", "");
    vi.stubEnv("NODE_ENV", "production");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { sendOrderConfirmationEmail } = await loadEmailService();

    const result = await sendOrderConfirmationEmail(confirmationData());

    expect(result).toEqual({ sent: false, reason: "no_sender" });
    expect(sendMock).not.toHaveBeenCalled();
    assertNoSensitiveOutput(errorSpy.mock.calls);
  });

  it("falls back to onboarding@resend.dev outside production with one warning", async () => {
    vi.stubEnv("EMAIL_FROM", "");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    sendMock.mockResolvedValue(SUCCESS);
    const { sendOrderConfirmationEmail } = await loadEmailService();

    await sendOrderConfirmationEmail(confirmationData());
    await sendOrderConfirmationEmail(confirmationData());

    expect(sendMock.mock.calls[0][0].from).toBe("onboarding@resend.dev");
    expect(sendMock.mock.calls[1][0].from).toBe("onboarding@resend.dev");
    expect(warnSpy).toHaveBeenCalledTimes(1);
    assertNoSensitiveOutput(warnSpy.mock.calls);
  });
});

describe("sendOrderLinkEmail — success", () => {
  it("returns { sent: true } and sends the rendered replacement link", async () => {
    sendMock.mockResolvedValue(SUCCESS);
    const { sendOrderLinkEmail } = await loadEmailService();

    const result = await sendOrderLinkEmail(orderLinkData());

    expect(result).toEqual({ sent: true });
    expect(sendMock).toHaveBeenCalledTimes(1);

    const payload = sendMock.mock.calls[0][0];
    expect(payload.from).toBe(SENDER);
    expect(payload.to).toBe(RECIPIENT);
    expect(payload.subject).toBe(LINK_SUBJECT);
    expect(payload.html).toContain("ORD-1002");
    expect(payload.html).toContain(orderLinkData().orderUrl);
    expect(payload.text).toContain(orderLinkData().orderUrl);
  });

  it("reuses the same lazily-created client as the confirmation email", async () => {
    sendMock.mockResolvedValue(SUCCESS);
    const { sendOrderConfirmationEmail, sendOrderLinkEmail } =
      await loadEmailService();

    await sendOrderConfirmationEmail(confirmationData());
    await sendOrderLinkEmail(orderLinkData());

    expect(constructorSpy).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledTimes(2);
  });
});

describe("sendOrderLinkEmail — provider failures", () => {
  it("returns send_failed and logs only the provider error type", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMock.mockResolvedValue({
      data: null,
      error: {
        name: "rate_limit_exceeded",
        message: `provider detail ${RECIPIENT} ${LINK_SUBJECT} ${orderLinkData().orderUrl}`,
        statusCode: 429,
      },
      headers: null,
    });
    const { sendOrderLinkEmail } = await loadEmailService();

    const result = await sendOrderLinkEmail(orderLinkData());

    expect(result).toEqual({ sent: false, reason: "send_failed" });
    expect(errorSpy).toHaveBeenCalledWith("Order link email failed.", {
      type: "rate_limit_exceeded",
    });
    assertNoSensitiveOutput(errorSpy.mock.calls);
  });

  it("returns send_failed when the SDK throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendMock.mockRejectedValue(
      new Error(
        `provider exploded ${RECIPIENT} ${LINK_SUBJECT} ${orderLinkData().orderUrl}`,
      ),
    );
    const { sendOrderLinkEmail } = await loadEmailService();

    const result = await sendOrderLinkEmail(orderLinkData());

    expect(result).toEqual({ sent: false, reason: "send_failed" });
    expect(errorSpy).toHaveBeenCalledWith("Order link email failed.", {
      type: "Error",
    });
    assertNoSensitiveOutput(errorSpy.mock.calls);
  });
});

describe("sendOrderLinkEmail — configuration", () => {
  it("returns not_configured and never constructs a client without an API key", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { sendOrderLinkEmail } = await loadEmailService();

    const result = await sendOrderLinkEmail(orderLinkData());

    expect(result).toEqual({ sent: false, reason: "not_configured" });
    expect(constructorSpy).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
    assertNoSensitiveOutput(errorSpy.mock.calls);
  });
});
