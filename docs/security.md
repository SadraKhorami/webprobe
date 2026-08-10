# Security

The default URL policy accepts only HTTP(S), rejects embedded credentials, and denies every non-unicast range, including loopback, link-local, carrier-grade NAT, private/reserved IPv4, IPv4-mapped IPv6, unique-local IPv6, multicast, and unspecified addresses.

DNS validation and connection are bound together. The HTTP transport supplies the validated address directly to the socket lookup callback, eliminating the check-then-resolve gap used by DNS rebinding. Chromium cannot connect directly: production workers force it through a local egress proxy that resolves, classifies, and pins the destination address before opening HTTP or CONNECT tunnels. Non-proxied WebRTC UDP is disabled and service workers are blocked.

HTTP and crawler redirects are handled manually and every hop is revalidated. Signed webhooks reject redirects entirely so their payload cannot be replayed to a different destination.

Responses, action counts, delays, selectors, crawl depth/pages, capture bodies, execution time, artifacts, and concurrency are bounded. Logs and returned captures redact authentication headers, cookies, API keys, passwords, and tokens. API secrets are hashed and compared in constant time.

Private target access is an explicit trusted-development option, not an accidental default.
