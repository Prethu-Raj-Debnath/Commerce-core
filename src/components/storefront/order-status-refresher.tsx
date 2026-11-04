"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

const REFRESH_INTERVAL_MS = 3_000;
const MAX_REFRESHES = 10;

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * True only after hydration. `renderToStaticMarkup` (and the initial client
 * render) see the server snapshot, so anything using router hooks can stay out
 * of the initial tree. This is the hydration-safe equivalent of the
 * `RefreshAfterSuccess` isolation pattern in `add-to-cart-form.tsx`.
 */
function useIsClient(): boolean {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}

/** The router-dependent half, mounted only after hydration. */
function RefreshLoop() {
  const router = useRouter();

  useEffect(() => {
    let remaining = MAX_REFRESHES;
    const interval = window.setInterval(() => {
      router.refresh();
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(interval);
      }
    }, REFRESH_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [router]);

  return null;
}

/**
 * Refreshes a pending order's Server Component view every three seconds, at
 * most ten times, then stops. Renders a hidden marker so the pending state is
 * observable in server markup; nothing is visible to the customer.
 */
export function OrderStatusRefresher() {
  const isClient = useIsClient();

  return (
    <>
      <span hidden data-order-status-refresher="" />
      {isClient ? <RefreshLoop /> : null}
    </>
  );
}
