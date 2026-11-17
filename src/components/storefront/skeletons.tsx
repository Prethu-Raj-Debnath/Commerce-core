import { LoadingShell, Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function PageHeadingSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-5 w-64 max-w-full" />
    </div>
  );
}

export function ProductGridSkeleton({
  count = 8,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <ul
      className={cn(
        "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4",
        className,
      )}
    >
      {Array.from({ length: count }, (_, index) => (
        <li key={index}>
          <Skeleton className="aspect-square rounded-xl" />
          <div className="mt-2 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/4" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ListingSkeleton() {
  return (
    <LoadingShell className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <PageHeadingSkeleton />
      <Skeleton className="h-11 w-full rounded-lg" />
      <ProductGridSkeleton />
    </LoadingShell>
  );
}

export function CollectionsIndexSkeleton() {
  return (
    <LoadingShell className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <PageHeadingSkeleton />
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <li
            key={index}
            className="overflow-hidden rounded-xl border bg-card"
          >
            <Skeleton className="aspect-[4/3] rounded-none" />
            <div className="space-y-2 p-5">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-1/4" />
            </div>
          </li>
        ))}
      </ul>
    </LoadingShell>
  );
}

export function ProductDetailSkeleton() {
  return (
    <LoadingShell className="mx-auto w-full max-w-6xl space-y-10 px-4 py-8 sm:px-6">
      <div className="grid gap-8 md:grid-cols-2 lg:gap-12">
        <div className="space-y-3">
          <Skeleton className="aspect-square rounded-xl" />
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="size-20 rounded-lg" />
            ))}
          </div>
        </div>
        <div className="space-y-4">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      </div>
    </LoadingShell>
  );
}

export function GenericPageSkeleton() {
  return (
    <LoadingShell className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <PageHeadingSkeleton />
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
    </LoadingShell>
  );
}

export function HomeSkeleton() {
  return (
    <LoadingShell className="mx-auto w-full max-w-6xl space-y-14 px-4 py-8 sm:space-y-16 sm:px-6">
      <Skeleton className="min-h-[22rem] rounded-3xl sm:min-h-[28rem]" />

      <ul className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <li key={index} className="flex items-start gap-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-40" />
            </div>
          </li>
        ))}
      </ul>

      <section className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <ProductGridSkeleton
          count={4}
          className="grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 sm:grid-cols-2 lg:grid-cols-4"
        />
      </section>

      <section className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <ProductGridSkeleton
          count={4}
          className="grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 sm:grid-cols-2 lg:grid-cols-4"
        />
      </section>
    </LoadingShell>
  );
}
