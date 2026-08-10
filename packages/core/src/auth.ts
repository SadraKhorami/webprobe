import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { WebProbeError } from "./errors.js";

export interface ApiPrincipal {
  clientId: string;
  keyId: string;
  name: string;
}
export interface ApiKeyRecord extends ApiPrincipal {
  prefix: string;
  secretHash: string;
  revokedAt: Date | null;
}
export interface ApiKeyStore {
  findByPrefix(prefix: string): Promise<ApiKeyRecord | undefined>;
  touch(keyId: string): Promise<void>;
}

export function hashApiKey(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}
export function createApiKey(environment: "dev" | "live" = "dev"): {
  secret: string;
  prefix: string;
  secretHash: string;
} {
  const secret = `wp_${environment}_${randomBytes(24).toString("base64url")}`;
  return {
    secret,
    prefix: secret.slice(0, 16),
    secretHash: hashApiKey(secret),
  };
}

export async function authenticate(
  header: string | undefined,
  store: ApiKeyStore,
): Promise<ApiPrincipal> {
  if (!header?.startsWith("Bearer "))
    throw new WebProbeError(
      "AUTHENTICATION_ERROR",
      "A bearer API key is required.",
      401,
    );
  const secret = header.slice(7);
  const record = await store.findByPrefix(secret.slice(0, 16));
  if (!record || record.revokedAt)
    throw new WebProbeError(
      "AUTHENTICATION_ERROR",
      "The API key is invalid or revoked.",
      401,
    );
  const provided = Buffer.from(hashApiKey(secret), "hex");
  const expected = Buffer.from(record.secretHash, "hex");
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  )
    throw new WebProbeError(
      "AUTHENTICATION_ERROR",
      "The API key is invalid or revoked.",
      401,
    );
  await store.touch(record.keyId);
  return { clientId: record.clientId, keyId: record.keyId, name: record.name };
}
