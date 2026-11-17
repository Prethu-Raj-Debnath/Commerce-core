import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CollectionsPage from "@/app/(storefront)/collections/page";
import CollectionPage, {
  generateMetadata as collectionMetadata,
} from "@/app/(storefront)/collections/[slug]/page";
import ProductsPage from "@/app/(storefront)/products/page";
import { SiteHeader } from "@/components/storefront/site-header";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as collectionService from "@/modules/catalog/services/collection-service";
import * as productService from "@/modules/catalog/services/product-service";
import { resetDatabase } from "@/test/db";

// The header's cart badge is covered in site-header.test.ts; here it only needs
// to resolve without a Next request scope.
vi.mock("@/modules/cart/cart-page-session", () => ({
  getCartItemCountForPage: async () => 0,
}));

beforeEach(resetDatabase);

type SearchParams = Record<string, string | string[] | undefined>;

async function renderCollectionPage(
  slug: string,
  searchParams: SearchParams = {},
): Promise<string> {
  const node = await CollectionPage({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(searchParams),
  });
  return renderToStaticMarkup(node);
}

function metadataFor(slug: string, searchParams: SearchParams = {}) {
  return collectionMetadata({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(searchParams),
  });
}

/** notFound() rejects with a Next-managed digest; anything else must fail. */
async function expectNotFound(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toMatch(/NEXT.*(NOT_FOUND|404)/);
}

async function makePublishedProduct(
  slug: string,
  name = `Product ${slug}`,
  price = 1000,
) {
  const category = await categoryService.createCategory({
    name: `Cat ${slug}`,
    slug: `cat-${slug}`,
  });
  const product = await productService.createProduct({
    name,
    slug,
    categoryIds: [category.id],
    defaultVariant: { sku: `${slug}-1`, price },
  });
  await productService.publishProduct(product.id);
  return product;
}

describe("/collections index page", () => {
  it("renders published collections with name, description, and link", async () => {
    const summer = await collectionService.createCollection({
      name: "Summer Picks",
      slug: "summer-picks",
      description: "Sun and sand essentials",
      isPublished: true,
    });
    const product = await makePublishedProduct("summer-pick", "Summer Pick");
    await collectionService.setCollectionProducts(summer.id, [product.id]);
    await collectionService.createCollection({
      name: "Secret Drafts",
      slug: "secret-drafts",
      description: "Should not appear",
      isPublished: false,
    });

    const html = renderToStaticMarkup(await CollectionsPage());

    expect(html).toContain("Summer Picks");
    expect(html).toContain("Sun and sand essentials");
    expect(html).toContain('href="/collections/summer-picks"');
    expect(html).not.toContain("Secret Drafts");
  });

  it("renders an empty state when no collections exist", async () => {
    const html = renderToStaticMarkup(await CollectionsPage());
    expect(html).toContain("No collections available yet.");
  });
});

