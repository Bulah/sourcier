import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

export interface Extracted {
  title: string;
  text: string;
}

const SKIPPED = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "SVG",
  "IFRAME",
  "NAV",
  "FORM",
  "BUTTON",
  "FIGURE",
]);
const BLOCKS = new Set([
  "P",
  "DIV",
  "SECTION",
  "ARTICLE",
  "MAIN",
  "HEADER",
  "FOOTER",
  "ASIDE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "UL",
  "OL",
  "LI",
  "TABLE",
  "TR",
  "BLOCKQUOTE",
  "PRE",
  "DL",
  "DT",
  "DD",
  "HR",
]);

interface DomNode {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: Iterable<DomNode>;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/** Flattens a DOM subtree to text, with a blank line between blocks. */
function flatten(node: DomNode, out: string[]): void {
  if (node.nodeType === TEXT_NODE) {
    out.push(node.textContent ?? "");
    return;
  }
  if (node.nodeType !== ELEMENT_NODE) return;
  const name = node.nodeName.toUpperCase();
  if (SKIPPED.has(name)) return;
  if (name === "BR") {
    out.push("\n");
    return;
  }
  const block = BLOCKS.has(name);
  if (block) out.push("\n\n");
  for (const child of node.childNodes) flatten(child, out);
  if (block) out.push("\n\n");
  else if (name === "TD" || name === "TH") out.push(" ");
}

function tidy(raw: string): string {
  return raw
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function textOf(html: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const out: string[] = [];
  flatten(document.body as unknown as DomNode, out);
  return tidy(out.join(""));
}

/**
 * Reduces an HTML page to the text a reader would read: the main content when
 * it can be identified, the whole body otherwise. The result is what gets
 * stored as the snapshot, so it must be deterministic for a given input.
 */
export function extractHtml(html: string): Extracted {
  const { document } = parseHTML(html);
  const pageTitle = (document.title ?? "").trim();

  const article = (() => {
    try {
      // Readability mutates the document it is given, hence the separate parse.
      return new Readability(
        parseHTML(html).document as unknown as ConstructorParameters<typeof Readability>[0],
      ).parse();
    } catch {
      return null;
    }
  })();
  const main = article?.content ? textOf(article.content) : "";
  if (main.length >= 200) {
    return { title: (article?.title ?? "").trim() || pageTitle, text: main };
  }

  const out: string[] = [];
  if (document.body) flatten(document.body as unknown as DomNode, out);
  const whole = tidy(out.join(""));
  return { title: pageTitle, text: whole.length > main.length ? whole : main };
}

/** Plain text is kept as it is, apart from line endings. */
export function extractPlainText(text: string): Extracted {
  return { title: "", text: text.replace(/\r\n?/g, "\n").trim() };
}
