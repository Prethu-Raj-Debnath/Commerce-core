import { LoadingShell, Skeleton } from "@/components/ui/skeleton";

export function AdminHeaderSkeleton({
  withBack = false,
  withAction = false,
}: {
  withBack?: boolean;
  withAction?: boolean;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-2">
        {withBack && <Skeleton className="h-4 w-32" />}
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      {withAction && <Skeleton className="h-10 w-32 rounded-lg" />}
    </div>
  );
}

export function AdminListSkeleton() {
  return (
    <LoadingShell className="space-y-8">
      <AdminHeaderSkeleton withAction />

      <div className="mb-4 flex gap-3">
        <Skeleton className="h-10 flex-1 rounded-lg" />
        <Skeleton className="h-10 w-32 rounded-lg" />
      </div>

      <div className="rounded-lg border bg-card shadow-sm">
        <ul className="divide-y">
          {Array.from({ length: 8 }, (_, index) => (
            <li key={index} className="flex items-center gap-4 px-4 py-3">
              <Skeleton className="size-10 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-1/4" />
              </div>
              <Skeleton className="h-6 w-16 rounded-full" />
            </li>
          ))}
        </ul>
      </div>
    </LoadingShell>
  );
}

export function AdminFormSkeleton() {
  return (
    <LoadingShell className="space-y-8">
      <AdminHeaderSkeleton withBack />

      {Array.from({ length: 2 }, (_, cardIndex) => (
        <div
          key={cardIndex}
          className="mb-6 space-y-5 rounded-lg border bg-card p-6 shadow-sm"
        >
          <Skeleton className="h-6 w-40" />
          {Array.from({ length: 3 }, (_, fieldIndex) => (
            <div key={fieldIndex} className="space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          ))}
        </div>
      ))}

      <Skeleton className="h-10 w-28 rounded-lg" />
    </LoadingShell>
  );
}

export function AdminDetailSkeleton() {
  return (
    <LoadingShell className="space-y-8">
      <AdminHeaderSkeleton withBack />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="space-y-3 rounded-lg border bg-card p-6 shadow-sm">
            <Skeleton className="h-6 w-40" />
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex justify-between gap-4">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          {Array.from({ length: 2 }, (_, cardIndex) => (
            <div
              key={cardIndex}
              className="space-y-3 rounded-lg border bg-card p-6 shadow-sm"
            >
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </div>
      </div>
    </LoadingShell>
  );
}

export function AdminDashboardSkeleton() {
  return (
    <LoadingShell className="space-y-8">
      <AdminHeaderSkeleton />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="rounded-lg border bg-card p-4 shadow-sm">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-2 h-8 w-28" />
          </div>
        ))}
      </div>

      <div className="rounded-lg border bg-card p-4 shadow-sm">
        <Skeleton className="h-48 w-full" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, sectionIndex) => (
          <section key={sectionIndex} className="space-y-3">
            <Skeleton className="h-6 w-40" />
            <div className="rounded-lg border bg-card shadow-sm">
              <ul className="divide-y">
                {Array.from({ length: 4 }, (_, rowIndex) => (
                  <li
                    key={rowIndex}
                    className="flex items-center justify-between px-4 py-3"
                  >
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-12" />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </div>
    </LoadingShell>
  );
}
