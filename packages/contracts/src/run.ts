import { Type, type Static } from "@sinclair/typebox";
import { PLATFORM_LIMITS } from "./limits.js";

const HeadersSchema = Type.Record(
  Type.String({ maxLength: 256 }),
  Type.String({ maxLength: 16_384 }),
  { maxProperties: 100 },
);
const JsonValueSchema = Type.Unknown();
const SelectorSchema = Type.String({
  minLength: 1,
  maxLength: PLATFORM_LIMITS.maxSelectorLength,
});

export const BrowserProfileSchema = Type.Object(
  {
    user_agent: Type.Optional(Type.String({ maxLength: 2_048 })),
    locale: Type.Optional(Type.String({ maxLength: 64 })),
    timezone: Type.Optional(Type.String({ maxLength: 128 })),
    color_scheme: Type.Optional(
      Type.Union([
        Type.Literal("light"),
        Type.Literal("dark"),
        Type.Literal("no-preference"),
      ]),
    ),
    viewport: Type.Optional(
      Type.Object({
        width: Type.Integer({ minimum: 1, maximum: 7_680 }),
        height: Type.Integer({ minimum: 1, maximum: 7_680 }),
      }),
    ),
    device_scale_factor: Type.Optional(
      Type.Number({ minimum: 0.1, maximum: 4 }),
    ),
    mobile: Type.Optional(Type.Boolean()),
    touch: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const BrowserSchema = Type.Union([
  Type.Boolean(),
  Type.Object(
    {
      engine: Type.Optional(Type.Literal("chromium")),
      profile: Type.Optional(BrowserProfileSchema),
    },
    { additionalProperties: false },
  ),
]);

export const ActionSchema = Type.Union([
  Type.Object(
    {
      type: Type.Literal("navigate"),
      url: Type.String({ format: "uri" }),
      timeout: Type.Optional(
        Type.Integer({
          minimum: 1,
          maximum: PLATFORM_LIMITS.navigationTimeoutMs,
        }),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("click"),
      selector: SelectorSchema,
      timeout: Type.Optional(
        Type.Integer({ minimum: 1, maximum: PLATFORM_LIMITS.actionTimeoutMs }),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("fill"),
      selector: SelectorSchema,
      value: Type.String({ maxLength: 100_000 }),
      timeout: Type.Optional(
        Type.Integer({ minimum: 1, maximum: PLATFORM_LIMITS.actionTimeoutMs }),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("press"),
      selector: Type.Optional(SelectorSchema),
      key: Type.String({ minLength: 1, maxLength: 100 }),
      timeout: Type.Optional(
        Type.Integer({ minimum: 1, maximum: PLATFORM_LIMITS.actionTimeoutMs }),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("wait"),
      duration_ms: Type.Integer({
        minimum: 0,
        maximum: PLATFORM_LIMITS.actionTimeoutMs,
      }),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("wait_for"),
      selector: SelectorSchema,
      state: Type.Optional(
        Type.Union([
          Type.Literal("attached"),
          Type.Literal("detached"),
          Type.Literal("visible"),
          Type.Literal("hidden"),
        ]),
      ),
      timeout: Type.Optional(
        Type.Integer({ minimum: 1, maximum: PLATFORM_LIMITS.actionTimeoutMs }),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("scroll"),
      selector: Type.Optional(SelectorSchema),
      x: Type.Optional(Type.Integer({ minimum: -100_000, maximum: 100_000 })),
      y: Type.Optional(Type.Integer({ minimum: -100_000, maximum: 100_000 })),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("select"),
      selector: SelectorSchema,
      value: Type.Union([
        Type.String(),
        Type.Array(Type.String(), { maxItems: 100 }),
      ]),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("hover"),
      selector: SelectorSchema,
      timeout: Type.Optional(
        Type.Integer({ minimum: 1, maximum: PLATFORM_LIMITS.actionTimeoutMs }),
      ),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("screenshot"),
      name: Type.Optional(
        Type.String({ pattern: "^[a-zA-Z0-9_-]+$", maxLength: 100 }),
      ),
      selector: Type.Optional(SelectorSchema),
      full_page: Type.Optional(Type.Boolean()),
    },
    { additionalProperties: false },
  ),
]);

export const ExtractionLeafSchema = Type.Union([
  SelectorSchema,
  Type.Object(
    {
      selector: SelectorSchema,
      attribute: Type.Optional(Type.String({ maxLength: 256 })),
      value: Type.Optional(
        Type.Union([
          Type.Literal("text"),
          Type.Literal("inner_html"),
          Type.Literal("outer_html"),
        ]),
      ),
      optional: Type.Optional(Type.Boolean()),
    },
    { additionalProperties: false },
  ),
]);

export const ExtractionRuleSchema = Type.Union([
  ExtractionLeafSchema,
  Type.Object(
    {
      selector: SelectorSchema,
      type: Type.Literal("list"),
      fields: Type.Optional(
        Type.Record(Type.String({ maxLength: 128 }), ExtractionLeafSchema, {
          maxProperties: PLATFORM_LIMITS.maxExtractionFields,
        }),
      ),
    },
    { additionalProperties: false },
  ),
]);

export const MockRuleSchema = Type.Object(
  {
    url: Type.String({ minLength: 1, maxLength: 2_048 }),
    method: Type.Optional(
      Type.Union([
        Type.Literal("GET"),
        Type.Literal("POST"),
        Type.Literal("PUT"),
        Type.Literal("PATCH"),
        Type.Literal("DELETE"),
      ]),
    ),
    delay_ms: Type.Optional(
      Type.Integer({ minimum: 0, maximum: PLATFORM_LIMITS.actionTimeoutMs }),
    ),
    abort: Type.Optional(
      Type.Union([
        Type.Literal("failed"),
        Type.Literal("aborted"),
        Type.Literal("timedout"),
        Type.Literal("connectionrefused"),
        Type.Literal("connectionreset"),
        Type.Literal("internetdisconnected"),
      ]),
    ),
    response: Type.Optional(
      Type.Object(
        {
          status: Type.Optional(Type.Integer({ minimum: 100, maximum: 599 })),
          headers: Type.Optional(HeadersSchema),
          json: Type.Optional(JsonValueSchema),
          body: Type.Optional(
            Type.String({ maxLength: PLATFORM_LIMITS.maxResponseBytes }),
          ),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const ModificationRuleSchema = Type.Object(
  {
    url: Type.String({ minLength: 1, maxLength: 2_048 }),
    json_patch: Type.Optional(
      Type.Record(Type.String({ maxLength: 256 }), JsonValueSchema, {
        maxProperties: 100,
      }),
    ),
    headers: Type.Optional(HeadersSchema),
    remove_headers: Type.Optional(
      Type.Array(Type.String({ maxLength: 256 }), { maxItems: 100 }),
    ),
  },
  { additionalProperties: false },
);

export const InterceptionRuleSchema = Type.Object(
  {
    url: Type.String({ minLength: 1, maxLength: 2_048 }),
    method: Type.Optional(
      Type.Union([
        Type.Literal("GET"),
        Type.Literal("POST"),
        Type.Literal("PUT"),
        Type.Literal("PATCH"),
        Type.Literal("DELETE"),
      ]),
    ),
    action: Type.Union([
      Type.Literal("capture"),
      Type.Literal("continue"),
      Type.Literal("abort"),
      Type.Literal("mock"),
      Type.Literal("modify_request"),
    ]),
    headers: Type.Optional(HeadersSchema),
    remove_headers: Type.Optional(
      Type.Array(Type.String({ maxLength: 256 }), { maxItems: 100 }),
    ),
    body: Type.Optional(
      Type.String({ maxLength: PLATFORM_LIMITS.maxResponseBytes }),
    ),
    abort: Type.Optional(Type.Literal("failed")),
    response: Type.Optional(
      Type.Object(
        {
          status: Type.Optional(Type.Integer({ minimum: 100, maximum: 599 })),
          headers: Type.Optional(HeadersSchema),
          json: Type.Optional(JsonValueSchema),
          body: Type.Optional(
            Type.String({ maxLength: PLATFORM_LIMITS.maxResponseBytes }),
          ),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const NetworkProfileSchema = Type.Union([
  Type.Union([
    Type.Literal("offline"),
    Type.Literal("slow-3g"),
    Type.Literal("fast-3g"),
    Type.Literal("4g"),
  ]),
  Type.Object(
    {
      latency_ms: Type.Integer({ minimum: 0, maximum: 30_000 }),
      download_kbps: Type.Integer({ minimum: 1, maximum: 1_000_000 }),
      upload_kbps: Type.Integer({ minimum: 1, maximum: 1_000_000 }),
    },
    { additionalProperties: false },
  ),
]);

export const AssertionSchema = Type.Object(
  {
    type: Type.Union([
      Type.Literal("status"),
      Type.Literal("url_equals"),
      Type.Literal("url_contains"),
      Type.Literal("title_equals"),
      Type.Literal("visible"),
      Type.Literal("hidden"),
      Type.Literal("exists"),
      Type.Literal("text_contains"),
      Type.Literal("console_errors"),
      Type.Literal("failed_requests"),
      Type.Literal("response_time"),
      Type.Literal("min_items"),
      Type.Literal("max_items"),
      Type.Literal("json_path_equals"),
    ]),
    selector: Type.Optional(SelectorSchema),
    path: Type.Optional(Type.String({ maxLength: 1_000 })),
    equals: Type.Optional(JsonValueSchema),
    value: Type.Optional(JsonValueSchema),
    max: Type.Optional(Type.Number()),
  },
  { additionalProperties: false },
);

export const CaptureSchema = Type.Object(
  {
    network: Type.Optional(Type.Boolean()),
    console: Type.Optional(Type.Boolean()),
    requests: Type.Optional(Type.Boolean()),
    responses: Type.Optional(Type.Boolean()),
    trace: Type.Optional(Type.Boolean()),
    screenshot: Type.Optional(
      Type.Union([
        Type.Boolean(),
        Type.Object(
          {
            full_page: Type.Optional(Type.Boolean()),
            format: Type.Optional(
              Type.Union([Type.Literal("png"), Type.Literal("jpeg")]),
            ),
            selector: Type.Optional(SelectorSchema),
          },
          { additionalProperties: false },
        ),
      ]),
    ),
  },
  { additionalProperties: false },
);

export const RunRequestSchema = Type.Object(
  {
    url: Type.String({ format: "uri", maxLength: 4_096 }),
    mode: Type.Optional(
      Type.Union([Type.Literal("sync"), Type.Literal("async")]),
    ),
    method: Type.Optional(
      Type.Union([
        Type.Literal("GET"),
        Type.Literal("POST"),
        Type.Literal("PUT"),
        Type.Literal("PATCH"),
        Type.Literal("DELETE"),
      ]),
    ),
    headers: Type.Optional(HeadersSchema),
    body: Type.Optional(JsonValueSchema),
    form: Type.Optional(
      Type.Record(
        Type.String({ maxLength: 256 }),
        Type.Union([
          Type.String({ maxLength: 100_000 }),
          Type.Number(),
          Type.Boolean(),
        ]),
        { maxProperties: 1_000 },
      ),
    ),
    request: Type.Optional(
      Type.Object(
        {
          headers: Type.Optional(HeadersSchema),
          remove_headers: Type.Optional(
            Type.Array(Type.String({ maxLength: 256 }), { maxItems: 100 }),
          ),
        },
        { additionalProperties: false },
      ),
    ),
    browser: Type.Optional(BrowserSchema),
    cookies: Type.Optional(
      Type.Array(
        Type.Object(
          {
            name: Type.String({ minLength: 1, maxLength: 256 }),
            value: Type.String({ maxLength: 16_384 }),
            domain: Type.Optional(Type.String({ maxLength: 253 })),
            path: Type.Optional(Type.String({ maxLength: 2_048 })),
            secure: Type.Optional(Type.Boolean()),
            httpOnly: Type.Optional(Type.Boolean()),
            sameSite: Type.Optional(
              Type.Union([
                Type.Literal("Strict"),
                Type.Literal("Lax"),
                Type.Literal("None"),
              ]),
            ),
          },
          { additionalProperties: false },
        ),
        { maxItems: 100 },
      ),
    ),
    storage: Type.Optional(
      Type.Object(
        {
          local: Type.Optional(
            Type.Record(Type.String(), Type.String(), { maxProperties: 100 }),
          ),
          session: Type.Optional(
            Type.Record(Type.String(), Type.String(), { maxProperties: 100 }),
          ),
        },
        { additionalProperties: false },
      ),
    ),
    session: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: PLATFORM_LIMITS.maxSessionNameLength,
        pattern: "^[a-zA-Z0-9_-]+$",
      }),
    ),
    timeout: Type.Optional(
      Type.Integer({ minimum: 1, maximum: PLATFORM_LIMITS.executionTimeoutMs }),
    ),
    wait: Type.Optional(
      Type.Integer({ minimum: 0, maximum: PLATFORM_LIMITS.actionTimeoutMs }),
    ),
    wait_for: Type.Optional(
      Type.Object(
        {
          selector: SelectorSchema,
          timeout: Type.Optional(
            Type.Integer({
              minimum: 1,
              maximum: PLATFORM_LIMITS.navigationTimeoutMs,
            }),
          ),
        },
        { additionalProperties: false },
      ),
    ),
    wait_until: Type.Optional(
      Type.Union([
        Type.Literal("load"),
        Type.Literal("domcontentloaded"),
        Type.Literal("networkidle"),
      ]),
    ),
    actions: Type.Optional(
      Type.Array(ActionSchema, { maxItems: PLATFORM_LIMITS.maxActions }),
    ),
    extract: Type.Optional(
      Type.Record(Type.String({ maxLength: 128 }), ExtractionRuleSchema, {
        maxProperties: PLATFORM_LIMITS.maxExtractionFields,
      }),
    ),
    capture: Type.Optional(CaptureSchema),
    mock: Type.Optional(
      Type.Array(MockRuleSchema, { maxItems: PLATFORM_LIMITS.maxMocks }),
    ),
    intercept: Type.Optional(
      Type.Array(InterceptionRuleSchema, {
        maxItems: PLATFORM_LIMITS.maxMocks,
      }),
    ),
    modify_response: Type.Optional(
      Type.Array(ModificationRuleSchema, {
        maxItems: PLATFORM_LIMITS.maxMocks,
      }),
    ),
    network: Type.Optional(NetworkProfileSchema),
    assert: Type.Optional(Type.Array(AssertionSchema, { maxItems: 100 })),
    validate: Type.Optional(
      Type.Object(
        {
          responses: Type.Array(
            Type.Object(
              {
                url: Type.String({ maxLength: 2_048 }),
                schema: Type.Record(Type.String(), Type.Unknown()),
              },
              { additionalProperties: false },
            ),
            { maxItems: 30 },
          ),
        },
        { additionalProperties: false },
      ),
    ),
    webhook: Type.Optional(
      Type.Object(
        { url: Type.String({ format: "uri", maxLength: 4_096 }) },
        { additionalProperties: false },
      ),
    ),
    crawl: Type.Optional(
      Type.Object(
        {
          depth: Type.Optional(
            Type.Integer({
              minimum: 0,
              maximum: PLATFORM_LIMITS.maxCrawlDepth,
            }),
          ),
          same_origin: Type.Optional(Type.Boolean()),
          max_pages: Type.Optional(
            Type.Integer({
              minimum: 1,
              maximum: PLATFORM_LIMITS.maxCrawlPages,
            }),
          ),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false, $id: "RunRequest" },
);

export type RunRequest = Static<typeof RunRequestSchema>;
export type Action = Static<typeof ActionSchema>;
export type ExtractionRule = Static<typeof ExtractionRuleSchema>;
export type ExtractionLeaf = Static<typeof ExtractionLeafSchema>;
export type MockRule = Static<typeof MockRuleSchema>;
export type ModificationRule = Static<typeof ModificationRuleSchema>;
export type InterceptionRule = Static<typeof InterceptionRuleSchema>;
export type Assertion = Static<typeof AssertionSchema>;

export interface ActionResult {
  index: number;
  type: string;
  started_at: string;
  duration_ms: number;
  status: "completed" | "failed";
  error?: PublicError;
}
export interface AssertionResult {
  type: string;
  passed: boolean;
  expected?: unknown;
  actual?: unknown;
  selector?: string;
  path?: string;
  message?: string;
}
export interface ExtractionIssue {
  field: string;
  code: "SELECTOR_NOT_FOUND" | "INVALID_SELECTOR" | "PAGE_EXECUTION_ERROR";
  message: string;
}
export interface NetworkEntry {
  method: string;
  url: string;
  status?: number;
  resource_type: string;
  duration_ms?: number;
  request_headers?: Record<string, string>;
  request_body?: unknown;
  response_headers?: Record<string, string>;
  response_body?: unknown;
  failed?: string;
}
export interface ConsoleEntry {
  level: string;
  message: string;
  timestamp: string;
}
export interface PageError {
  type: "pageerror";
  message: string;
  stack?: string;
  timestamp: string;
}
export interface ArtifactReference {
  id: string;
  type: "screenshot" | "trace" | "html";
  path: string;
  mime_type: string;
  size: number;
  expires_at: string;
}
export interface PublicError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
export interface ContractResult {
  url: string;
  valid: boolean;
  errors: string[];
}
export interface CrawlResult {
  pages: number;
  results: Array<{
    url: string;
    status?: number;
    title?: string;
    canonical?: string;
    h1_count?: number;
    console_errors?: number;
  }>;
  broken_links: Array<{
    source: string;
    target: string;
    status?: number;
    internal: boolean;
  }>;
  failed_assets: Array<{
    source: string;
    url: string;
    status?: number;
    type: string;
  }>;
}

export interface RunResult {
  request_id: string;
  execution_status: "completed" | "failed";
  test_status: "passed" | "failed" | "not_evaluated";
  engine: "http" | "browser" | "crawler";
  duration_ms: number;
  retry_count: number;
  page?: {
    status?: number;
    url: string;
    final_url: string;
    title?: string;
    headers?: Record<string, string>;
  };
  data?: Record<string, unknown>;
  extraction_issues?: ExtractionIssue[];
  actions?: ActionResult[];
  assertions?: AssertionResult[];
  network?: NetworkEntry[];
  console?: ConsoleEntry[];
  errors?: PageError[];
  contracts?: ContractResult[];
  artifacts?: ArtifactReference[];
  crawl?: CrawlResult;
  mocks?: { matched: number };
  timings: {
    queued_ms?: number;
    ttfb_ms?: number;
    render_ms?: number;
    actions_ms?: number;
    total_ms: number;
  };
  error?: PublicError;
}

export interface AsyncJobResponse {
  id: string;
  request_id: string;
  status: "queued";
}
export interface JobStatusResponse {
  id: string;
  request_id: string;
  status:
    | "queued"
    | "assigned"
    | "running"
    | "completed"
    | "failed"
    | "cancelled"
    | "expired";
  result?: RunResult;
  error?: PublicError;
}

export function requiresBrowser(request: RunRequest): boolean {
  return (
    request.browser === true ||
    typeof request.browser === "object" ||
    Boolean(
      request.actions?.length ||
      request.wait ||
      request.wait_for ||
      request.mock?.length ||
      request.intercept?.length ||
      request.modify_response?.length ||
      request.storage ||
      request.session ||
      request.network ||
      request.capture?.screenshot ||
      request.capture?.trace ||
      request.capture?.console ||
      request.capture?.network ||
      request.capture?.requests ||
      request.capture?.responses ||
      request.validate?.responses.length ||
      request.assert?.some((assertion) =>
        [
          "visible",
          "hidden",
          "exists",
          "text_contains",
          "console_errors",
          "failed_requests",
        ].includes(assertion.type),
      ),
    )
  );
}

export const PublicErrorSchema = Type.Object(
  {
    code: Type.String(),
    message: Type.String(),
    details: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  },
  { additionalProperties: false },
);
export const AssertionResultSchema = Type.Object(
  {
    type: Type.String(),
    passed: Type.Boolean(),
    expected: Type.Optional(Type.Unknown()),
    actual: Type.Optional(Type.Unknown()),
    selector: Type.Optional(Type.String()),
    path: Type.Optional(Type.String()),
    message: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);
export const ActionResultSchema = Type.Object(
  {
    index: Type.Integer(),
    type: Type.String(),
    started_at: Type.String({ format: "date-time" }),
    duration_ms: Type.Integer(),
    status: Type.Union([Type.Literal("completed"), Type.Literal("failed")]),
    error: Type.Optional(PublicErrorSchema),
  },
  { additionalProperties: false },
);
export const ArtifactReferenceSchema = Type.Object(
  {
    id: Type.String(),
    type: Type.Union([
      Type.Literal("screenshot"),
      Type.Literal("trace"),
      Type.Literal("html"),
    ]),
    path: Type.String(),
    mime_type: Type.String(),
    size: Type.Integer(),
    expires_at: Type.String({ format: "date-time" }),
  },
  { additionalProperties: false },
);
export const RunResultSchema = Type.Object(
  {
    request_id: Type.String(),
    execution_status: Type.Union([
      Type.Literal("completed"),
      Type.Literal("failed"),
    ]),
    test_status: Type.Union([
      Type.Literal("passed"),
      Type.Literal("failed"),
      Type.Literal("not_evaluated"),
    ]),
    engine: Type.Union([
      Type.Literal("http"),
      Type.Literal("browser"),
      Type.Literal("crawler"),
    ]),
    duration_ms: Type.Integer(),
    retry_count: Type.Integer(),
    page: Type.Optional(
      Type.Object(
        {
          status: Type.Optional(Type.Integer()),
          url: Type.String(),
          final_url: Type.String(),
          title: Type.Optional(Type.String()),
          headers: Type.Optional(HeadersSchema),
        },
        { additionalProperties: false },
      ),
    ),
    data: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    actions: Type.Optional(Type.Array(ActionResultSchema)),
    assertions: Type.Optional(Type.Array(AssertionResultSchema)),
    network: Type.Optional(Type.Array(Type.Unknown())),
    console: Type.Optional(Type.Array(Type.Unknown())),
    errors: Type.Optional(Type.Array(Type.Unknown())),
    contracts: Type.Optional(Type.Array(Type.Unknown())),
    artifacts: Type.Optional(Type.Array(ArtifactReferenceSchema)),
    crawl: Type.Optional(Type.Unknown()),
    mocks: Type.Optional(Type.Object({ matched: Type.Integer() })),
    timings: Type.Object({
      queued_ms: Type.Optional(Type.Integer()),
      ttfb_ms: Type.Optional(Type.Integer()),
      render_ms: Type.Optional(Type.Integer()),
      actions_ms: Type.Optional(Type.Integer()),
      total_ms: Type.Integer(),
    }),
    error: Type.Optional(PublicErrorSchema),
    extraction_issues: Type.Optional(Type.Array(Type.Unknown())),
  },
  { additionalProperties: false },
);
export const AsyncJobResponseSchema = Type.Object(
  {
    id: Type.String(),
    request_id: Type.String(),
    status: Type.Literal("queued"),
  },
  { additionalProperties: false },
);
export const JobStatusResponseSchema = Type.Object(
  {
    id: Type.String(),
    request_id: Type.String(),
    status: Type.Union([
      Type.Literal("queued"),
      Type.Literal("assigned"),
      Type.Literal("running"),
      Type.Literal("completed"),
      Type.Literal("failed"),
      Type.Literal("cancelled"),
      Type.Literal("expired"),
    ]),
    result: Type.Optional(RunResultSchema),
    error: Type.Optional(PublicErrorSchema),
  },
  { additionalProperties: false },
);
