import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import CustomerDetailPage from "@/app/(admin)/admin/customers/[id]/page";
import CustomersPage from "@/app/(admin)/admin/customers/page";
import { db } from "@/lib/db/client";
import { orderItems, orders, products, users, variants } from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
import {
  getAdminCustomerDetail,
  listAdminCustomers,
} from "@/modules/customers/services/customer-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

type OrderStatus = (typeof orders.$inferSelect)["status"];

let sequence = 0;

async function makeUser(
  options: {
    name?: string;
    email?: string;
    role?: "customer" | "admin";
    emailVerified?: boolean;
    createdAt?: Date;
  } = {},
) {
  const label = `cust${++sequence}`;
  const [user] = await db
    .insert(users)
    .values({
      name: options.name ?? `Customer ${label}`,
      email: options.email ?? `${label}@example.com`,
      emailVerified: options.emailVerified ?? true,
      role: options.role ?? "customer",
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
    })
    .returning();
  return user;
}

async function insertOrder(
  options: {
    userId: string | null;
    status: OrderStatus;
    total?: number;
    email?: string;
    createdAt?: Date;
  },
) {
  const total = options.total ?? 1000;

  const [order] = await db
    .insert(orders)
    .values({
      user_id: options.userId,
      email: options.email ?? `order-${++sequence}@example.com`,
      status: options.status,
      subtotal: total,
      shipping_total: 0,
      total,
      shipping_name: "Customer Buyer",
      shipping_line1: "1 Customer Street",
      shipping_city: "London",
      shipping_postal_code: "SW1A 1AA",
      shipping_country: "GB",
      ...(options.createdAt ? { created_at: options.createdAt } : {}),
    })
    .returning({
      id: orders.id,
      orderNumber: orders.order_number,
      status: orders.status,
      total: orders.total,
      createdAt: orders.created_at,
    });

  return order;
}

async function makeVariant() {
  const label = `custv${++sequence}`;
  const [product] = await db
    .insert(products)
    .values({
      name: `Customer Product ${label}`,
      slug: `customer-product-${label}`,
      status: "published",
    })
    .returning();

  const [variant] = await db
    .insert(variants)
    .values({
      product_id: product.id,
      sku: `CUSTOMER-${label}`,
      price: 500,
    })
    .returning();

  return variant;
}

async function addOrderItem(orderId: string, quantity: number) {
  const variant = await makeVariant();
  await db.insert(orderItems).values({
    order_id: orderId,
    variant_id: variant.id,
    product_name: "Customer Product",
    variant_sku: variant.sku,
    unit_price: 500,
    quantity,
  });
}

function adminSession() {
  return {
    user: {
      id: "usr_admin_1",
      email: "admin@example.com",
      name: "Admin User",
      role: "admin",
    },
    session: { id: "sess_admin_1", userId: "usr_admin_1" },
  };
}

function customerSession() {
  return {
    user: {
      id: "usr_customer_1",
      email: "customer@example.com",
      name: "Customer User",
      role: "customer",
    },
    session: { id: "sess_customer_1", userId: "usr_customer_1" },
  };
}

/** redirect() rejects with a Next-managed digest containing NEXT_REDIRECT. */
async function expectRedirect(
  promise: Promise<unknown>,
  destination: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toContain("NEXT_REDIRECT");
  expect(digest).toContain(destination);
}

/** notFound() rejects with a Next-managed 404 digest. */
async function expectNotFound(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toMatch(/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND/);
  expect(digest).toContain("404");
}

async function renderCustomersPage(
  params: { search?: string } = {},
): Promise<string> {
  return renderToStaticMarkup(
    await CustomersPage({ searchParams: Promise.resolve(params) }),
  );
}

async function renderCustomerDetail(id: string): Promise<string> {
  return renderToStaticMarkup(
    await CustomerDetailPage({ params: Promise.resolve({ id }) }),
  );
}

