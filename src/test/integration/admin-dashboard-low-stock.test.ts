import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import AdminDashboardPage from "@/app/(admin)/admin/page";
import { db } from "@/lib/db/client";
import { inventory, products, variants } from "@/lib/db/schema";
import { getAdminDashboardMetrics } from "@/modules/admin/services/dashboard-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

let sequence = 0;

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

async function makeVariant(options: {
  quantity?: number;
  lowStockThreshold?: number;
  sku?: string;
  productName?: string;
  productStatus?: "published" | "draft";
  isDisabled?: boolean;
  deletedAt?: Date | null;
  withInventory?: boolean;
} = {}) {
  const label = `lowstock${++sequence}`;
  const [product] = await db
    .insert(products)
    .values({
      name: options.productName ?? `Low Stock Product ${label}`,
      slug: `low-stock-product-${label}`,
      status: options.productStatus ?? "published",
      is_disabled: options.isDisabled ?? false,
      ...(options.deletedAt ? { deleted_at: options.deletedAt } : {}),
    })
    .returning();

  const [variant] = await db
    .insert(variants)
    .values({
      product_id: product.id,
      sku: options.sku ?? `LOWSTOCK-${label}`,
      price: 1000,
    })
    .returning();

  let stock;
  if (options.withInventory !== false) {
    [stock] = await db
      .insert(inventory)
      .values({
        variant_id: variant.id,
        quantity: options.quantity ?? 50,
        low_stock_threshold: options.lowStockThreshold ?? 5,
      })
      .returning();
  }

  return { product, variant, stock };
}