describe("/collections/[slug] page", () => {
  it("returns 404 for an unknown slug", async () => {
    await expectNotFound(renderCollectionPage("non-existent"));
    await expectNotFound(metadataFor("non-existent"));
  });

  it("returns 404 for an unpublished collection slug", async () => {
    await collectionService.createCollection({
      name: "Private Stash",
      slug: "private-stash",
      isPublished: false,
    });

    await expectNotFound(renderCollectionPage("private-stash"));
    await expectNotFound(metadataFor("private-stash"));
  });

  it("renders a published collection with products in manual curated order", async () => {
    const col = await collectionService.createCollection({
      name: "Curated Set",
      slug: "curated-set",
      description: "Hand-picked favorites",
      isPublished: true,
    });

    const p1 = await makePublishedProduct("product-one", "First Created Product", 2000);
    const p2 = await makePublishedProduct("product-two", "Second Created Product", 1000);

    // Set order: p2 first (sort_order 0), p1 second (sort_order 1)
    await collectionService.setCollectionProducts(col.id, [p2.id, p1.id]);

    const html = await renderCollectionPage("curated-set");

    expect(html).toContain("<h1");
    expect(html).toContain("Curated Set");
    expect(html).toContain("Hand-picked favorites");
    expect(html).toContain("2 products");

    // Check order in HTML: p2 appears before p1
    const posP2 = html.indexOf("Second Created Product");
    const posP1 = html.indexOf("First Created Product");
    expect(posP2).toBeGreaterThan(-1);
    expect(posP1).toBeGreaterThan(-1);
    expect(posP2).toBeLessThan(posP1);
  });

  it("offers featured sort only on collection pages, with correct default label", async () => {
    await collectionService.createCollection({
      name: "Sortable Col",
      slug: "sortable-col",
      isPublished: true,
    });

    const collectionHtml = await renderCollectionPage("sortable-col");
    // Sort dropdown contains <option value="featured">
    expect(collectionHtml).toContain('<option value="featured">Featured</option>');
    expect(collectionHtml).toContain('Default (featured)');

    // Search query active on collection page reflects relevance default
    const colWithSearchHtml = await renderCollectionPage("sortable-col", { q: "shirt" });
    expect(colWithSearchHtml).toContain('Default (relevance)');

    // Products page does NOT offer featured sort in the dropdown
    const productsNode = await ProductsPage({ searchParams: Promise.resolve({}) });
    const productsHtml = renderToStaticMarkup(productsNode);
    expect(productsHtml).not.toContain('<option value="featured">Featured</option>');
    expect(productsHtml).toContain('>Default</option>');
  });

  it("/products?sort=featured silently falls back to newest without error or ignored notice", async () => {
    await makePublishedProduct("old-product", "Old Product", 1000);
    await makePublishedProduct("new-product", "New Product", 2000);

    const productsNode = await ProductsPage({
      searchParams: Promise.resolve({ sort: "featured" }),
    });
    const html = renderToStaticMarkup(productsNode);

    // No error, no ignored notice
    expect(html).not.toContain("Some filter values in the link were invalid and were ignored");
    // Newest first: new-product appears before old-product
    const posNew = html.indexOf("New Product");
    const posOld = html.indexOf("Old Product");
    expect(posNew).toBeGreaterThan(-1);
    expect(posOld).toBeGreaterThan(-1);
    expect(posNew).toBeLessThan(posOld);
  });

  it("handles canonical and robots metadata for clean, sorted, filtered, and empty collections", async () => {
    const col = await collectionService.createCollection({
      name: "Empty Collection",
      slug: "empty-col",
      isPublished: true,
    });

    // Empty collection: index: false, follow: false (DEC-046)
    const emptyMeta = await metadataFor("empty-col");
    expect(emptyMeta.title).toBe("Empty Collection");
    expect(emptyMeta.alternates?.canonical).toBe("/collections/empty-col");
    if (typeof emptyMeta.robots === "object" && emptyMeta.robots !== null) {
      expect(emptyMeta.robots.index).toBe(false);
      expect(emptyMeta.robots.follow).toBe(false);
    }

    // Add product to collection
    const p1 = await makePublishedProduct("item-a", "Item A", 1500);
    await collectionService.setCollectionProducts(col.id, [p1.id]);

    // Clean URL with products: indexable, self-canonical
    const cleanMeta = await metadataFor("empty-col");
    expect(cleanMeta.alternates?.canonical).toBe("/collections/empty-col");
    expect(cleanMeta.robots).toBeUndefined();

    // Sorted URL: robots: { index: false, follow: true }, canonical: /collections/empty-col
    const sortedMeta = await metadataFor("empty-col", { sort: "price-asc" });
    expect(sortedMeta.alternates?.canonical).toBe("/collections/empty-col");
    if (typeof sortedMeta.robots === "object" && sortedMeta.robots !== null) {
      expect(sortedMeta.robots.index).toBe(false);
      expect(sortedMeta.robots.follow).toBe(true);
    }

    // Filtered URL: robots: { index: false, follow: true }, canonical: /collections/empty-col
    const filteredMeta = await metadataFor("empty-col", { minPrice: "10" });
    expect(filteredMeta.alternates?.canonical).toBe("/collections/empty-col");
    if (typeof filteredMeta.robots === "object" && filteredMeta.robots !== null) {
      expect(filteredMeta.robots.index).toBe(false);
      expect(filteredMeta.robots.follow).toBe(true);
    }
  });

  it("SiteHeader shows Collections nav link only when published collections exist", async () => {
    // No published collections initially
    const headerEmpty = renderToStaticMarkup(await SiteHeader());
    expect(headerEmpty).not.toContain('href="/collections"');

    // Create published collection
    await collectionService.createCollection({
      name: "Visible Set",
      slug: "visible-set",
      isPublished: true,
    });

    const headerWithCol = renderToStaticMarkup(await SiteHeader());
    expect(headerWithCol).toContain('href="/collections"');
    expect(headerWithCol).toContain("Collections");
  });
});
