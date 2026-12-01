/**
 * Shared Markdown utilities used by BOTH frontend workspace rendering (`ui.tsx`)
 * and backend report/offline HTML rendering (`rendering.ts`).
 *
 * Addresses real-world council output patterns:
 * - CJK CommonMark bold/strikethrough flanking failures (**“...”**, **「...」**, **...（UID）**)
 * - Safe inline HTML handling (preserve <br>, <sub>, <sup>, <mark>, <a id="...">, escape unknown tags like <name>)
 * - GitHub-compatible heading slugs for internal #anchor links
 * - Trusted Mermaid-to-SVG rendering with collapsible source fallback
 */

import { renderMermaidSvg } from "./mermaid-svg.ts";

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}

const CJK_OR_WORD = /[\p{L}\p{N}]/u;
const PUNCT_OR_SYMBOL = /[\p{P}\p{S}]/u;
const WHITESPACE = /\s/;

function isCjkFlankingBreak(
  text: string,
  openIdx: number,
  closeIdx: number,
  markerLen: number,
): boolean {
  const beforeOpen = openIdx > 0 ? text[openIdx - 1] : "";
  const afterOpen = text[openIdx + markerLen] ?? "";
  const beforeClose = closeIdx > 0 ? text[closeIdx - 1] : "";
  const afterClose = text[closeIdx + markerLen] ?? "";

  // Opening fails CommonMark left-flanking when preceded by non-ws non-punct (e.g. CJK) and followed by punct (e.g. “ 「 （ 【)
  const openBroken =
    beforeOpen !== "" &&
    !WHITESPACE.test(beforeOpen) &&
    !PUNCT_OR_SYMBOL.test(beforeOpen) &&
    afterOpen !== "" &&
    PUNCT_OR_SYMBOL.test(afterOpen);

  // Closing fails CommonMark right-flanking when preceded by punct (e.g. ” 」 ） 】) and followed by non-ws non-punct (e.g. CJK)
  const closeBroken =
    beforeClose !== "" &&
    PUNCT_OR_SYMBOL.test(beforeClose) &&
    afterClose !== "" &&
    !WHITESPACE.test(afterClose) &&
    !PUNCT_OR_SYMBOL.test(afterClose);

  // Also handle closing preceded by CJK punctuation at end-of-line/before word where opening was fine or vice versa
  const cjkAdjacent =
    (beforeOpen !== "" && CJK_OR_WORD.test(beforeOpen)) ||
    (afterClose !== "" && CJK_OR_WORD.test(afterClose));

  return cjkAdjacent && (openBroken || closeBroken);
}

/**
 * Fix CJK bold (`**...**`) delimiters on a single line (outside fenced code blocks)
 * without mutating inline code spans (`...`).
 */
function fixCjkEmphasisInLine(line: string): string {
  // First tokenize inline code spans so we never touch `**` inside backticks,
  // while still matching `**...**` spans that CONTAIN inline code (e.g. **含 `.env*` 路径**).
  type Span = { start: number; end: number };
  const codeSpans: Span[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === "`") {
      let ticks = 0;
      while (i + ticks < line.length && line[i + ticks] === "`") ticks++;
      const needle = "`".repeat(ticks);
      let close = line.indexOf(needle, i + ticks);
      while (
        close !== -1 &&
        (line[close - 1] === "`" || line[close + ticks] === "`")
      ) {
        close = line.indexOf(needle, close + 1);
      }
      if (close !== -1) {
        codeSpans.push({ start: i, end: close + ticks });
        i = close + ticks;
        continue;
      }
      i += ticks;
    } else {
      i++;
    }
  }

  const inCode = (pos: number) =>
    codeSpans.some((s) => pos >= s.start && pos < s.end);

  // Collect all `**` delimiter positions (ignoring `***` or escaped `\**`)
  const positions: number[] = [];
  for (let p = 0; p < line.length - 1; p++) {
    if (inCode(p)) continue;
    if (line[p] === "\\" && line[p + 1] === "*") {
      p++;
      continue;
    }
    if (line[p] === "*" && line[p + 1] === "*") {
      // Count run length
      let run = 2;
      while (p + run < line.length && line[p + run] === "*") run++;
      if (run === 2) positions.push(p);
      p += run - 1;
    }
  }
  if (positions.length < 2) return line;

  const replacements: { open: number; close: number }[] = [];
  let idx = 0;
  while (idx < positions.length - 1) {
    const open = positions[idx];
    const afterOpen = line[open + 2] ?? "";
    if (!afterOpen || WHITESPACE.test(afterOpen)) {
      idx++;
      continue;
    }
    // Find nearest valid closing `**`
    let matched = -1;
    for (let j = idx + 1; j < positions.length; j++) {
      const close = positions[j];
      const beforeClose = line[close - 1] ?? "";
      if (close <= open + 2 || !beforeClose || WHITESPACE.test(beforeClose))
        continue;
      // Do not pair across unescaped table cell boundary `|`
      let crossesPipe = false;
      for (let k = open + 2; k < close; k++) {
        if (line[k] === "|" && !inCode(k) && line[k - 1] !== "\\") {
          crossesPipe = true;
          break;
        }
      }
      if (crossesPipe) break;
      matched = j;
      break;
    }
    if (matched !== -1) {
      const close = positions[matched];
      if (isCjkFlankingBreak(line, open, close, 2)) {
        replacements.push({ open, close });
      }
      idx = matched + 1;
    } else {
      idx++;
    }
  }

  if (replacements.length === 0) return line;

  let out = "";
  let cursor = 0;
  for (const { open, close } of replacements) {
    out += line.slice(cursor, open);
    out += "<strong>" + line.slice(open + 2, close) + "</strong>";
    cursor = close + 2;
  }
  out += line.slice(cursor);
  return out;
}

