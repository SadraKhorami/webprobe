# WebProbe

Current release: **v1.0.0**

**WebProbe is a programmable web execution and QA API for fetching, rendering, interacting with, inspecting, mocking, scraping, and validating web applications.**

Run isolated Chromium workloads through a structured API, intercept network requests, inject controlled dependency failures, capture console/network activity, extract structured data, execute assertions, and retain debugging artifacts.

```bash
curl http://127.0.0.1:3100/v1/run \
  -H 'Authorization: Bearer wp_dev_…' \
  -H 'Content-Type: application/json' \
  -d '{
    "url":"http://127.0.0.1:3199/checkout",
    "browser":true,
    "mock":[{"url":"**/api/payment","response":{"status":500,"json":{"error":"provider_down"}}}],
    "actions":[{"type":"click","selector":"#pay"},{"type":"wait_for","selector":".payment-error"}],
    "capture":{"network":true,"console":true,"screenshot":true,"trace":true},
    "assert":[{"type":"visible","selector":".payment-error"},{"type":"console_errors","max":1}]
  }'
```

## Architecture

```mermaid
flowchart TD
    A[Client] --> B[Fastify API]

    B --> C[HTTP Engine]
    B --> D[BullMQ Queue]

    D --> E[Redis]

    D --> F[Browser Worker]

    F --> G[Playwright]
    G --> H[Chromium]

    B --> I[PostgreSQL]
    F --> J[Artifact Storage]
```

The API, queue contracts, execution engines, domain logic, persistence, browser lifecycle, and artifact storage are separate boundaries. Browser processes may be reused, but every run receives a new context which is always destroyed.

Outbound HTTP uses an address-pinning transport: the address checked by the URL policy is the address used for the connection. Chromium is forced through the same policy via a local egress proxy. Crawler redirects are revalidated hop-by-hop and webhook redirects are rejected.

## Development

WebProbe targets Node.js 24 LTS and requires PostgreSQL, Redis, and Playwright Chromium. Docker is deliberately not part of this prototype.

```bash
cp .env.example .env
npm install
npx playwright install chromium
npm run db:migrate
npm run db:bootstrap
npm run dev:fixture
npm run dev:worker
npm run dev:api
```

Provision an API client and hashed API key in PostgreSQL before calling `/v1` routes. See [Getting Started](https://github.com/SadraKhorami/webprobe/blob/main/docs/getting-started.md) and [Development](https://github.com/SadraKhorami/webprobe/blob/main/docs/development.md).

## Quality gates

```bash
npm run typecheck
npm run test:coverage
npm run test:browser
npm run docs:build
```

The deterministic fixture includes dynamic rendering, dependency failures, malformed JSON, redirects, console/page errors, cookie/storage state, broken links, and failed assets.

The documentation build publishes the current contract at `/v1/` and `/v1/openapi.json`; `/` redirects to the current supported version. Real PostgreSQL/Redis/BullMQ integration tests run when `TEST_DATABASE_URL` and `TEST_REDIS_URL` are provided and are mandatory in CI.

## Scope

V1 is API-first. Features such as registration, billing, dashboards, multi-region orchestration, CAPTCHA bypass, stealth/evasion, offensive scanning, and AI capabilities are planned and will be added in future releases. See [Architecture](https://github.com/SadraKhorami/webprobe/blob/main/docs/architecture.md) for the full boundary map and [Security](https://github.com/SadraKhorami/webprobe/blob/main/docs/security.md) for target restrictions.

Developed by Sadra Khorami.