describe("listAdminCustomers", () => {
  it("lists customers only, newest first, with completed spend aggregated", async () => {
    const oldest = await makeUser({
      name: "Oldest Customer",
      createdAt: new Date("2025-12-01T12:00:00.000Z"),
    });
    const middle = await makeUser({
      name: "Middle Customer",
      createdAt: new Date("2026-01-01T12:00:00.000Z"),
    });
    const newest = await makeUser({
      name: "Newest Customer",
      createdAt: new Date("2026-02-01T12:00:00.000Z"),
    });
    const admin = await makeUser({
      name: "Admin User",
      role: "admin",
      createdAt: new Date("2026-03-01T12:00:00.000Z"),
    });

    await insertOrder({ userId: middle.id, status: "paid", total: 1000 });
    await insertOrder({ userId: middle.id, status: "shipped", total: 2000 });
    await insertOrder({ userId: middle.id, status: "delivered", total: 3000 });
    await insertOrder({ userId: middle.id, status: "pending", total: 400 });
    await insertOrder({ userId: middle.id, status: "cancelled", total: 500 });
    await insertOrder({ userId: newest.id, status: "paid", total: 5000 });

    const customers = await listAdminCustomers(db);

    expect(customers.map((customer) => customer.id)).toEqual([
      newest.id,
      middle.id,
      oldest.id,
    ]);

    const middleSummary = customers.find(
      (customer) => customer.id === middle.id,
    );
    expect(middleSummary).toMatchObject({
      name: "Middle Customer",
      role: "customer",
      orderCount: 3,
      totalSpent: 1000 + 2000 + 3000,
    });

    const newestSummary = customers.find(
      (customer) => customer.id === newest.id,
    );
    expect(newestSummary?.orderCount).toBe(1);
    expect(newestSummary?.totalSpent).toBe(5000);

    expect(customers.find((customer) => customer.id === oldest.id)).toMatchObject(
      {
        orderCount: 0,
        totalSpent: 0,
      },
    );
    expect(customers.some((customer) => customer.id === admin.id)).toBe(false);
  });

  it("searches name and email case-insensitively and trims the term", async () => {
    const alice = await makeUser({
      name: "Alice Smith",
      email: "alice@example.com",
      createdAt: new Date("2026-01-03T12:00:00.000Z"),
    });
    const bob = await makeUser({
      name: "Bob Jones",
      email: "bob@work.example",
      createdAt: new Date("2026-01-02T12:00:00.000Z"),
    });
    const carol = await makeUser({
      name: "Carol White",
      email: "carol@example.com",
      createdAt: new Date("2026-01-01T12:00:00.000Z"),
    });

    const byName = await listAdminCustomers(db, "  ALICE  ");
    expect(byName.map((customer) => customer.id)).toEqual([alice.id]);

    const byEmail = await listAdminCustomers(db, "example.com");
    expect(byEmail.map((customer) => customer.id)).toEqual([
      alice.id,
      carol.id,
    ]);

    const bySurname = await listAdminCustomers(db, "jones");
    expect(bySurname.map((customer) => customer.id)).toEqual([bob.id]);

    const noMatch = await listAdminCustomers(db, "nobody-here");
    expect(noMatch).toEqual([]);

    const blank = await listAdminCustomers(db, "   ");
    expect(blank.map((customer) => customer.id)).toEqual([
      alice.id,
      bob.id,
      carol.id,
    ]);
  });

  it("applies limit and offset in newest-first order", async () => {
    const created = [];
    for (let index = 0; index < 5; index += 1) {
      created.push(
        await makeUser({
          name: `Paged Customer ${index}`,
          createdAt: new Date(
            new Date("2026-01-01T12:00:00.000Z").getTime() +
              index * 60_000,
          ),
        }),
      );
    }
    const newestFirst = [...created].reverse();

    const firstPage = await listAdminCustomers(db, undefined, 2, 0);
    const secondPage = await listAdminCustomers(db, undefined, 2, 2);

    expect(firstPage.map((customer) => customer.id)).toEqual([
      newestFirst[0].id,
      newestFirst[1].id,
    ]);
    expect(secondPage.map((customer) => customer.id)).toEqual([
      newestFirst[2].id,
      newestFirst[3].id,
    ]);
  });
});

