import { describe, expect, it } from "vitest";
import { extractHtml } from "./extraction.js";
describe("HTML extraction", () => {
  it("extracts structured lists and reports missing required selectors", () => {
    const output = extractHtml(
      '<article class="p"><h2>A</h2><a href="/a">view</a></article>',
      {
        products: {
          selector: ".p",
          type: "list",
          fields: { name: "h2", url: { selector: "a", attribute: "href" } },
        },
        missing: ".nope",
      },
    );
    expect(output.data.products).toEqual([{ name: "A", url: "/a" }]);
    expect(output.issues[0]?.code).toBe("SELECTOR_NOT_FOUND");
  });
});
