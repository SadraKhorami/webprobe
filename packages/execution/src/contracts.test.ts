import { describe, expect, it } from "vitest";
import { validateContract } from "./contracts.js";
describe("response contracts", () => {
  it("reports all JSON Schema violations", () => {
    const result = validateContract(
      "/api/products",
      { products: "wrong" },
      {
        type: "object",
        required: ["version"],
        properties: { products: { type: "array" } },
      },
    );
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(2);
  });
});
