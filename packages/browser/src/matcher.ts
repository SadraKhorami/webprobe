import type {
  InterceptionRule,
  MockRule,
  ModificationRule,
} from "@webprobe/contracts";

const cache = new Map<string, RegExp>();
export function globMatches(pattern: string, url: string): boolean {
  let expression = cache.get(pattern);
  if (!expression) {
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\u0000/g, ".*");
    expression = new RegExp(`^${escaped}$`);
    cache.set(pattern, expression);
  }
  return expression.test(url);
}
export function firstMatchingRule<
  T extends MockRule | ModificationRule | InterceptionRule | { url: string },
>(rules: readonly T[], url: string, method?: string): T | undefined {
  return rules.find(
    (rule) =>
      globMatches(rule.url, url) &&
      (!("method" in rule) || !rule.method || rule.method === method),
  );
}

export function mergeJsonPatch(
  target: unknown,
  patch: Record<string, unknown>,
): unknown {
  if (!target || typeof target !== "object" || Array.isArray(target))
    target = {};
  const output = { ...(target as Record<string, unknown>) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete output[key];
    else if (value && typeof value === "object" && !Array.isArray(value))
      output[key] = mergeJsonPatch(
        output[key],
        value as Record<string, unknown>,
      );
    else output[key] = value;
  }
  return output;
}
