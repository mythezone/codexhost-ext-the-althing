import { useL, useWorkspace } from "./context";
import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CouncilIcon } from "./CouncilIcon";
import { Lru } from "./lru";
import { marked, Renderer } from "marked";
import DOMPurify from "dompurify";
import { Check, ChevronDown, Circle, Package, X } from "lucide-react";
import {
  createSlugger,
  escapeHtml,
  preprocessMarkdown,
  renderMermaidFigure,
  renderSafeInlineHtml,
} from "../shared/markdown";

const markdownHtml = new Lru<string, string>(400, 2 * 1024 * 1024);
function renderMarkdown(text: string, sourceLabel: string) {
  const cacheKey = sourceLabel + "\0" + text;
  const cached = markdownHtml.get(cacheKey);
  if (cached !== undefined) return cached;

  const mermaidSlots: string[] = [];
  const renderer = new Renderer();
  renderer.html = ({ text: raw }) => renderSafeInlineHtml(raw);
  renderer.code = ({ text: code, lang }) => {
    const cleanLang = (lang || "").trim().split(/\s+/)[0].toLowerCase();
    if (cleanLang === "mermaid") {
      const fig = renderMermaidFigure(code, sourceLabel);
      if (fig) {
        const idx = mermaidSlots.length;
        mermaidSlots.push(fig);
        return `<p class="althing-mermaid-slot">${idx}</p>\n`;
      }
    }
    const safeLang = cleanLang.replace(/[^a-z0-9_+#.-]/gi, "");
    const cls = safeLang ? ` class="language-${escapeHtml(safeLang)}"` : "";
    const langAttr = safeLang ? ` data-lang="${escapeHtml(safeLang)}"` : "";
    return `<pre${langAttr}><code${cls}>${escapeHtml(code)}</code></pre>\n`;
  };

  const processed = preprocessMarkdown(text);
  const html = marked.parse(processed, {
    async: false,
    gfm: true,
    renderer,
  }) as string;
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "hr",
      "wbr",
      "b",
      "i",
      "s",
      "u",
      "mark",
      "kbd",
      "strong",
      "em",
      "del",
      "ul",
      "ol",
      "li",
      "blockquote",
      "pre",
      "code",
      "a",
      "table",
      "thead",
      "tbody",
      "tfoot",
      "tr",
      "th",
      "td",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "details",
      "summary",
      "sup",
      "sub",
      "span",
      "div",
    ],
    ALLOWED_ATTR: ["href", "title", "start", "align", "id", "class", "data-lang"],
    ALLOW_DATA_ATTR: false,
    RETURN_DOM: true,
  });

  // Restrict class/id strictly to safe heading anchors, code languages, and trusted Mermaid slots
  const slugger = createSlugger();
  for (const h of clean.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    const slug = slugger(h.textContent || "");
    if (slug && !h.getAttribute("data-slug")) h.setAttribute("data-slug", slug);
  }
  for (const el of clean.querySelectorAll("span")) {
    const idVal = el.getAttribute("id") || "";
    const cls = el.getAttribute("class") || "";
    if (cls === "heading-anchor" && /^[A-Za-z0-9_.:-]+$/.test(idVal)) {
      el.setAttribute("data-slug", idVal);
      el.removeAttribute("id");
      el.setAttribute("aria-hidden", "true");
    } else {
      el.removeAttribute("id");
      el.removeAttribute("class");
    }
  }
  for (const el of clean.querySelectorAll("code")) {
    const cls = el.getAttribute("class") || "";
    if (!/^language-[a-z0-9_+#.-]+$/i.test(cls)) el.removeAttribute("class");
  }
  for (const el of clean.querySelectorAll("pre")) {
    const lang = el.getAttribute("data-lang") || "";
    if (!/^[a-z0-9_+#.-]+$/i.test(lang)) el.removeAttribute("data-lang");
  }
  for (const el of clean.querySelectorAll("[id]")) el.removeAttribute("id");
  for (const el of clean.querySelectorAll("p.althing-mermaid-slot")) {
    const idx = Number((el.textContent || "").trim());
    if (Number.isInteger(idx) && idx >= 0 && idx < mermaidSlots.length) {
      const tpl = clean.ownerDocument.createElement("template");
      tpl.innerHTML = mermaidSlots[idx];
      el.replaceWith(tpl.content);
    } else {
      el.removeAttribute("class");
    }
  }
  for (const el of clean.querySelectorAll("div")) {
    el.removeAttribute("class");
  }
  for (const table of clean.querySelectorAll("table")) {
    const region = clean.ownerDocument.createElement("div");
    region.className = "table-scroll";
    region.setAttribute("role", "region");
    region.tabIndex = 0;
    table.replaceWith(region);
    region.append(table);
  }
  const result = clean.innerHTML;
  if (text.length <= 128 * 1024)
    markdownHtml.set(cacheKey, result, cacheKey.length + result.length);
  return result;
}
export const Markdown = memo(function Markdown({ text }: { text?: string }) {
  const l = useL();
  if (!text) return null;
  const sourceLabel = l("Mermaid source", "Mermaid 源码");
  return (
    <div
      className="prose"
      onClick={(e) => {
        const a = (e.target as Element).closest("a");
        if (!a) return;
        const href = (a.getAttribute("href") || "").trim();
        if (!href) return;
        if (href.startsWith("#")) {
          e.preventDefault();
          const rawTarget = decodeURIComponent(href.slice(1));
          if (!rawTarget) return;
          const prose = e.currentTarget;
          const root = prose.getRootNode() as Document | ShadowRoot;
          const candidates = [
            ...prose.querySelectorAll<HTMLElement>("[data-slug]"),
            ...(root && "querySelectorAll" in root
              ? root.querySelectorAll<HTMLElement>("[data-slug],[id]")
              : []),
          ];
          const lower = rawTarget.toLowerCase();
          const target = candidates.find((el) => {
            const slug = el.getAttribute("data-slug");
            const idVal = el.getAttribute("id");
            return (
              slug === rawTarget ||
              slug?.toLowerCase() === lower ||
              idVal === rawTarget ||
              idVal?.toLowerCase() === lower
            );
          });
          target?.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        e.preventDefault();
        if (/^(?:https?:\/\/|mailto:)/i.test(href))
          window.open(a.href, "_blank", "noopener,noreferrer");
      }}
      dangerouslySetInnerHTML={{
        __html: renderMarkdown(text, sourceLabel),
      }}
    />
  );
});
export function Points({ items }: { items: string[] }) {
  return items.length ? (
    <ul className="points">
      {items.map((x, i) => (
        <li key={i}>
          <Markdown text={x} />
        </li>
      ))}
    </ul>
  ) : null;
}
export const labels: Record<string, string> = {
  draft: "草案",
  pending: "待讨论",
  dispatching: "派发中",
  in_progress: "进行中",
  critiquing: "交叉质询",
  synthesizing: "汇总中",
  completed: "已完成",
  archived: "已归档",
};
export function Status({ value }: { value: string }) {
  const l = useL();
  const Icon =
    value === "archived" ? Package : value === "completed" ? Check : Circle;
  return (
    <span className={"status " + value}>
      <Icon size={12} />
      {l(value.replaceAll("_", " "), labels[value] ?? value)}
    </span>
  );
}
export function Meter({ value }: { value: number }) {
  const l = useL();
  return (
    <div className="meter">
      <progress
        max={100}
        value={value}
        aria-label={l("Progress", "完成进度")}
      />
      <b>{value}%</b>
    </div>
  );
}
export function Live({ on }: { on: boolean }) {
  const l = useL();
  return (
    <span
      className={"live " + (on ? "on" : "")}
      title={
        on ? l("Host connected", "实时连接") : l("Host offline", "正在连接")
      }
    >
      <CouncilIcon name="live" size={25} />
      <span>
        {on ? l("Host connected", "实时连接") : l("Host offline", "正在连接")}
      </span>
    </span>
  );
}
export function Fold({
  print = false,
  summary,
  children,
}: {
  summary: string;
  print?: boolean;
  children: ReactNode;
}) {
  const l = useL();
  const [open, set] = useState(false),
    id = useId();
  return (
    <div className="fold">
      <button
        aria-expanded={open}
        aria-controls={id}
        onClick={() => set(!open)}
      >
        <ChevronDown size={15} className={open ? "turned" : ""} />
        {open ? l("Hide full text", "收起原文") : summary}
      </button>
      <div
        className={"reveal " + (open ? "opened" : "")}
        id={id}
        inert={!open && !print}
      >
        {(open || print) && <div>{children}</div>}
      </div>
    </div>
  );
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  icon,
  actions,
}: {
  title: string;
  icon?: ReactNode;
  actions?: ReactNode;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const l = useL();
  const { error } = useWorkspace();
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      aria-labelledby={id}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h2 id={id}>
            {icon}
            {title}
          </h2>
          {actions}
          <button
            className="icon"
            aria-label={l("Close", "关闭")}
            onClick={close}
          >
            <X />
          </button>
        </div>
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
        {children}
      </div>
    </dialog>
  );
}
export function expertColor(id: string, token = "", index = -1) {
  if (/^#[0-9a-f]{6}$/i.test(token)) return token;
  if (["primary", "live", "done"].includes(token))
    return "var(--" + token + ")";
  const colors = [
    "#3868a4",
    "#ac6734",
    "#457c68",
    "#9b5364",
    "#7362a4",
    "#467c86",
  ];
  if (index >= 0)
    return index < colors.length
      ? colors[index]
      : "hsl(" + (Math.round(index * 137.5) % 360) + " 44% 43%)";
  let h = 0;
  for (const c of id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return colors[h % colors.length];
}
