import { describe, expect, it } from "vitest";
import { evaluateAssertions } from "./assertions.js";
describe("assertions", () => {
  it("distinguishes data and execution assertions", async () => {
    const results = await evaluateAssertions(
      [
        { type: "status", equals: 200 },
        { type: "min_items", path: "products", value: 2 },
      ],
      {
        status: 200,
        url: "https://example.test",
        data: { products: [1] },
        durationMs: 20,
        consoleErrors: 0,
        failedRequests: 0,
      },
    );
    expect(results.map((item) => item.passed)).toEqual([true, false]);
  });
});
