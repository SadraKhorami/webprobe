import { describe, expect, it, vi } from "vitest";
import { UrlPolicy } from "@webprobe/core";
import { HttpEngine } from "./http-engine.js";

class TestUrlPolicy extends UrlPolicy {
  constructor() {
    super(true);
  }
  override async assertAllowed(value: string): Promise<URL> {
    return new URL(value);
  }
}

describe("HTTP engine", () => {
  it("shapes requests, extracts HTML, and reports assertion state", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      expect(new Headers(init?.headers).get("x-test")).toBe("yes");
      return new Response('<h1>Probe</h1><div class="item">A</div>', {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    });
    const engine = new HttpEngine({
      urlPolicy: new TestUrlPolicy(),
      fetch: fetchMock,
    });
    const result = await engine.execute("run_test", {
      url: "http://fixture.test",
      request: { headers: { "x-test": "yes" } },
      extract: { title: "h1", items: { selector: ".item", type: "list" } },
      assert: [{ type: "min_items", path: "items", value: 1 }],
    });
    expect(result.execution_status).toBe("completed");
    expect(result.test_status).toBe("passed");
    expect(result.data).toMatchObject({ title: "Probe", items: ["A"] });
  });
});
