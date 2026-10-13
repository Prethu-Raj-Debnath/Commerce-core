export default function StorefrontLoading() {
  return (
    <div
      role="status"
      className="mx-auto w-full max-w-6xl space-y-8 px-4 py-10 sm:px-6"
    >
      <div className="h-9 w-72 max-w-full animate-pulse rounded bg-muted" />
      <div className="h-5 w-96 max-w-full animate-pulse rounded bg-muted" />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <div
            key={index}
            className="aspect-square animate-pulse rounded-lg bg-muted"
          />
        ))}
      </div>
      <span className="sr-only">Loading</span>
    </div>
  );
}
