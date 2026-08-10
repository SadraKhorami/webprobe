# Network inspection

Enable `capture.network`, `capture.requests`, or `capture.responses` deliberately. Each entry records method, URL, resource type, status/failure, and observed duration. Body capture is size-limited; credentials, cookies, keys, password-like fields, and tokens are redacted recursively.

Console messages and uncaught page exceptions are separate collections. This prevents an ordinary `console.error` from masquerading as a JavaScript exception.
