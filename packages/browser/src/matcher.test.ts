import { describe, expect, it } from "vitest";
import { firstMatchingRule, globMatches, mergeJsonPatch } from "./matcher.js";
describe("ordered interception", () => {
  it("supports globstar and first-match precedence", () => {
    expect(globMatches("**/api/*", "https://app.test/api/user")).toBe(true);
    const first = firstMatchingRule(
      [
        { url: "**/api/*", response: { status: 500 } },
        { url: "**/api/user", response: { status: 200 } },
      ],
      "https://app.test/api/user",
      "GET",
    );
    expect(first?.response?.status).toBe(500);
  });
  it("applies RFC 7396 merge patches", () =>
    expect(
      mergeJsonPatch({ a: 1, nested: { x: 1 } }, { a: null, nested: { y: 2 } }),
    ).toEqual({ nested: { x: 1, y: 2 } }));
});