describe("getAdminDashboardMetrics — low-stock inventory", () => {
  it(
    "lists a published variant with no inventory row as quantity 0 / threshold 0", // guards the inventory-inner-join regression: no inventory row must still list as 0/0, not be joined away
    async () => {
      const { variant } = await makeVariant({
        withInventory: false,
        sku: "NO-ROW-1",
        productName: "No Inventory Row",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([
        {
          variantId: variant.id,
          sku: "NO-ROW-1",
          productName: "No Inventory Row",
          quantity: 0,
          lowStockThreshold: 0,
        },
      ]);
      expect(metrics.lowStockTotal).toBe(1);
    },
  );

  it(
    "treats quantity == threshold as low stock and excludes quantity == threshold + 1", // guards the strict-less-than regression: isLowStock uses <=, so quantity == threshold must be listed
    async () => {
      const atLimit = await makeVariant({
        quantity: 5,
        lowStockThreshold: 5,
        sku: "AT-LIMIT-1",
        productName: "At Limit",
      });
      await makeVariant({
        quantity: 6,
        lowStockThreshold: 5,
        sku: "ABOVE-LIMIT-1",
        productName: "Above Limit",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([
        {
          variantId: atLimit.variant.id,
          sku: "AT-LIMIT-1",
          productName: "At Limit",
          quantity: 5,
          lowStockThreshold: 5,
        },
      ]);
      expect(metrics.lowStockTotal).toBe(1);
      expect(
        metrics.lowStockVariants.some((row) => row.sku === "ABOVE-LIMIT-1"),
      ).toBe(false);
    },
  );

  it(
    "excludes a variant of a draft product", // guards the draft-product leak: purchasableCondition excludes drafts on the dashboard
    async () => {
      await makeVariant({
        productStatus: "draft",
        quantity: 0,
        lowStockThreshold: 0,
        sku: "DRAFT-1",
        productName: "Draft Product Variant",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([]);
      expect(metrics.lowStockTotal).toBe(0);
    },
  );

  it(
    "excludes a variant of a disabled product", // guards the disabled-product leak: is_disabled = true fails purchasableCondition
    async () => {
      await makeVariant({
        isDisabled: true,
        quantity: 0,
        lowStockThreshold: 0,
        sku: "DISABLED-1",
        productName: "Disabled Product Variant",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([]);
      expect(metrics.lowStockTotal).toBe(0);
    },
  );

  it(
    "excludes a variant of a soft-deleted product", // guards the soft-deleted product leak: deleted_at set fails purchasableCondition
    async () => {
      await makeVariant({
        deletedAt: new Date("2026-01-01T00:00:00.000Z"),
        quantity: 0,
        lowStockThreshold: 0,
        sku: "DELETED-1",
        productName: "Soft-Deleted Product Variant",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([]);
      expect(metrics.lowStockTotal).toBe(0);
    },
  );

  it(
    "caps the list at 10, reports the uncapped total, and orders ties by sku", // guards the capped-list vs total regression: window function reports 12 while rows stay at 10
    async () => {
      for (let index = 1; index <= 12; index += 1) {
        await makeVariant({
          quantity: 5,
          lowStockThreshold: 5,
          sku: `LOW-${String(index).padStart(3, "0")}`,
          productName: `Low Stock Product ${index}`,
        });
      }

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toHaveLength(10);
      expect(metrics.lowStockVariants.map((row) => row.sku)).toEqual(
        [...Array(10)].map((_, index) => `LOW-${String(index + 1).padStart(3, "0")}`),
      );
      expect(metrics.lowStockVariants.map((row) => row.quantity)).toEqual(
        [...Array(10)].fill(5),
      );
      expect(metrics.lowStockTotal).toBe(12);
    },
  );

  it(
    "keeps lowStockTotal at 11 when the 11th variant ties the last capped row", // guards the tiebreak-at-the-cap regression: total stays 11 while a lower sku takes row 10
    async () => {
      for (let quantity = 1; quantity <= 10; quantity += 1) {
        await makeVariant({
          quantity,
          lowStockThreshold: 10,
          sku: `LOW-${String(quantity).padStart(3, "0")}`,
          productName: `Low Stock Product ${quantity}`,
        });
      }
      await makeVariant({
        quantity: 10,
        lowStockThreshold: 10,
        sku: "LOW-ZZZ",
        productName: "Capped Out Variant",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toHaveLength(10);
      expect(metrics.lowStockVariants.map((row) => row.quantity)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      ]);
      expect(
        metrics.lowStockVariants.some((row) => row.sku === "LOW-ZZZ"),
      ).toBe(false);
      expect(metrics.lowStockTotal).toBe(11);
    },
  );

  it(
    "returns empty low-stock lists for an empty store", // guards the empty-store regression: no variants means no low-stock rows and total 0
    async () => {
      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([]);
      expect(metrics.lowStockTotal).toBe(0);
    },
  );

  it(
    "returns empty low-stock lists when every variant is healthy", // guards the healthy-store false-positive regression: quantity above threshold is not low stock
    async () => {
      await makeVariant({
        quantity: 50,
        lowStockThreshold: 5,
        sku: "HEALTHY-1",
        productName: "Healthy Widget",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([]);
      expect(metrics.lowStockTotal).toBe(0);
    },
  );

  it(
    "returns rows with exactly variantId, sku, productName, quantity, lowStockThreshold", // guards the lowStockVariants row-shape regression: no extra or missing keys
    async () => {
      const { variant } = await makeVariant({
        withInventory: false,
        sku: "EXACT-1",
        productName: "Exact Shape",
      });

      const metrics = await getAdminDashboardMetrics(db);

      expect(metrics.lowStockVariants).toEqual([
        {
          variantId: variant.id,
          sku: "EXACT-1",
          productName: "Exact Shape",
          quantity: 0,
          lowStockThreshold: 0,
        },
      ]);
    },
  );
});

describe("AdminDashboardPage — low-stock section", () => {
  it(
    "renders 'Showing 10 of 12' and the View all low-stock variants link when capped", // guards the pagination-link regression: total > length renders the note and the /admin/inventory?lowStock=true link
    async () => {
      for (let index = 1; index <= 12; index += 1) {
        await makeVariant({
          quantity: 5,
          lowStockThreshold: 5,
          sku: `LOW-${String(index).padStart(3, "0")}`,
          productName: `Low Stock Product ${index}`,
        });
      }

      getSession.mockResolvedValue(adminSession());
      const html = renderToStaticMarkup(await AdminDashboardPage());

      expect(html).toContain("Showing 10 of 12");
      expect(html).toContain("View all low-stock variants");
      expect(html).toContain('href="/admin/inventory?lowStock=true"');
      expect(html).toContain('href="/admin/inventory"');
    },
  );

  it(
    "omits the Showing note and low-stock link when only a few variants qualify", // guards the under-cap regression: total == length renders neither the note nor the link
    async () => {
      for (let index = 1; index <= 3; index += 1) {
        await makeVariant({
          quantity: 5,
          lowStockThreshold: 5,
          sku: `LOW-${String(index).padStart(3, "0")}`,
          productName: `Low Stock Product ${index}`,
        });
      }

      getSession.mockResolvedValue(adminSession());
      const html = renderToStaticMarkup(await AdminDashboardPage());

      expect(html).not.toContain("Showing");
      expect(html).not.toContain("View all low-stock variants");
      expect(html).not.toContain('href="/admin/inventory?lowStock=true"');
      expect(html).toContain('href="/admin/inventory"');
    },
  );
});

