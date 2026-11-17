import { describe, expect, it } from "vitest";

import { tooltipPlacement } from "@/components/admin/revenue-bars";
import { niceCeil } from "@/components/admin/revenue-chart";
import { formatCompactPrice } from "@/lib/utils";

describe("niceCeil", () => {
  it("rounds up to the next 1/2/5 × 10^n", () => {
    expect(niceCeil(0)).toBe(0);
    expect(niceCeil(1)).toBe(1);
    expect(niceCeil(180000)).toBe(200000);
    expect(niceCeil(243895)).toBe(500000);
    expect(niceCeil(500000)).toBe(500000);
    expect(niceCeil(500001)).toBe(1000000);
  });
});

describe("formatCompactPrice", () => {
  it("formats minor units as a compact currency label", () => {
    expect(formatCompactPrice(500000)).toBe("$5K");
    expect(formatCompactPrice(0)).toBe("$0");
  });
});

describe("tooltipPlacement", () => {
  it("anchors the detail card near the plot edges", () => {
    expect(tooltipPlacement(0, 14)).toBe("start");
    expect(tooltipPlacement(2, 14)).toBe("start");
    expect(tooltipPlacement(3, 14)).toBe("center");
    expect(tooltipPlacement(10, 14)).toBe("center");
    expect(tooltipPlacement(11, 14)).toBe("end");
    expect(tooltipPlacement(13, 14)).toBe("end");
  });
});
