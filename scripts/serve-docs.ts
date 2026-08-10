import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
const root = resolve("docs-dist");
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
};
createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    const requested =
      pathname === "/"
        ? "/index.html"
        : pathname.endsWith("/")
          ? `${pathname}index.html`
          : pathname;
    const candidate = resolve(root, `.${requested}`);
    if (!candidate.startsWith(root)) throw new Error("invalid path");
    const info = await stat(candidate);
    if (!info.isFile()) throw new Error("not a file");
    response.setHeader(
      "content-type",
      types[extname(candidate)] ?? "application/octet-stream",
    );
    createReadStream(candidate).pipe(response);
  } catch {
    response.statusCode = 404;
    response.end("Not found");
  }
}).listen(4173, "127.0.0.1", () =>
  process.stdout.write("WebProbe docs: http://127.0.0.1:4173\n"),
);
