"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

type SignOutButtonProps = Pick<
  React.ComponentProps<typeof Button>,
  "variant" | "size" | "className"
>;

/**
 * Signs the user out via better-auth's `/sign-out`, then returns to the
 * homepage and refreshes so the server-rendered header reflects the ended
 * session. Disabled while the sign-out request is pending.
 */
export function SignOutButton({
  variant,
  size,
  className,
}: SignOutButtonProps = {}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);

    const { error } = await authClient.signOut();

    if (error) {
      setPending(false);
      return;
    }

    router.push("/");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="inline">
      <Button
        type="submit"
        variant={variant}
        size={size}
        className={className}
        disabled={pending}
      >
        {pending ? "Signing out..." : "Sign out"}
      </Button>
    </form>
  );
}
