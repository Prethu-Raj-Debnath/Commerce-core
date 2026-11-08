import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import {
  GET as getHomepage,
  PUT as updateHomepage,
} from "@/app/api/admin/homepage/route";
import { siteConfig } from "@/lib/config/site";
import * as collectionService from "@/modules/catalog/services/collection-service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

function adminSession() {
  return {
    user: {
      id: "usr_admin_1",
      email: "admin@example.com",
      name: "Admin User",
      role: "admin",
    },
    session: { id: "sess_admin_1", userId: "usr_admin_1" },
  };
}

function customerSession() {
  return {
    user: {
      id: "usr_customer_1",
      email: "customer@example.com",
      name: "Customer User",
      role: "customer",
    },
    session: { id: "sess_customer_1", userId: "usr_customer_1" },
  };
}

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("Admin Homepage API (DEC-047, DEC-036)", () => {
  describe("Auth guards", () => {
    it("returns 401 when no session is present on GET", async () => {
      getSession.mockResolvedValue(null);

      const res = await getHomepage(
        new Request("http://localhost/api/admin/homepage"),
        undefined,
      );
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error.code).toBe("UNAUTHORIZED");
    });

    it("returns 401 when no session is present on PUT", async () => {
      getSession.mockResolvedValue(null);

      const res = await updateHomepage(
        jsonRequest("/api/admin/homepage", "PUT", { heading: "Test" }),
        undefined,
      );
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error.code).toBe("UNAUTHORIZED");
    });

    it("returns 403 when session user is not an admin on GET", async () => {
      getSession.mockResolvedValue(customerSession());

      const res = await getHomepage(
        new Request("http://localhost/api/admin/homepage"),
        undefined,
      );
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("FORBIDDEN");
    });

    it("returns 403 when session user is not an admin on PUT", async () => {
      getSession.mockResolvedValue(customerSession());

      const res = await updateHomepage(
        jsonRequest("/api/admin/homepage", "PUT", { heading: "Test" }),
        undefined,
      );
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("FORBIDDEN");
    });
  });

  describe("GET /api/admin/homepage", () => {
    it("returns default content when no row is saved", async () => {
      getSession.mockResolvedValue(adminSession());

      const res = await getHomepage(
        new Request("http://localhost/api/admin/homepage"),
        undefined,
      );
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.hero.heading).toBe(siteConfig.name);
      expect(data.hero.subheading).toBe(siteConfig.description);
      expect(data.hero.ctaLabel).toBeNull();
      expect(data.hero.ctaHref).toBeNull();
      expect(data.featuredCollections).toEqual([]);
    });
  });

  describe("PUT /api/admin/homepage", () => {
    it("updates homepage content and returns saved entity", async () => {
      getSession.mockResolvedValue(adminSession());

      const col = await collectionService.createCollection({
        name: "Spring Collection",
        slug: "spring",
        isPublished: true,
      });

      const res = await updateHomepage(
        jsonRequest("/api/admin/homepage", "PUT", {
          heading: "Spring Sale",
          subheading: "Everything must go",
          ctaLabel: "Shop Spring",
          ctaHref: "/collections/spring",
          collectionIds: [col.id],
        }),
        undefined,
      );

      expect(res.status).toBe(200);
      const saved = await res.json();
      expect(saved.hero_heading).toBe("Spring Sale");
      expect(saved.hero_subheading).toBe("Everything must go");
      expect(saved.cta_label).toBe("Shop Spring");
      expect(saved.cta_href).toBe("/collections/spring");

      // Verify GET returns updated data
      const getRes = await getHomepage(
        new Request("http://localhost/api/admin/homepage"),
        undefined,
      );
      expect(getRes.status).toBe(200);
      const data = await getRes.json();
      expect(data.hero.heading).toBe("Spring Sale");
      expect(data.featuredCollections).toHaveLength(1);
      expect(data.featuredCollections[0].name).toBe("Spring Collection");
    });

    it("rejects invalid request body with 400 BadRequestError", async () => {
      getSession.mockResolvedValue(adminSession());

      // Heading missing
      const res1 = await updateHomepage(
        jsonRequest("/api/admin/homepage", "PUT", { heading: "" }),
        undefined,
      );
      expect(res1.status).toBe(400);

      // Unsafe CTA link
      const res2 = await updateHomepage(
        jsonRequest("/api/admin/homepage", "PUT", {
          heading: "Title",
          ctaLabel: "Click",
          ctaHref: "javascript:alert(1)",
        }),
        undefined,
      );
      expect(res2.status).toBe(400);

      // CTA label without CTA href
      const res3 = await updateHomepage(
        jsonRequest("/api/admin/homepage", "PUT", {
          heading: "Title",
          ctaLabel: "Click",
        }),
        undefined,
      );
      expect(res3.status).toBe(400);

      // Nonexistent collection ID
      const res4 = await updateHomepage(
        jsonRequest("/api/admin/homepage", "PUT", {
          heading: "Title",
          collectionIds: [crypto.randomUUID()],
        }),
        undefined,
      );
      expect(res4.status).toBe(400);
    });
  });
});
