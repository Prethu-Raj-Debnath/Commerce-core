"use client";

import { Menu } from "@base-ui/react/menu";
import { LogOut, Package, ShieldCheck, User, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth/client";

type AccountMenuProps = {
  name: string | null;
  email: string;
  isAdmin: boolean;
};

const TRIGGER_CLASS =
  "inline-flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

const ITEM_CLASS =
  "flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium data-[highlighted]:bg-muted";

const ICON_CLASS = "size-4 text-muted-foreground";

/**
 * Account dropdown for signed-in storefront visitors. The popup is only
 * mounted once opened, so the signed-in identity (name/email) never appears
 * in the server-rendered header markup.
 */
export function AccountMenu({ name, email, isAdmin }: AccountMenuProps) {
  const router = useRouter();

  async function handleSignOut() {
    const { error } = await authClient.signOut();

    if (error) {
      return;
    }

    router.push("/");
    router.refresh();
  }

  return (
    <Menu.Root>
      <Menu.Trigger aria-label="Account menu" className={TRIGGER_CLASS}>
        <User aria-hidden="true" className="size-5" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className="z-50">
          <Menu.Popup className="z-50 min-w-56 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none">
            <div className="px-3 py-2">
              {name ? (
                <p className="truncate font-medium">{name}</p>
              ) : null}
              <p className="truncate text-sm text-muted-foreground">{email}</p>
            </div>
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Item
              className={ITEM_CLASS}
              render={<Link href="/account" />}
            >
              <UserRound aria-hidden="true" className={ICON_CLASS} />
              Account
            </Menu.Item>
            <Menu.Item className={ITEM_CLASS} render={<Link href="/orders" />}>
              <Package aria-hidden="true" className={ICON_CLASS} />
              Orders
            </Menu.Item>
            {isAdmin ? (
              <Menu.Item
                className={ITEM_CLASS}
                render={<Link href="/admin" />}
              >
                <ShieldCheck aria-hidden="true" className={ICON_CLASS} />
                Admin
              </Menu.Item>
            ) : null}
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Item
              className={ITEM_CLASS}
              onClick={() => void handleSignOut()}
            >
              <LogOut aria-hidden="true" className={ICON_CLASS} />
              Sign out
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
