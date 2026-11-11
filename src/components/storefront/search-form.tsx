import { Search } from "lucide-react";

/**
 * Plain GET form — works without client-side JavaScript and degrades to a
 * normal query-string navigation to `/search`. Used in the storefront header
 * (navigation to search) and on the search page.
 *
 * The label wraps the input, so no `id` is needed: the same form can render
 * twice on one page (header + search page) without duplicate ids. The submit
 * button is visually hidden but still lets Enter submit in every browser.
 */
export function SearchForm({ defaultValue }: { defaultValue?: string }) {
  return (
    <form action="/search" method="get" role="search" className="w-full">
      <label className="relative block">
        <span className="sr-only">Search products</span>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          name="q"
          placeholder="Search products"
          defaultValue={defaultValue}
          maxLength={200}
          className="h-10 w-full rounded-lg border border-input bg-transparent pr-3 pl-9 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
      </label>
      <button type="submit" className="sr-only">
        Search
      </button>
    </form>
  );
}
