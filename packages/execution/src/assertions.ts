import type { Assertion, AssertionResult } from "@webprobe/contracts";

export interface AssertionContext {
  status?: number;
  url: string;
  title?: string;
  data: Record<string, unknown>;
  durationMs: number;
  consoleErrors: number;
  failedRequests: number;
  element?: (
    selector: string,
  ) => Promise<{ exists: boolean; visible: boolean; text: string }>;
}
function pathValue(value: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (current, key) =>
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[key]
          : undefined,
      value,
    );
}
function result(
  assertion: Assertion,
  passed: boolean,
  actual?: unknown,
  expected?: unknown,
  message?: string,
): AssertionResult {
  return {
    type: assertion.type,
    passed,
    ...(expected !== undefined ? { expected } : {}),
    ...(actual !== undefined ? { actual } : {}),
    ...(assertion.selector ? { selector: assertion.selector } : {}),
    ...(assertion.path ? { path: assertion.path } : {}),
    ...(message ? { message } : {}),
  };
}

export async function evaluateAssertions(
  assertions: readonly Assertion[],
  context: AssertionContext,
): Promise<AssertionResult[]> {
  const output: AssertionResult[] = [];
  for (const assertion of assertions) {
    switch (assertion.type) {
      case "status":
        output.push(
          result(
            assertion,
            context.status === assertion.equals,
            context.status,
            assertion.equals,
          ),
        );
        break;
      case "url_equals":
        output.push(
          result(
            assertion,
            context.url === assertion.value,
            context.url,
            assertion.value,
          ),
        );
        break;
      case "url_contains":
        output.push(
          result(
            assertion,
            context.url.includes(String(assertion.value)),
            context.url,
            assertion.value,
          ),
        );
        break;
      case "title_equals":
        output.push(
          result(
            assertion,
            context.title === assertion.value,
            context.title,
            assertion.value,
          ),
        );
        break;
      case "console_errors":
        output.push(
          result(
            assertion,
            context.consoleErrors <= Number(assertion.max ?? 0),
            context.consoleErrors,
            assertion.max ?? 0,
          ),
        );
        break;
      case "failed_requests":
        output.push(
          result(
            assertion,
            context.failedRequests <= Number(assertion.max ?? 0),
            context.failedRequests,
            assertion.max ?? 0,
          ),
        );
        break;
      case "response_time":
        output.push(
          result(
            assertion,
            context.durationMs <= Number(assertion.max ?? assertion.value),
            context.durationMs,
            assertion.max ?? assertion.value,
          ),
        );
        break;
      case "min_items": {
        const value = pathValue(context.data, assertion.path ?? "");
        const actual = Array.isArray(value) ? value.length : 0;
        output.push(
          result(
            assertion,
            actual >= Number(assertion.value),
            actual,
            assertion.value,
          ),
        );
        break;
      }
      case "max_items": {
        const value = pathValue(context.data, assertion.path ?? "");
        const actual = Array.isArray(value) ? value.length : 0;
        output.push(
          result(
            assertion,
            actual <= Number(assertion.value),
            actual,
            assertion.value,
          ),
        );
        break;
      }
      case "json_path_equals": {
        const actual = pathValue(context.data, assertion.path ?? "");
        output.push(
          result(
            assertion,
            Object.is(actual, assertion.value ?? assertion.equals),
            actual,
            assertion.value ?? assertion.equals,
          ),
        );
        break;
      }
      case "visible":
      case "hidden":
      case "exists":
      case "text_contains": {
        if (!assertion.selector || !context.element) {
          output.push(
            result(
              assertion,
              false,
              undefined,
              undefined,
              "This assertion requires browser execution and a selector.",
            ),
          );
          break;
        }
        const element = await context.element(assertion.selector);
        if (assertion.type === "visible")
          output.push(
            result(assertion, element.visible, element.visible, true),
          );
        else if (assertion.type === "hidden")
          output.push(
            result(assertion, !element.visible, element.visible, false),
          );
        else if (assertion.type === "exists")
          output.push(result(assertion, element.exists, element.exists, true));
        else
          output.push(
            result(
              assertion,
              element.text.includes(String(assertion.value)),
              element.text,
              assertion.value,
            ),
          );
        break;
      }
    }
  }
  return output;
}
