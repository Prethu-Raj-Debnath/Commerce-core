import type { Metadata } from "next";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { authorizeAdminPage } from "@/lib/auth/server";

export const metadata: Metadata = {
  title: "Dashboard | Commerce-Core Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Admin dashboard overview (DEC-040).
 *
 * Guarded independently by `authorizeAdminPage` to prevent concurrent child
 * query execution when unauthorized. Minimal placeholder for Step 1, to be
 * expanded with overview statistics and action cards in Step 2.
 */
export default async function AdminDashboardPage() {
  const auth = await authorizeAdminPage("/admin");

  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Admin Dashboard
        </h1>
        <p className="text-sm text-muted-foreground">
          Welcome to the Commerce-Core administration panel.
        </p>
      </div>
    </div>
  );
}
