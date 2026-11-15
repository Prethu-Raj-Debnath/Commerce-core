import type { Metadata } from "next";

import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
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
    <div className="min-h-svh lg:flex bg-muted/20">
      <AdminSidebar
        displayName={auth.session.user.name || auth.session.user.email}
      />
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <div className="mx-auto w-full max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
