import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type {
  ExtractionIssue,
  ExtractionLeaf,
  ExtractionRule,
} from "@webprobe/contracts";

function normalizeLeaf(rule: ExtractionLeaf): Exclude<ExtractionLeaf, string> {
  return typeof rule === "string" ? { selector: rule } : rule;
}
function readElement(
  element: cheerio.Cheerio<AnyNode>,
  rule: Exclude<ExtractionLeaf, string>,
): string | undefined {
  if (rule.attribute) return element.attr(rule.attribute);
  if (rule.value === "inner_html") return element.html() ?? undefined;
  if (rule.value === "outer_html")
    return element.prop("outerHTML") ?? undefined;
  return element.text().trim();
}

export function extractHtml(
  html: string,
  rules: Record<string, ExtractionRule>,
): { data: Record<string, unknown>; issues: ExtractionIssue[] } {
  const $ = cheerio.load(html);
  const data: Record<string, unknown> = {};
  const issues: ExtractionIssue[] = [];
  for (const [field, rule] of Object.entries(rules)) {
    try {
      if (typeof rule !== "string" && "type" in rule && rule.type === "list") {
        const items: unknown[] = [];
        $(rule.selector).each((_, node) => {
          const root = $(node);
          if (!rule.fields) {
            items.push(root.text().trim());
            return;
          }
          const item: Record<string, unknown> = {};
          for (const [name, childRule] of Object.entries(rule.fields)) {
            const leaf = normalizeLeaf(childRule);
            item[name] =
              readElement(root.find(leaf.selector).first(), leaf) ?? null;
          }
          items.push(item);
        });
        data[field] = items;
      } else {
        const leaf = normalizeLeaf(rule);
        const element = $(leaf.selector).first();
        if (element.length === 0) {
          if (!leaf.optional)
            issues.push({
              field,
              code: "SELECTOR_NOT_FOUND",
              message: `Selector '${leaf.selector}' did not match an element.`,
            });
          data[field] = null;
        } else data[field] = readElement(element, leaf) ?? null;
      }
    } catch (error) {
      issues.push({
        field,
        code: "INVALID_SELECTOR",
        message: error instanceof Error ? error.message : "Invalid selector.",
      });
      data[field] = null;
    }
  }
  return { data, issues };
}
