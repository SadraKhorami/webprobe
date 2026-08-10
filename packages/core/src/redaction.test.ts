import { describe, expect, it } from "vitest";
import { redactHeaders, redactValue } from "./redaction.js";

describe("redaction", () => {
  it("redacts headers case-insensitively", () =>
    expect(redactHeaders({ Authorization: "secret", Accept: "json" })).toEqual({
      Authorization: "[REDACTED]",
      Accept: "json",
    }));
  it("redacts nested credential fields", () =>
    expect(
      redactValue({ user: { password: "p", name: "Ada" }, access_token: "t" }),
    ).toEqual({
      user: { password: "[REDACTED]", name: "Ada" },
      access_token: "[REDACTED]",
    }));
});
