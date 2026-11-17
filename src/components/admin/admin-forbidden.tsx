import Link from "next/link";

/**
 * Rendered when an authenticated user without admin privileges visits an
 * admin page (DEC-040).
 *
 * Distinct from 401: the user is signed in, so redirecting to /sign-in would
 * cause an unexpected loop or confusion. Instead, this explicitly informs them
 * of missing permissions with a clean path back to the storefront.
 */
export function AdminForbidden() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center p-6 text-center">
      <div className="mx-auto max-w-md space-y-4 rounded-lg border bg-card p-8 shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <svg
            className="h-6 w-6"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
            />
          </svg>
        </div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">
          403 — Access Denied
        </h1>
        <p className="text-sm text-muted-foreground">
          You are signed in, but your account does not have administrator
          privileges to access this area.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Return to Storefront
          </Link>
        </div>
      </div>
    </div>
  );
}
