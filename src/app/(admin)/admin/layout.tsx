import type { Metadata } from "next";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { AdminNav } from "@/components/admin/admin-nav";
import { authorizeAdminPage } from "@/lib/auth/server";

export const metadata: Metadata = {
  title: "Admin Panel | Commerce-Core",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Admin root layout (DEC-040).
 *
 * Independently verifies admin authorization. If the visitor is not an admin,
 * renders the 403 Forbidden view without rendering admin navigation or child views.
 */
export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const auth = await authorizeAdminPage("/admin");

  if (!auth.authorized) {
    return <AdminForbidden />;
  }

  return (
    <div className="flex min-h-svh flex-col bg-muted/20">
      <AdminNav session={auth.session} />
      <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
        {children}
      </main>
    </div>
  );
}
