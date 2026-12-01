import { resolveLocale, translate, type Locale } from "../../shared/i18n.ts";
import {
  createSlugger,
  escapeHtml as escape,
  preprocessMarkdown,
  renderMermaidFigure,
  renderSafeInlineHtml,
} from "../../shared/markdown.ts";
import { createHash } from "node:crypto";
import { Marked } from "marked";
import {
  parse,
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes as P,
} from "parse5";
import { reportDocument } from "../../shared/report-document.ts";
import assets from "./publication.json" with { type: "json" };
import type { Report, Topic, SubAgenda } from "./models.ts";

export const REPORT_RENDERER_VERSION = "2";

function createMarkdownParser(
  mermaidSlots: string[],
  sourceLabel: string,
) {
  return new Marked({
    async: false,
    gfm: true,
    renderer: {
      html: ({ text }) => renderSafeInlineHtml(text),
      image: ({ text }) => escape(text),
      code: ({ text, lang }) => {
        const cleanLang = (lang || "").trim().split(/\s+/)[0].toLowerCase();
        if (cleanLang === "mermaid") {
          const fig = renderMermaidFigure(text, sourceLabel);
          if (fig) {
            const idx = mermaidSlots.length;
            mermaidSlots.push(fig);
            return `<div data-mermaid-slot="${idx}"></div>\n`;
          }
        }
        const safeLang = cleanLang.replace(/[^a-z0-9_+#.-]/gi, "");
        const cls = safeLang ? ` class="language-${escape(safeLang)}"` : "";
        const langAttr = safeLang ? ` data-lang="${escape(safeLang)}"` : "";
        return `<pre${langAttr}><code${cls}>${escape(text)}</code></pre>\n`;
      },
    },
  });
}
const allowed = new Set(
  "a p hr br wbr sup sub u mark kbd strong b em i del s blockquote pre code ul ol li h1 h2 h3 h4 h5 h6 table thead tbody tfoot tr th td span".split(
    " ",
  ),
);
const printBridge =
  "window.addEventListener('message',e=>{if(e.source===parent&&e.data==='althing.print')window.print()});";
const controls =
  printBridge +
  "document.querySelector('[data-mode]').onclick=()=>document.documentElement.toggleAttribute('data-dark');document.querySelector('[data-print]').onclick=()=>window.print();" +
  "document.addEventListener('click',e=>{const a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;const h=(a.getAttribute('href')||'').trim();if(h.startsWith('#')){const id=decodeURIComponent(h.slice(1));const t=id&&(document.getElementById(id)||document.getElementById(id.toLowerCase()));if(t){e.preventDefault();(t.closest('h1,h2,h3,h4,h5,h6')||t).scrollIntoView({block:'start'})}}else if(/^(?:https?:\\/\\/|mailto:)/i.test(h)&&parent&&parent!==window){e.preventDefault();parent.postMessage({type:'althing.openLink',href:h},'*')}});";
const tabs =
  "for(const group of document.querySelectorAll('[data-group]')){const buttons=[...group.querySelectorAll('button')];function select(b){for(const item of buttons){const on=b===item;item.setAttribute('aria-pressed',String(on));document.getElementById(item.getAttribute('aria-controls')).hidden=!on}}for(const b of buttons)b.onclick=()=>select(b);if(buttons.length)select(buttons[0])}";
const policy = (script: string) =>
  "default-src 'none'; script-src 'sha256-" +
  createHash("sha256").update(script).digest("base64") +
  "'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; object-src 'none'";
const book = '<img alt="" src="' + assets.book + '">',
  owl = '<img alt="" src="' + assets.owl + '">';
const mast = (label: string, title: string, subtitle: string) =>
  '<div class="mast"><div><div class="label">' +
  escape(label) +
  "</div><h1>" +
  escape(title) +
  "</h1><div>" +
  escape(subtitle) +
  "</div></div>" +
  owl +
  "</div>";
function page(title: string, body: string, locale: Locale, script = controls) {
  return (
    '<!doctype html><html lang="' +
    locale +
    '"><head><meta charset="utf-8"><meta name="althing-renderer" content="' +
    REPORT_RENDERER_VERSION +
    '"><meta http-equiv="Content-Security-Policy" content="' +
    policy(script) +
    '"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escape(title) +
    "</title><style>" +
    assets.css +
    "</style><style data-althing-mobile-tables>" +
    assets.tableCss +
    assets.readerCss +
    "</style></head><body><header><strong>" +
    book +
    translate(locale, "The Althing", "议事厅") +
    "</strong><button data-mode>" +
    translate(locale, "Light / Dark", "明暗模式") +
    "</button><button data-print>" +
    translate(locale, "Print / PDF", "打印 / PDF") +
    "</button></header><main>" +
    body +
    "</main><script>" +
    script +
    "</script></body></html>"
  );
}
function md(source: string, headings?: string[], locale: Locale = "en") {
  const mermaidSlots: string[] = [];
  const sourceLabel = translate(locale, "Mermaid source", "Mermaid 源码");
  const parser = createMarkdownParser(mermaidSlots, sourceLabel);
  const slugger = createSlugger();
  const usedIds = new Set<string>();

  function clean(node: P.ChildNode): string {
    if (node.nodeName === "#text") return escape((node as P.TextNode).value);
    if (!("tagName" in node)) return "";
    const tag = node.tagName;
    if (tag === "div") {
      const slotAttr = node.attrs.find((a) => a.name === "data-mermaid-slot");
      if (slotAttr) {
        const idx = Number(slotAttr.value);
        if (Number.isInteger(idx) && idx >= 0 && idx < mermaidSlots.length) {
          return mermaidSlots[idx];
        }
      }
      return node.childNodes.map(clean).join("");
    }
    const inner = node.childNodes.map(clean).join("");
    if (!allowed.has(tag)) return inner;
    if (tag === "table")
      return (
        '<div class="table-scroll" role="region" tabindex="0"><table>' +
        inner +
        "</table></div>"
      );
    let attrs = "";
    if (tag === "span") {
      const cls = node.attrs.find((a) => a.name === "class")?.value ?? "";
      const idVal = node.attrs.find((a) => a.name === "id")?.value ?? "";
      if (
        cls === "heading-anchor" &&
        /^[A-Za-z0-9_.:-]+$/.test(idVal) &&
        !usedIds.has(idVal)
      ) {
        usedIds.add(idVal);
        return (
          '<span id="' +
          escape(idVal) +
          '" class="heading-anchor" aria-hidden="true"></span>'
        );
      }
      return inner;
    }
    if (tag === "pre") {
      const lang = node.attrs.find((a) => a.name === "data-lang")?.value ?? "";
      if (lang && /^[a-z0-9_+#.-]+$/i.test(lang)) {
        attrs = ' data-lang="' + escape(lang) + '"';
      }
    }
    if (tag === "code") {
      const cls = node.attrs.find((a) => a.name === "class")?.value ?? "";
      if (/^language-[a-z0-9_+#.-]+$/i.test(cls)) {
        attrs = ' class="' + escape(cls) + '"';
      }
    }
    if (tag === "a") {
      const href = (node.attrs.find((a) => a.name === "href")?.value ?? "").trim();
      if (href.startsWith("#")) {
        const target = href.slice(1);
        if (target && !/[\s"'<>]/.test(target)) {
          attrs = ' href="#' + escape(target) + '"';
        }
      } else {
        try {
          if (
            ["https:", "http:", "mailto:"].includes(
              new URL(href, "https://localhost/").protocol,
            )
          )
            attrs =
              ' href="' +
              escape(href) +
              '" target="_blank" rel="noopener noreferrer"';
        } catch {
          /* malformed link */
        }
      }
    }
    if (/^h[1-6]$/.test(tag)) {
      const plain = inner.replace(/<[^>]*>/g, "");
      const slug = slugger(plain);
      if (headings && ["h1", "h2", "h3"].includes(tag)) {
        const anchor = "section-" + (headings.length + 1);
        usedIds.add(anchor);
        headings.push('<a href="#' + anchor + '">' + plain + "</a>");
        attrs = ' id="' + anchor + '"';
        const alias =
          slug && slug !== anchor && !usedIds.has(slug)
            ? (usedIds.add(slug),
              '<span id="' +
                escape(slug) +
                '" class="heading-anchor" aria-hidden="true"></span>')
            : "";
        return "<" + tag + attrs + ">" + alias + inner + "</" + tag + ">";
      }
      if (slug && !usedIds.has(slug)) {
        usedIds.add(slug);
        attrs = ' id="' + escape(slug) + '"';
      }
    }
    return (
      "<" +
      tag +
      attrs +
      ">" +
      (["br", "hr", "wbr"].includes(tag) ? "" : inner + "</" + tag + ">")
    );
  }
  const processed = preprocessMarkdown(source);
  return parseFragment(parser.parse(processed, { async: false }))
    .childNodes.map(clean)
    .join("");
}
export function markdownReport(r: Report, topicTitle: string, language = "en") {
  const locale = resolveLocale(language);
  const links: string[] = [];
  const body = md(r.markdown_content ?? "", links, locale);
  const toc = links.length
    ? '<details class="toc"><summary>' +
      translate(locale, "Contents", "目录") +
      '</summary><nav aria-label="' +
      translate(locale, "Report contents", "报告目录") +
      '">' +
      links.join("") +
      "</nav></details>"
    : "";
  return page(
    r.title,
    mast(topicTitle + "  /  v" + r.version, r.title, r.subtitle) +
      "<div" +
      (toc ? ' class="layout"' : "") +
      ">" +
      toc +
      '<article class="body">' +
      body +
      "</article></div>",
    locale,
  );
}
export function authoredReport(r: Report, language = "en") {
  const locale = resolveLocale(language);
  const restrictions =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
  const doc = parse(r.source_html ?? r.html_content ?? "");
  function prune(parent: P.ParentNode) {
    parent.childNodes = parent.childNodes.filter(
      (n) =>
        !(
          "tagName" in n &&
          (n.tagName === "base" ||
            (n.tagName === "meta" &&
              n.attrs.some((a) => a.name === "http-equiv")))
        ),
    );
    for (const n of parent.childNodes) if ("childNodes" in n) prune(n);
  }
  prune(doc);
  const html = doc.childNodes.find(
    (n) => "tagName" in n && n.tagName === "html",
  ) as P.Element;
  for (const el of html.childNodes)
    if ("tagName" in el) {
      if (el.tagName === "head")
        el.childNodes.unshift(
          ...parseFragment(
            '<meta http-equiv="Content-Security-Policy" content="' +
              restrictions +
              '">',
          ).childNodes,
        );
      if (el.tagName === "body")
        el.childNodes.push(
          ...parseFragment("<script>" + printBridge + "</script>").childNodes,
        );
    }
  const forward =
    "function printArticle(){document.querySelector('iframe').contentWindow.postMessage('althing.print','*')}document.querySelector('button').onclick=printArticle;window.addEventListener('message',e=>{if(e.source===parent&&e.data==='althing.print')printArticle()});";
  return (
    '<!doctype html><html lang="' +
    locale +
    '"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    restrictions.replace("frame-src 'none'", "frame-src about:") +
    '"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escape(r.title) +
    "</title><style>" +
    assets.css +
    "html,body{height:100%}body{display:flex;flex-direction:column}iframe{flex:1;min-height:0;width:100%;border:0}</style></head><body><header><strong>" +
    book +
    translate(locale, "The Althing", "议事厅") +
    "</strong><button>" +
    translate(locale, "Print / PDF", "打印 / PDF") +
    '</button></header><iframe title="' +
    escape(r.title) +
    '" sandbox="allow-scripts allow-modals" srcdoc="' +
    escape(serialize(doc)) +
    '"></iframe><script>' +
    forward +
    "</script></body></html>"
  );
}
export const renderReport = (r: Report, title: string, locale = "en") =>
  r.format === "html"
    ? authoredReport(r, locale)
    : markdownReport(r, title, locale);

const interactiveHtmlTags = new Set(["script", "svg", "canvas", "iframe"]);
const semanticBlockTags = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "ul",
  "ol",
  "li",
  "table",
  "blockquote",
  "pre",
  "article",
  "section",
  "main",
  "div",
  "dl",
  "hr",
]);
const skippedHtmlTags = new Set([
  "head",
  "style",
  "script",
  "noscript",
  "template",
  "title",
]);

/**
 * Derive clean GitHub-Flavored Markdown from semantic HTML reports that do not
 * embed interactive scripts/SVG/canvas widgets, so narrow mobile clients can
 * render them natively while still offering the authored HTML view.
 */
export function htmlToMarkdown(html: string): string | null {
  if (!html || !/<[a-z][^>]*>/i.test(html)) return null;
  const fragment = parseFragment(html);
  let hasInteractive = false;
  let hasSemanticBlock = false;
  function scan(node: P.ParentNode) {
    for (const child of node.childNodes) {
      if (!("tagName" in child)) continue;
      const tag = child.tagName.toLowerCase();
      if (interactiveHtmlTags.has(tag)) {
        hasInteractive = true;
        return;
      }
      if (semanticBlockTags.has(tag)) hasSemanticBlock = true;
      scan(child);
      if (hasInteractive) return;
    }
  }
  scan(fragment);
  if (hasInteractive || !hasSemanticBlock) return null;

  const doc = /<body\b/i.test(html) ? parse(html) : fragment;
  function findTag(node: P.ParentNode, name: string): P.Element | undefined {
    for (const child of node.childNodes) {
      if (!("tagName" in child)) continue;
      if (child.tagName.toLowerCase() === name) return child;
      const nested = findTag(child, name);
      if (nested) return nested;
    }
    return undefined;
  }
  const root: P.ParentNode = findTag(doc, "body") ?? doc;

  function rawText(node: P.ChildNode): string {
    if (node.nodeName === "#text") return (node as P.TextNode).value;
    if (!("childNodes" in node)) return "";
    return node.childNodes.map(rawText).join("");
  }

  function inlineCode(text: string): string {
    const clean = text.replace(/\r?\n/g, " ");
    const ticks = clean.includes("`") ? "``" : "`";
    return clean.startsWith("`") || clean.endsWith("`")
      ? `${ticks} ${clean} ${ticks}`
      : `${ticks}${clean}${ticks}`;
  }

  function renderTable(tableEl: P.Element): string {
    const rows: string[][] = [];
    function collectRows(node: P.ParentNode) {
      for (const child of node.childNodes) {
        if (!("tagName" in child)) continue;
        const tag = child.tagName.toLowerCase();
        if (tag === "tr") {
          const cells: string[] = [];
          for (const cell of child.childNodes) {
            if (!("tagName" in cell)) continue;
            const ctag = cell.tagName.toLowerCase();
            if (ctag === "th" || ctag === "td") {
              const value = renderChildren(cell, 0)
                .replace(/\s*\n+\s*/g, " ")
                .replace(/\|/g, "\\|")
                .trim();
              cells.push(value);
            }
          }
          if (cells.length) rows.push(cells);
        } else if (tag === "thead" || tag === "tbody" || tag === "tfoot") {
          collectRows(child);
        }
      }
    }
    collectRows(tableEl);
    if (!rows.length) return "";
    const cols = Math.max(...rows.map((r) => r.length));
    const pad = (row: string[]) =>
      "| " +
      Array.from({ length: cols }, (_, i) => row[i] ?? "").join(" | ") +
      " |";
    const header = pad(rows[0]);
    const divider = "| " + Array.from({ length: cols }, () => "---").join(" | ") + " |";
    const body = rows.slice(1).map(pad);
    return "\n\n" + [header, divider, ...body].join("\n") + "\n\n";
  }

  function renderList(listEl: P.Element, depth: number): string {
    const ordered = listEl.tagName.toLowerCase() === "ol";
    const lines: string[] = [];
    let idx = 1;
    for (const child of listEl.childNodes) {
      if (!("tagName" in child) || child.tagName.toLowerCase() !== "li") continue;
      const prefix = `${"  ".repeat(depth)}${ordered ? `${idx++}.` : "-"} `;
      const parts: string[] = [];
      const nestedLists: string[] = [];
      for (const itemChild of child.childNodes) {
        if (
          "tagName" in itemChild &&
          (itemChild.tagName.toLowerCase() === "ul" ||
            itemChild.tagName.toLowerCase() === "ol")
        ) {
          nestedLists.push(renderList(itemChild, depth + 1).trimEnd());
        } else {
          parts.push(renderNode(itemChild, depth + 1));
        }
      }
      const lineText = parts
        .join("")
        .replace(/\n+/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (lineText) lines.push(prefix + lineText);
      for (const nested of nestedLists) {
        if (nested.trim()) lines.push(nested);
      }
    }
    if (!lines.length) return "";
    return depth === 0 ? "\n\n" + lines.join("\n") + "\n\n" : "\n" + lines.join("\n");
  }

  function renderChildren(parent: P.ParentNode, depth: number): string {
    return parent.childNodes.map((n) => renderNode(n, depth)).join("");
  }

  function renderNode(node: P.ChildNode, depth: number): string {
    if (node.nodeName === "#text") {
      return (node as P.TextNode).value.replace(/\s+/g, " ");
    }
    if (!("tagName" in node)) return "";
    const tag = node.tagName.toLowerCase();
    if (skippedHtmlTags.has(tag)) return "";
    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const text = renderChildren(node, depth).replace(/\s+/g, " ").trim();
      return text ? `\n\n${"#".repeat(level)} ${text}\n\n` : "";
    }
    if (tag === "p") {
      const text = renderChildren(node, depth).trim();
      return text ? `\n\n${text}\n\n` : "";
    }
    if (tag === "br") return "\n";
    if (tag === "hr") return "\n\n---\n\n";
    if (tag === "strong" || tag === "b") {
      const text = renderChildren(node, depth).trim();
      return text ? `**${text}**` : "";
    }
    if (tag === "em" || tag === "i") {
      const text = renderChildren(node, depth).trim();
      return text ? `*${text}*` : "";
    }
    if (tag === "del" || tag === "s") {
      const text = renderChildren(node, depth).trim();
      return text ? `~~${text}~~` : "";
    }
    if (tag === "code") {
      const text = rawText(node);
      return text ? inlineCode(text) : "";
    }
    if (tag === "pre") {
      const text = rawText(node).replace(/^\r?\n|\r?\n$/g, "");
      if (!text.trim()) return "";
      const fence = text.includes("```") ? "````" : "```";
      return `\n\n${fence}\n${text}\n${fence}\n\n`;
    }
    if (tag === "a") {
      const text = renderChildren(node, depth).trim();
      const href = (node.attrs.find((a) => a.name === "href")?.value ?? "").trim();
      if (!text) return "";
      if (href && /^(?:https?:|mailto:|#)/i.test(href) && href !== text) {
        return `[${text}](${href})`;
      }
      return text;
    }
    if (tag === "blockquote") {
      const inner = renderChildren(node, depth).trim();
      if (!inner) return "";
      const quoted = inner
        .split("\n")
        .map((line) => (line.trim() ? `> ${line.trim()}` : ">"))
        .join("\n");
      return `\n\n${quoted}\n\n`;
    }
    if (tag === "ul" || tag === "ol") return renderList(node, depth);
    if (tag === "table") return renderTable(node);
    if (
      tag === "div" ||
      tag === "section" ||
      tag === "article" ||
      tag === "main" ||
      tag === "header" ||
      tag === "footer"
    ) {
      const inner = renderChildren(node, depth).trim();
      return inner ? `\n\n${inner}\n\n` : "";
    }
    return renderChildren(node, depth);
  }

  const out = renderChildren(root, 0)
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return out || null;
}
// Localize only the publication chrome. Source offsets preserve authored documents and CSP hashes.
export function publicationHtml(report: Report, language: string) {
  const source = report.html_content ?? "";
  const locale = resolveLocale(language);
  if (
    !source ||
    source.startsWith('<!doctype html><html lang="' + locale + '">')
  )
    return source;
  const doc = parse(source, { sourceCodeLocationInfo: true });
  function elements(parent?: P.ParentNode) {
    return (parent?.childNodes ?? []).filter(
      (n): n is P.Element => "tagName" in n,
    );
  }
  const html = elements(doc).find((e) => e.tagName === "html");
  const body = elements(html).find((e) => e.tagName === "body");
  const header = elements(body).find((e) => e.tagName === "header");
  const controls = elements(header);
  const brand = controls.find((e) => e.tagName === "strong");
  const buttons = controls.filter((e) => e.tagName === "button");
  const has = (el: P.Element, name: string) =>
    el.attrs.some((a) => a.name === name);
  const mode = buttons.find((e) => has(e, "data-mode"));
  const print =
    buttons.find((e) => has(e, "data-print")) ??
    (elements(body).some((e) => e.tagName === "iframe") && buttons.length === 1
      ? buttons[0]
      : undefined);
  if (
    !html?.sourceCodeLocation?.startTag ||
    !brand ||
    !print ||
    !elements(brand).some((e) => e.tagName === "img")
  )
    return source;
  const edits: { start: number; end: number; text: string }[] = [];
  function edit(
    loc: { startOffset: number; endOffset: number } | null | undefined,
    text: string,
  ) {
    if (loc) edits.push({ start: loc.startOffset, end: loc.endOffset, text });
  }
  function label(el: P.Element | undefined, en: string, zh: string) {
    const text = el?.childNodes.find(
      (n) => n.nodeName === "#text" && (n as P.TextNode).value.trim(),
    );
    edit(text?.sourceCodeLocation, escape(translate(locale, en, zh)));
  }
  const lang = html.sourceCodeLocation.attrs?.lang;
  if (lang) edit(lang, 'lang="' + locale + '"');
  else {
    const end = html.sourceCodeLocation.startTag.endOffset - 1;
    edits.push({ start: end, end, text: ' lang="' + locale + '"' });
  }
  label(brand, "The Althing", "议事厅");
  label(mode, "Light / Dark", "明暗模式");
  label(print, "Print / PDF", "打印 / PDF");
  const main = elements(body).find((e) => e.tagName === "main");
  const layout = elements(main).find((e) =>
    e.attrs.some(
      (a) => a.name === "class" && a.value.split(/\s+/).includes("layout"),
    ),
  );
  const toc = elements(layout).find(
    (e) =>
      e.tagName === "details" &&
      e.attrs.some((a) => a.name === "class" && a.value === "toc"),
  );
  label(
    elements(toc).find((e) => e.tagName === "summary"),
    "Contents",
    "目录",
  );
  const nav = elements(toc).find((e) => e.tagName === "nav");
  edit(
    nav?.sourceCodeLocation?.attrs?.["aria-label"],
    'aria-label="' +
      escape(translate(locale, "Report contents", "报告目录")) +
      '"',
  );
  let result = source;
  for (const e of edits.sort((a, b) => b.start - a.start))
    result = result.slice(0, e.start) + e.text + result.slice(e.end);
  return result;
}
const bullets = (items: string[], locale: Locale = "en") =>
  items.length
    ? "<ul>" +
      items.map((s) => "<li>" + md(s, undefined, locale) + "</li>").join("") +
      "</ul>"
    : "";
const tabbar = (items: string[], prefix: string) =>
  '<nav class="tabs" data-group>' +
  items
    .map(
      (s, i) =>
        '<button aria-controls="' + prefix + i + '">' + escape(s) + "</button>",
    )
    .join("") +
  "</nav>";
function subView(s: SubAgenda, locale: Locale) {
  let body = md(s.prompt_framing, undefined, locale);
  for (const n of [
    ...new Set(
      [...s.dispatches, ...s.contributions].map((x) => x.round_number),
    ),
  ].sort((a, b) => a - b)) {
    body += "<h3>" + translate(locale, "Round", "轮次") + " " + n + "</h3>";
    for (const d of s.dispatches.filter((d) => d.round_number === n))
      body +=
        "<article><b>" +
        escape(d.moderator_name + " · " + d.title) +
        "</b>" +
        md(d.prompt_summary, undefined, locale) +
        "<details><summary>" +
        translate(locale, "Show moderator prompt", "展开主持人任务") +
        "</summary>" +
        md(d.prompt_full, undefined, locale) +
        "</details></article>";
    for (const c of s.contributions.filter((c) => c.round_number === n))
      body +=
        '<article class="expert"><b>' +
        escape(c.panelist_name || c.panelist_id) +
        "</b> · " +
        escape(c.model) +
        md(c.summary, undefined, locale) +
        bullets(c.key_points, locale) +
        "<details><summary>" +
        translate(locale, "Show full response", "展开完整原文") +
        "</summary>" +
        md(c.full_content, undefined, locale) +
        "</details></article>";
  }
  return (
    body +
    (s.synthesis_summary
      ? "<h3>" +
        translate(locale, "Sub-agenda synthesis", "子议程综述") +
        "</h3>" +
        md(s.synthesis_summary, undefined, locale)
      : "")
  );
}
export function offlineView(
  t: Topic,
  {
    embedReports = false,
    locale: language,
  }: { embedReports?: boolean; locale?: string } = {},
) {
  const locale = resolveLocale(language);
  const link = (r: Report) =>
    '<p><a href="' +
    (embedReports
      ? "data:text/html;base64," +
        Buffer.from(reportDocument(publicationHtml(r, locale), false)).toString(
          "base64",
        ) +
        '" download="' +
        escape(r.id) +
        ".html"
      : "reports/" + escape(r.id) + ".html") +
    '">' +
    escape(r.title) +
    "</a></p>";
  let body =
    mast(t.protocol_id, t.title, t.subtitle) +
    tabbar(
      [
        translate(locale, "Overview", "总览"),
        ...t.agendas.map((a) => a.code + " · " + a.title),
      ],
      "agenda-",
    );
  body +=
    '<section id="agenda-0" class="body">' +
    md(t.description, undefined, locale) +
    md(t.executive_summary, undefined, locale) +
    bullets(t.key_takeaways, locale) +
    t.reports.map(link).join("") +
    "</section>";
  t.agendas.forEach((a, i) => {
    const prefix = "sub-" + (i + 1) + "-";
    body +=
      '<section id="agenda-' +
      (i + 1) +
      '" class="body"><h2>' +
      escape(a.title) +
      "</h2>" +
      md(a.objective, undefined, locale) +
      md(a.conclusion_summary, undefined, locale) +
      bullets(a.conclusion_key_points, locale) +
      bullets(a.open_disagreements, locale) +
      t.reports
        .filter((r) => r.agenda_id === a.id)
        .map(link)
        .join("") +
      tabbar(
        a.sub_agendas.map((s) => s.code + " · " + s.title),
        prefix,
      );
    a.sub_agendas.forEach((s, j) => {
      body +=
        '<section id="' +
        prefix +
        j +
        '"><h3>' +
        escape(s.title) +
        "</h3>" +
        subView(s, locale) +
        "</section>";
    });
    body += "</section>";
  });
  return page(t.title, body, locale, controls + tabs);
}
