import { invoke } from "./api.js";
import { icon } from "./icons.js";
import { toast } from "./ui.js";

export const DOCS_URL = "https://github.com/zherunh/MoRead/tree/main/docs";
export const DOCS_CSS_URL = `${DOCS_URL}/guide/custom-css.md`;

export function openDocs(url = DOCS_URL) {
  invoke("open_external", { url }).catch((e) => toast(`打不开浏览器：${String(e)}`, "err", 3600));
}

export function docsButton(label = "文档", cls = "btn ghost") {
  return `<button class="${cls}" data-docs="1" title="在浏览器中打开文档库">${icon("doc")}<span class="btn-label">${label}</span></button>`;
}

export function bindDocs(root = document) {
  root.querySelectorAll?.("[data-docs]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      openDocs(btn.dataset.docs || DOCS_URL);
    })
  );
}
