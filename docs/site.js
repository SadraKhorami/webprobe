const root = document.documentElement;
const saved = localStorage.getItem("webprobe-theme");
if (
  saved === "dark" ||
  (!saved && matchMedia("(prefers-color-scheme: dark)").matches)
)
  root.classList.add("dark");
document.querySelector(".theme").onclick = () => {
  root.classList.toggle("dark");
  localStorage.setItem(
    "webprobe-theme",
    root.classList.contains("dark") ? "dark" : "light",
  );
  location.reload();
};
window.mermaid?.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  theme: root.classList.contains("dark") ? "dark" : "default",
});
void window.mermaid?.run({ querySelector: ".mermaid" });
document.querySelectorAll("pre:not(.mermaid)").forEach((pre) => {
  const button = document.createElement("button");
  button.className = "copy";
  button.textContent = "Copy";
  button.onclick = async () => {
    await navigator.clipboard.writeText(
      pre.querySelector("code")?.textContent || "",
    );
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = "Copy"), 1200);
  };
  pre.append(button);
});
const search = document.querySelector("#search");
search.addEventListener("input", () => {
  const query = search.value.trim().toLowerCase();
  document
    .querySelectorAll(".side a")
    .forEach((link) =>
      link.classList.toggle(
        "empty",
        Boolean(query) && !link.textContent.toLowerCase().includes(query),
      ),
    );
});
const version = document.querySelector(".version");
version?.addEventListener("change", () => {
  const page = document.documentElement.dataset.docsPage;
  const base = document.documentElement.dataset.docsBase || "";
  location.href = `${base}/${version.value}/${page === "index" ? "" : `${page}.html`}`;
});
