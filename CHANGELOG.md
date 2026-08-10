# Changelog

All notable changes to WebProbe are documented here. Releases follow
[Semantic Versioning](https://semver.org/), and the matching documentation is
published under its major API path (for example, `/v1/`).

## [1.0.0] - 2026-08-11

### Added

- Production-oriented API, execution engine, browser worker, persistence, and
  queue boundaries.
- HTTP, browser, crawl, extraction, assertion, artifact, and signed webhook
  execution flows.
- PostgreSQL migrations and BullMQ-backed browser job processing.
- Versioned OpenAPI and product documentation under `/v1/`.
- Unit, integration, browser, security, coverage, and real-infrastructure CI
  test suites.

### Security

- Public-network-only URL policy with address normalization and DNS pinning.
- Per-hop redirect validation for HTTP and crawler execution.
- A validated browser egress proxy that covers both HTTP requests and HTTPS
  CONNECT tunnels.
- Redirect rejection for webhook delivery to prevent policy bypass.
