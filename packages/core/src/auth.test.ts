import { describe, expect, it } from "vitest";
import { authenticate, hashApiKey, type ApiKeyRecord } from "./auth.js";

const storeFor = (record: ApiKeyRecord) => ({
  findByPrefix: async (prefix: string) =>
    prefix === record.prefix ? record : undefined,
  touch: async () => undefined,
});

describe("API key authentication", () => {
  it("maps a hashed bearer secret to a principal", async () => {
    const secret = "wp_dev_1234567890abcdef";
    const store = storeFor({
      clientId: "client",
      keyId: "key",
      name: "test",
      prefix: secret.slice(0, 16),
      secretHash: hashApiKey(secret),
      revokedAt: null,
    });
    await expect(authenticate(`Bearer ${secret}`, store)).resolves.toEqual({
      clientId: "client",
      keyId: "key",
      name: "test",
    });
  });
  it("does not authenticate a revoked credential", async () => {
    const secret = "wp_dev_1234567890abcdef";
    const store = storeFor({
      clientId: "client",
      keyId: "key",
      name: "test",
      prefix: secret.slice(0, 16),
      secretHash: hashApiKey(secret),
      revokedAt: new Date(),
    });
    await expect(authenticate(`Bearer ${secret}`, store)).rejects.toMatchObject(
      { code: "AUTHENTICATION_ERROR" },
    );
  });
});
