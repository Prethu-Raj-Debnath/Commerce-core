import Link from "next/link";
import { SearchX } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { StatusPage } from "@/components/ui/status-page";

export default function AdminNotFound() {
  return (
    <StatusPage
      icon={SearchX}
      title="Not found"
      description="This admin page or record does not exist."
    >
      <Link href="/admin" className={buttonVariants()}>
        Back to dashboard
      </Link>
      <Link
        href="/admin/orders"
        className={buttonVariants({ variant: "outline" })}
      >
        View orders
      </Link>
    </StatusPage>
  );
}
