/**
 * Orders module service (DEC-034).
 *
 * Passive data owner: Checkout has already validated everything and passes a
 * complete snapshot. This service stores exactly what it is given and never
 * reads prices or display data from anywhere else.
 */
import { orderItems, orders } from "@/lib/db/schema";
import type { DbExecutor } from "@/lib/db/types";

export type ShippingSnapshot = {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  country: string;
};

export type PendingOrderItem = {
  variantId: string;
  productName: string;
  sku: string;
  optionLabel: string | null;
  unitPrice: number;
  quantity: number;
};

export type InsertPendingOrderData = {
  userId: string | null;
  email: string;
  cartId: string;
  subtotal: number;
  shippingTotal: number;
  total: number;
  accessToken: string | null;
  shipping: ShippingSnapshot;
  items: PendingOrderItem[];
};

export type InsertedPendingOrder = {
  orderId: string;
  orderNumber: number;
  accessToken: string | null;
};

export async function insertPendingOrder(
  executor: DbExecutor,
  data: InsertPendingOrderData,
): Promise<InsertedPendingOrder> {
  const [order] = await executor
    .insert(orders)
    .values({
      user_id: data.userId,
      email: data.email,
      status: "pending",
      subtotal: data.subtotal,
      shipping_total: data.shippingTotal,
      total: data.total,
      shipping_name: data.shipping.name,
      shipping_line1: data.shipping.line1,
      shipping_line2: data.shipping.line2 ?? null,
      shipping_city: data.shipping.city,
      shipping_region: data.shipping.region ?? null,
      shipping_postal_code: data.shipping.postalCode,
      shipping_country: data.shipping.country,
      access_token: data.accessToken,
      cart_id: data.cartId,
    })
    .returning({ id: orders.id, order_number: orders.order_number });

  await executor.insert(orderItems).values(
    data.items.map((item) => ({
      order_id: order.id,
      variant_id: item.variantId,
      product_name: item.productName,
      variant_sku: item.sku,
      option_label: item.optionLabel,
      unit_price: item.unitPrice,
      quantity: item.quantity,
    })),
  );

  return {
    orderId: order.id,
    orderNumber: order.order_number,
    accessToken: data.accessToken,
  };
}
