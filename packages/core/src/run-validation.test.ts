import { describe, expect, it } from "vitest";
import { validateRunSemantics } from "./run-validation.js";
describe("run semantic validation", () => {
  it("rejects contradictory and unbounded combinations", () => {
    expect(() =>
      validateRunSemantics({
        url: "https://example.com",
        method: "POST",
        body: {},
        form: { q: "x" },
      }),
    ).toThrow(/either body or form/);
    expect(() =>
      validateRunSemantics({
        url: "https://example.com",
        browser: false,
        actions: [{ type: "click", selector: "button" }],
      }),
    ).toThrow(/require browser/);
    expect(() =>
      validateRunSemantics({
        url: "https://example.com",
        browser: { profile: { viewport: { width: 7_680, height: 7_680 } } },
      }),
    ).toThrow(/pixels/);
  });
});
