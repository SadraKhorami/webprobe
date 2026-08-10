import Fastify from "fastify";

const app = Fastify({ logger: false });
app.get("/health", async () => ({ status: "ok" }));
app.get("/", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "WebProbe Fixture",
        `<h1>Fixture home</h1><nav><a href="/products">Products</a><a href="/broken">Broken target</a></nav><img src="/assets/missing.png" alt="broken">`,
      ),
    ),
);
app.get("/products", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "Products",
        `<h1>Products</h1><section id="products"><article class="product"><h2 class="title">Probe One</h2><span class="price">$49</span><a href="/product/one">View</a></article><article class="product"><h2 class="title">Probe Two</h2><span class="price">$79</span><a href="/product/two">View</a></article></section>`,
      ),
    ),
);
app.get("/dynamic", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "Dynamic",
        `<h1>Dynamic</h1><div id="products">Loading</div><script>setTimeout(()=>{document.querySelector('#products').innerHTML='<span class="loaded">Rendered</span>'},150)</script>`,
      ),
    ),
);
app.get("/contract", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "Contract",
        `<h1>Contract</h1><pre id="done">Loading</pre><script>fetch('/api/success').then(r=>r.json()).then(data=>document.querySelector('#done').textContent=JSON.stringify(data))</script>`,
      ),
    ),
);
app.get("/slow-ui", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "Slow UI",
        `<h1>Slow UI</h1><button id="load">Load</button><div class="spinner" hidden>Loading</div><div id="count">0</div><script>let count=0;document.querySelector('#load').onclick=async()=>{count++;document.querySelector('#count').textContent=count;document.querySelector('.spinner').hidden=false;await fetch('/api/slow');document.querySelector('.spinner').hidden=true}</script>`,
      ),
    ),
);
app.get("/checkout", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "Checkout",
        `<h1>Checkout</h1><button id="pay">Pay</button><div class="spinner" hidden>Loading</div><div class="payment-error" hidden></div><script>document.querySelector('#pay').onclick=async()=>{document.querySelector('.spinner').hidden=false;try{const r=await fetch('/api/payment',{method:'POST'});if(!r.ok)throw new Error('payment failed');location.href='/success'}catch(e){console.error(e.message);const n=document.querySelector('.payment-error');n.hidden=false;n.textContent='Payment service unavailable'}finally{document.querySelector('.spinner').hidden=true}}</script>`,
      ),
    ),
);
app.get("/state", async (request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "State",
        `<h1>State</h1><div id="cookie">${escapeHtml(request.headers.cookie ?? "none")}</div><div id="storage"></div><script>document.querySelector('#storage').textContent=localStorage.getItem('theme')||'none'</script>`,
      ),
    ),
);
app.get("/console-error", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "Console",
        `<h1>Console</h1><script>console.error('fixture console error')</script>`,
      ),
    ),
);
app.get("/js-error", async (_request, reply) =>
  reply
    .type("text/html")
    .send(
      page(
        "Error",
        `<h1>Error</h1><script>setTimeout(()=>{throw new Error('fixture page exception')},10)</script>`,
      ),
    ),
);
app.get("/redirect/one", async (_request, reply) =>
  reply.redirect("/redirect/two"),
);
app.get("/redirect/two", async (_request, reply) =>
  reply.redirect("/products"),
);
app.get("/api/success", async () => ({ products: [{ id: 1, name: "One" }] }));
app.get("/api/slow", async () => {
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  return { slow: true };
});
app.get("/api/500", async (_request, reply) =>
  reply.code(500).send({ error: "server_error" }),
);
app.get("/api/401", async (_request, reply) =>
  reply.code(401).send({ error: "unauthorized" }),
);
app.get("/api/429", async (_request, reply) =>
  reply.header("retry-after", "30").code(429).send({ error: "rate_limited" }),
);
app.get("/api/invalid-json", async (_request, reply) =>
  reply.type("application/json").send("{ invalid json"),
);
app.post("/api/payment", async () => ({ ok: true }));
app.get("/success", async (_request, reply) =>
  reply.type("text/html").send(page("Success", "<h1>Paid</h1>")),
);
app.all("/broken", async (_request, reply) =>
  reply.code(404).send({ error: "not_found" }),
);
app.all("/assets/missing.png", async (_request, reply) =>
  reply.code(404).send(),
);
function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="Deterministic WebProbe fixture"><link rel="canonical" href="http://127.0.0.1:3199/"></head><body>${body}</body></html>`;
}
function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ] ?? character,
  );
}
await app.listen({ host: "127.0.0.1", port: 3199 });