describe("getAdminCustomerDetail", () => {
  it("returns the profile, every order, per-order item counts, and completed totals", async () => {
    const customer = await makeUser({
      name: "Detail Customer",
      email: "detail@example.com",
      emailVerified: false,
      createdAt: new Date("2026-01-01T12:00:00.000Z"),
    });

    const delivered = await insertOrder({
      userId: customer.id,
      status: "delivered",
      total: 3000,
      createdAt: new Date("2026-01-01T12:00:00.000Z"),
    });
    const shipped = await insertOrder({
      userId: customer.id,
      status: "shipped",
      total: 2000,
      createdAt: new Date("2026-01-02T12:00:00.000Z"),
    });
    const paid = await insertOrder({
      userId: customer.id,
      status: "paid",
      total: 1000,
      createdAt: new Date("2026-01-03T12:00:00.000Z"),
    });
    const cancelled = await insertOrder({
      userId: customer.id,
      status: "cancelled",
      total: 500,
      createdAt: new Date("2026-01-04T12:00:00.000Z"),
    });
    const pending = await insertOrder({
      userId: customer.id,
      status: "pending",
      total: 400,
      createdAt: new Date("2026-01-05T12:00:00.000Z"),
    });

    await addOrderItem(paid.id, 2);
    await addOrderItem(paid.id, 3);
    await addOrderItem(pending.id, 1);

    const detail = await getAdminCustomerDetail(db, customer.id);
    if (detail === null) {
      throw new Error("Expected the customer detail fixture to exist.");
    }

    expect(detail).toMatchObject({
      id: customer.id,
      name: "Detail Customer",
      email: "detail@example.com",
      emailVerified: false,
      role: "customer",
      totalSpent: 3000 + 2000 + 1000,
      orderCount: 3,
    });

    expect(detail.orders.map((order) => order.orderNumber)).toEqual([
      pending.orderNumber,
      cancelled.orderNumber,
      paid.orderNumber,
      shipped.orderNumber,
      delivered.orderNumber,
    ]);

    const byNumber = new Map(
      detail.orders.map((order) => [order.orderNumber, order]),
    );
    expect(byNumber.get(paid.orderNumber)?.itemCount).toBe(5);
    expect(byNumber.get(pending.orderNumber)?.itemCount).toBe(1);
    expect(byNumber.get(delivered.orderNumber)?.itemCount).toBe(0);
    expect(byNumber.get(paid.orderNumber)?.status).toBe("paid");
    expect(byNumber.get(paid.orderNumber)?.total).toBe(1000);
  });

  it("returns empty order history and zero totals for a customer with no orders", async () => {
    const customer = await makeUser({ name: "No Orders" });

    const detail = await getAdminCustomerDetail(db, customer.id);

    expect(detail).not.toBeNull();
    expect(detail?.orders).toEqual([]);
    expect(detail?.totalSpent).toBe(0);
    expect(detail?.orderCount).toBe(0);
  });

  it("returns null for an unknown user id", async () => {
    const detail = await getAdminCustomerDetail(
      db,
      "00000000-0000-4000-8000-000000000000",
    );

    expect(detail).toBeNull();
  });

  it("returns null and 404s for an admin account", async () => {
    const admin = await makeUser({ name: "Admin Profile", role: "admin" });

    expect(await getAdminCustomerDetail(db, admin.id)).toBeNull();

    getSession.mockResolvedValue(adminSession());

    await expectNotFound(renderCustomerDetail(admin.id));
  });
});

describe("Admin customers list page", () => {
  it("renders customer rows, totals, and links to the detail page", async () => {
    const customer = await makeUser({
      name: "Alice Smith",
      email: "alice@example.com",
    });
    await insertOrder({ userId: customer.id, status: "paid", total: 12500 });
    await insertOrder({ userId: customer.id, status: "pending", total: 700 });

    getSession.mockResolvedValue(adminSession());

    const html = await renderCustomersPage();

    expect(html).toContain("Customers");
    expect(html).toContain("Alice Smith");
    expect(html).toContain("alice@example.com");
    expect(html).toContain(`href="/admin/customers/${customer.id}"`);
    expect(html).toContain("Total Orders");
    expect(html).toContain("Total Spent");
    expect(html).toContain(formatPrice(12500));
    expect(html).toContain('placeholder="Search by name or email"');
  });

  it("filters by the search parameter and shows a no-match state", async () => {
    const alice = await makeUser({
      name: "Alice Smith",
      email: "alice@example.com",
    });
    const bob = await makeUser({ name: "Bob Jones", email: "bob@example.com" });

    getSession.mockResolvedValue(adminSession());

    const filtered = await renderCustomersPage({ search: "alice" });
    expect(filtered).toContain(`href="/admin/customers/${alice.id}"`);
    expect(filtered).not.toContain(`href="/admin/customers/${bob.id}"`);

    const empty = await renderCustomersPage({ search: "zzz-no-match" });
    expect(empty).toContain("No customers match “zzz-no-match”.");
    expect(empty).not.toContain(`href="/admin/customers/${alice.id}"`);
  });
});

