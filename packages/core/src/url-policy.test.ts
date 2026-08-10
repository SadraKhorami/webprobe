import { describe, expect, it } from "vitest";
import { UrlPolicy } from "./url-policy.js";
describe("target URL policy", () => {
  it("rejects localhost and embedded credentials by default", async () => {
    const policy = new UrlPolicy(false);
    await expect(
      policy.assertAllowed("http://localhost:3000"),
    ).rejects.toMatchObject({ code: "TARGET_NOT_ALLOWED" });
    await expect(
      policy.assertAllowed("https://user:pass@example.com"),
    ).rejects.toMatchObject({ code: "TARGET_NOT_ALLOWED" });
  });
  it("allows explicit private-network fixture mode", async () => {
    await expect(
      new UrlPolicy(true).assertAllowed("http://127.0.0.1:3199"),
    ).resolves.toBeInstanceOf(URL);
  });
});
