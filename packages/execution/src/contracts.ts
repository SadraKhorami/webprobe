import { Ajv, type ErrorObject } from "ajv";
import type { ContractResult } from "@webprobe/contracts";

const ajv = new Ajv({ allErrors: true, strict: false });
export function validateContract(
  url: string,
  body: unknown,
  schema: Record<string, unknown>,
): ContractResult {
  const validate = ajv.compile(schema);
  const valid = validate(body);
  return {
    url,
    valid: Boolean(valid),
    errors: valid ? [] : (validate.errors ?? []).map(formatError),
  };
}
function formatError(error: ErrorObject): string {
  return `${error.instancePath || "/"} ${error.message ?? "is invalid"}`;
}
