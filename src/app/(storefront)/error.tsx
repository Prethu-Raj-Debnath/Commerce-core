"use client";

/**
 * Storefront error boundary. Shows a retry affordance; the underlying failure
 * is still logged by Next.js and surfaces as a real error (nothing is
 * swallowed — this only replaces the raw error overlay with usable UI).
 */
export default function StorefrontError({
  reset,
}: {
  reset: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 text-center sm:px-6">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-muted-foreground">
        An unexpected error occurred while loading this page.
      </p>
      <button
        type="button"
        onClick={() => reset()}
        className="mt-6 rounded-md border px-4 py-2 text-sm transition-colors hover:bg-muted"
      >
        Try again
      </button>
    </div>
  );
}
