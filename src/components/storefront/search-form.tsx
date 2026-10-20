/**
 * Plain GET form — works without client-side JavaScript and degrades to a
 * normal query-string navigation to `/search`. Used in the storefront header
 * (navigation to search) and on the search page.
 */
export function SearchForm({ defaultValue }: { defaultValue?: string }) {
  return (
    <form
      action="/search"
      method="get"
      role="search"
      className="flex items-center gap-2"
    >
      <input
        type="search"
        name="q"
        aria-label="Search products"
        placeholder="Search products"
        defaultValue={defaultValue}
        maxLength={200}
        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
      />
      <button
        type="submit"
        className="rounded-md border px-3 py-2 text-sm transition-colors hover:bg-muted"
      >
        Search
      </button>
    </form>
  );
}
