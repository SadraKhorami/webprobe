import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { marked } from "marked";
import { gfmHeadingId } from "marked-gfm-heading-id";
import { markedHighlight } from "marked-highlight";
import hljs from "highlight.js";

interface DocsVersion {
  id: string;
  label: string;
  release: string;
  status: "current" | "supported" | "archived";
  source: string;
}

interface VersionManifest {
  current: string;
  versions: DocsVersion[];
}

const sourceRoot = resolve("docs");
const outputRoot = resolve("docs-dist");
const basePath = normalizeBasePath(process.env.DOCS_BASE_PATH ?? "");
const manifest = JSON.parse(
  await readFile(resolve(sourceRoot, "versions.json"), "utf8"),
) as VersionManifest;
if (!manifest.versions.some(({ id }) => id === manifest.current))
  throw new Error(
    "Current documentation version is missing from docs/versions.json.",
  );

const groups = [
  [
    "Start",
    [
      ["Overview", "index"],
      ["Getting Started", "getting-started"],
      ["API & Authentication", "api"],
    ],
  ],
  [
    "Execute",
    [
      ["Execution Model", "execution-model"],
      ["Browser Workers", "browser-workers"],
      ["Extraction", "scraping-and-extraction"],
      ["Request Shaping", "request-shaping"],
    ],
  ],
  [
    "Inspect & Test",
    [
      ["Network Inspection", "network-inspection"],
      ["Mocking", "mocking"],
      ["Fault Injection", "fault-injection"],
      ["Assertions", "assertions"],
      ["Contract Validation", "contract-validation"],
    ],
  ],
  [
    "Operate",
    [
      ["Async Jobs", "async-jobs"],
      ["Webhooks", "webhooks"],
      ["Errors", "errors"],
      ["Security", "security"],
      ["Observability", "observability"],
    ],
  ],
  [
    "Contribute",
    [
      ["Architecture", "architecture"],
      ["Development", "development"],
      ["Testing", "testing"],
      ["Versioning", "versioning"],
    ],
  ],
] as const;

marked.use(
  gfmHeadingId(),
  markedHighlight({
    langPrefix: "hljs language-",
    highlight(code, language) {
      return language && hljs.getLanguage(language)
        ? hljs.highlight(code, { language }).value
        : hljs.highlightAuto(code).value;
    },
  }),
);

await rm(outputRoot, { recursive: true, force: true });
await mkdir(outputRoot, { recursive: true });

for (const version of manifest.versions) await buildVersion(version);

const current = manifest.versions.find(({ id }) => id === manifest.current)!;
const currentUrl = docsUrl(`/${manifest.current}/`);
const currentRedirect = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${currentUrl}"><link rel="canonical" href="${currentUrl}"></head><body><a href="${currentUrl}">Open WebProbe ${current.release} · API ${current.label} documentation</a></body></html>`;
const css = `${await readFile(resolve(sourceRoot, "site.css"), "utf8")}\n${await readFile(resolve("node_modules/highlight.js/styles/github-dark.min.css"), "utf8")}`;
await Promise.all([
  writeFile(resolve(outputRoot, "index.html"), currentRedirect),
  writeFile(
    resolve(outputRoot, "versions.json"),
    JSON.stringify(manifest, null, 2),
  ),
  writeFile(resolve(outputRoot, "site.css"), css),
  cp(resolve(sourceRoot, "site.js"), resolve(outputRoot, "site.js")),
  cp(
    resolve(sourceRoot, "public", "mark.svg"),
    resolve(outputRoot, "mark.svg"),
  ),
  cp(
    resolve("node_modules", "mermaid", "dist", "mermaid.min.js"),
    resolve(outputRoot, "mermaid.min.js"),
  ),
]);
process.stdout.write(
  `Built versioned documentation (${manifest.current}) at ${outputRoot}\n`,
);

async function buildVersion(version: DocsVersion): Promise<void> {
  const source = resolve(sourceRoot, version.source);
  const output = resolve(outputRoot, version.id);
  await mkdir(output, { recursive: true });
  const navigation = (active: string) =>
    groups
      .map(
        ([group, entries]) =>
          `<h3>${group}</h3>${entries.map(([label, slug]) => `<a class="${slug === active ? "active" : ""}" href="${docsUrl(`/${version.id}/${slug === "index" ? "" : `${slug}.html`}`)}">${label}</a>`).join("")}`,
      )
      .join("");
  const versionOptions = manifest.versions
    .map(
      (entry) =>
        `<option value="${entry.id}" ${entry.id === version.id ? "selected" : ""}>${entry.release} · API ${entry.label}${entry.status === "current" ? " · current" : ""}</option>`,
    )
    .join("");

  for (const file of (await readdir(source)).filter((name) =>
    name.endsWith(".md"),
  )) {
    const slug = basename(file, ".md");
    const markdown = renderMermaidBlocks(
      (await readFile(resolve(source, file), "utf8")).replace(
        /\]\(\.\/([^)]+)\.md\)/g,
        `](${docsUrl(`/${version.id}/$1.html`)})`,
      ),
    );
    const content = await marked.parse(markdown);
    const canonicalPath = docsUrl(
      `/${version.id}/${slug === "index" ? "" : `${slug}.html`}`,
    );
    const html = `<!doctype html><html lang="en" data-docs-version="${version.id}" data-docs-page="${slug}" data-docs-base="${basePath}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="WebProbe ${version.release} · API ${version.label} programmable web execution and QA API documentation"><title>${slug === "index" ? `WebProbe ${version.release} · API ${version.label} Documentation` : `${slug.replaceAll("-", " ")} · WebProbe ${version.release}`}</title><link rel="canonical" href="${canonicalPath}"><link rel="icon" href="${docsUrl("/mark.svg")}"><link rel="stylesheet" href="${docsUrl("/site.css")}"></head><body><header class="top"><a class="brand" href="${docsUrl(`/${version.id}/`)}"><img src="${docsUrl("/mark.svg")}" alt=""><span>WebProbe</span></a><select class="version" aria-label="Documentation version">${versionOptions}</select><div class="search"><input id="search" type="search" placeholder="Search navigation…" aria-label="Search documentation"></div><button class="theme" aria-label="Toggle color theme">◐</button></header><div class="shell"><aside class="side"><nav>${navigation(slug)}</nav></aside><main><div class="version-badge">WebProbe ${version.release} · API ${version.label}</div>${content}</main></div><script src="${docsUrl("/mermaid.min.js")}"></script><script src="${docsUrl("/site.js")}"></script></body></html>`;
    await writeFile(
      resolve(output, slug === "index" ? "index.html" : `${slug}.html`),
      html,
    );
  }
  await cp(
    resolve(sourceRoot, "public", "openapi.json"),
    resolve(output, "openapi.json"),
  );
}

function normalizeBasePath(value: string): string {
  if (!value || value === "/") return "";
  return `/${value.replace(/^\/+|\/+$/g, "")}`;
}

function docsUrl(path: string): string {
  return `${basePath}${path.startsWith("/") ? path : `/${path}`}`;
}

function renderMermaidBlocks(markdown: string): string {
  return markdown.replace(
    /```mermaid\s*\n([\s\S]*?)```/g,
    (_, diagram: string) =>
      `<pre class="mermaid">${escapeHtml(diagram.trim())}</pre>`,
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