/**
 * Preprocess Markdown source to fix CJK CommonMark emphasis edge cases
 * while leaving fenced code blocks and inline code spans untouched.
 */
export function preprocessMarkdown(source: string): string {
  if (!source || !source.includes("**")) return source;
  const lines = source.split("\n");
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      const len = fenceMatch[1].length;
      if (!fenceChar) {
        if (!(ch === "`" && fenceMatch[2].includes("`"))) {
          fenceChar = ch;
          fenceLen = len;
        }
        continue;
      } else if (
        ch === fenceChar &&
        len >= fenceLen &&
        fenceMatch[2].trim() === ""
      ) {
        fenceChar = "";
        fenceLen = 0;
        continue;
      }
    }
    if (fenceChar) continue;
    if (line.includes("**")) {
      lines[i] = fixCjkEmphasisInLine(line);
    }
  }
  return lines.join("\n");
}

/**
 * Shared safe inline HTML renderer for `marked`.
 * Permits attribute-free layout/formatting tags and safe anchor markers `<a id="..."></a>`,
 * while escaping all other raw HTML/XML tags so scripts are neutralized and technical
 * placeholders like `<name>` or `<tool_call>` stay visible as text.
 */
export function renderSafeInlineHtml(text: string): string {
  const tag = text.trim();
  const empty = /^<(br|hr|wbr)\s*\/?>$/i.exec(tag);
  if (empty) return text.replace(tag, "<" + empty[1].toLowerCase() + ">");

  const inline =
    /^<(\/?)(sub|sup|b|i|strong|em|del|s|u|mark|kbd)\s*>$/i.exec(tag);
  if (inline)
    return text.replace(
      tag,
      "<" + inline[1] + inline[2].toLowerCase() + ">",
    );

  // Safe explicit anchor tags: <a id="foo"></a> or <a name="foo"></a>
  const anchor =
    /^<a\s+(?:id|name)=["']([A-Za-z0-9_.:-]+)["']\s*>(?:\s*<\/a>)?$/i.exec(tag);
  if (anchor) {
    return text.replace(
      tag,
      '<span id="' + escapeHtml(anchor[1]) + '" class="heading-anchor" aria-hidden="true"></span>',
    );
  }
  if (/^<\/a\s*>$/i.test(tag)) return "";

  return escapeHtml(text);
}

/**
 * Generate a GitHub-compatible heading slug (preserving CJK characters, lowercasing ASCII).
 */
export function slugifyHeading(plainText: string): string {
  return plainText
    .trim()
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[^\p{L}\p{N}\s_-]+/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function createSlugger() {
  const counts = new Map<string, number>();
  return (plainText: string): string => {
    const base = slugifyHeading(plainText);
    if (!base) return "";
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };
}

/**
 * Build a trusted HTML figure for a rendered Mermaid block, with a collapsible source drawer.
 */
export function renderMermaidFigure(
  code: string,
  sourceLabel = "Mermaid",
): string | null {
  const rendered = renderMermaidSvg(code);
  if (!rendered) return null;
  return (
    `<figure class="mermaid-diagram" data-mermaid-kind="${rendered.kind}">` +
    `<div class="mermaid-scroll" role="region" tabindex="0">${rendered.svg}</div>` +
    `<details class="mermaid-source"><summary>${escapeHtml(sourceLabel)}</summary>` +
    `<pre><code>${escapeHtml(code)}</code></pre>` +
    `</details>` +
    `</figure>`
  );
}
