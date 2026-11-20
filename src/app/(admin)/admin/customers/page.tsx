import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authorizeAdminPage } from "@/lib/auth/server";
import { siteConfig } from "@/lib/config/site";
import { formatPrice } from "@/lib/utils";
import { listAdminCustomers } from "@/modules/customers/services/customer-service";

export const metadata: Metadata = {
  title: "Customers | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const registeredFormatter = new Intl.DateTimeFormat(siteConfig.currency.locale, {
  dateStyle: "medium",
  timeZone: siteConfig.timeZone,
});

type CustomersPageProps = {
  searchParams: Promise<{ search?: string | string[] }>;
};

function resolveSearch(
  value: string | string[] | undefined,
): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Admin customer list (DEC-030, DEC-040).
 *
 * Guarded independently by `authorizeAdminPage` so no customer query runs for
 * an unauthorized visitor. Search is a plain GET form; the service applies the
 * case-insensitive name/email filter.
 */
export default async function CustomersPage({
  searchParams,
}: CustomersPageProps) {
  const auth = await authorizeAdminPage("/admin/customers");

  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  const search = resolveSearch((await searchParams).search);
  const customers = await listAdminCustomers(undefined, search);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Customers"
        description="Customer accounts and their completed-order history."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <form
            method="get"
            action="/admin/customers"
            role="search"
            className="flex w-full max-w-md flex-nowrap items-center gap-2"
          >
            <Input
              type="search"
              name="search"
              defaultValue={search}
              placeholder="Search by name or email"
              aria-label="Search customers"
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="outline">
              Search
            </Button>
          </form>

          {search && (
            <Link
              href="/admin/customers"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              Clear
            </Link>
          )}
        </div>

        <p className="text-sm text-muted-foreground">
          {customers.length} {customers.length === 1 ? "customer" : "customers"}
        </p>
      </div>

      {customers.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          {search
            ? `No customers match “${search}”.`
            : "No customers yet."}
        </p>
      ) : (
        <>
          <div className="hidden md:block overflow-x-auto rounded-lg border bg-card shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Name
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Email
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Registered
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Total Orders
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Total Spent
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {customers.map((customer) => (
                  <tr key={customer.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium text-foreground">
                      <Link
                        href={`/admin/customers/${customer.id}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {customer.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {customer.email}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {registeredFormatter.format(customer.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      {customer.orderCount}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      {formatPrice(customer.totalSpent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="md:hidden divide-y rounded-lg border bg-card shadow-sm">
            {customers.map((customer) => (
              <li key={customer.id}>
                <Link
                  href={`/admin/customers/${customer.id}`}
                  className="block p-3 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <p className="font-medium text-foreground">
                    {customer.name}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    {customer.email}
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">
                      Registered{" "}
                      {registeredFormatter.format(customer.createdAt)}
                    </span>
                    <span className="text-sm tabular-nums text-foreground">
                      {customer.orderCount}{" "}
                      {customer.orderCount === 1 ? "order" : "orders"} ·{" "}
                      {formatPrice(customer.totalSpent)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
