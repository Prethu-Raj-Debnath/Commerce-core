export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center bg-muted px-6 py-16">
      <section className="w-full max-w-xl rounded-xl border bg-card p-8 shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Phase A: Foundation</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Commerce-Core is ready for development.
        </h1>
        <p className="mt-4 leading-7 text-muted-foreground">
          The project scaffold, shared UI foundation, and local configuration are in place.
          Database and commerce modules will be added in the next implementation issue.
        </p>
      </section>
    </main>
  );
}