describe("Admin customer detail page", () => {
  it("renders the profile, summary stats, and order history", async () => {
    const customer = await makeUser({
      name: "Detail Customer",
      email: "detail@example.com",
      emailVerified: true,
      createdAt: new Date("2026-01-01T12:00:00.000Z"),
    });
    const paid = await insertOrder({
      userId: customer.id,
      status: "paid",
      total: 12000,
    });
    const pending = await insertOrder({
      userId: customer.id,
      status: "pending",
      total: 800,
    });
    await addOrderItem(paid.id, 2);
    await addOrderItem(paid.id, 1);
    await addOrderItem(pending.id, 1);

    getSession.mockResolvedValue(adminSession());

    const html = await renderCustomerDetail(customer.id);

    expect(html).toContain("Detail Customer");
    expect(html).toContain("detail@example.com");
    expect(html).toContain("Verified");
    expect(html).toContain("Customer");
    expect(html).toContain("Member since");
    expect(html).toContain("Total Spent");
    expect(html).toContain(formatPrice(12000));
    expect(html).toContain("Completed Orders");

    expect(html).toContain(`#ORD-${paid.orderNumber}`);
    expect(html).toContain(`#ORD-${pending.orderNumber}`);
    expect(html).toContain("Paid");
    expect(html).toContain("Pending");
    expect(html).toContain("3 items");
    expect(html).toContain("1 item");
    expect(html).toContain('href="/admin/customers"');
  });

  it("renders the empty state when the customer has no orders", async () => {
    const customer = await makeUser({ name: "No Orders Customer" });

    getSession.mockResolvedValue(adminSession());

    const html = await renderCustomerDetail(customer.id);

    expect(html).toContain("This customer has no orders yet.");
    expect(html).toContain("Completed Orders");
  });

  it("calls notFound for an unknown customer", async () => {
    getSession.mockResolvedValue(adminSession());

    await expectNotFound(
      renderCustomerDetail("00000000-0000-4000-8000-000000000000"),
    );
  });
});

describe("Admin customer page authorization", () => {
  it("renders 403 and no customer data for authenticated non-admins", async () => {
    await makeUser({ name: "Hidden Customer" });
    getSession.mockResolvedValue(customerSession());

    const listHtml = await renderCustomersPage();

    expect(listHtml).toContain("403 — Access Denied");
    expect(listHtml).not.toContain("Hidden Customer");
    expect(listHtml).not.toContain("Total Spent");
  });

  it("renders 403 on the detail page for authenticated non-admins", async () => {
    const customer = await makeUser({ name: "Hidden Detail" });
    getSession.mockResolvedValue(customerSession());

    const html = await renderCustomerDetail(customer.id);

    expect(html).toContain("403 — Access Denied");
    expect(html).not.toContain("Hidden Detail");
  });

  it("redirects unauthenticated visitors to sign-in with the customers return path", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      CustomersPage({ searchParams: Promise.resolve({}) }),
      "/sign-in?callbackUrl=%2Fadmin%2Fcustomers",
    );

    await expectRedirect(
      CustomerDetailPage({
        params: Promise.resolve({
          id: "00000000-0000-4000-8000-000000000000",
        }),
      }),
      "/sign-in?callbackUrl=%2Fadmin%2Fcustomers%2F00000000-0000-4000-8000-000000000000",
    );
  });
});
