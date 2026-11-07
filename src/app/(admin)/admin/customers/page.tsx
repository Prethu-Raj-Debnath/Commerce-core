import type { Metadata } from "next";
import Link from "next/link";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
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
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Customers
        </h1>
        <p className="text-sm text-muted-foreground">
          Customer accounts and their completed-order history.
        </p>
      </header>

      <form
        method="get"
        action="/admin/customers"
        className="flex max-w-md flex-wrap items-center gap-2"
      >
        <label htmlFor="customer-search" className="sr-only">
          Search customers
        </label>
        <input
          id="customer-search"
          name="search"
          type="search"
          defaultValue={search ?? ""}
          placeholder="Search by name or email"
          className="h-9 flex-1 rounded-md border bg-background px-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <button
          type="submit"
          className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
        >
          Search
        </button>
        {search && (
          <Link
            href="/admin/customers"
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Clear
          </Link>
        )}
      </form>

      {customers.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          {search
            ? `No customers match “${search}”.`
            : "No customers yet."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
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
      )}
    </div>
  );
}
