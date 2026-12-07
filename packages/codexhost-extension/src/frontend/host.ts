import type { Backend } from "./rpc-client";
import type { BrainstormBranchId } from "../shared/brainstorming";
import type { CouncilProtocolId } from "../shared/command";
export function workspaceKey(cwd: string) {
  const path = cwd.trim();
  if (/^(?:[a-z]:[\\/]|\\\\)/i.test(path))
    return path.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
  return path.replace(/\/+$/, "") || path;
}
export function activeCouncil(t: { activeRunCount: number; status: string }) {
  return (
    t.activeRunCount > 0 || ["in_progress", "synthesizing"].includes(t.status)
  );
}
export type Project = { cwd: string; name: string };
export type Destination = {
  topicId?: string;
  projectCwd?: string;
  newCouncil?: boolean;
  althingMode?: boolean;
  commandTopic?: string;
  convenePrompt?: string;
  conveneProtocol?: CouncilProtocolId;
  conveneBrainstormBranches?: BrainstormBranchId[];
  conveneExpertCount?: number;
  customSetup?: boolean;
  tab?: string;
  sub?: string;
  reportId?: string;
};
export type HostApi = {
  signal: AbortSignal;
  backend: Backend;
  storage: {
    get(): Promise<Record<string, unknown>>;
    onChange(fn: (s: Record<string, unknown>) => void): () => void;
  };
  assets: {
    url?: (path: string) => string | Promise<string>;
    readDataUrl?: (
      path: string,
    ) => Promise<{ dataUrl: string; mimeType: string }>;
  };
  locale?: string;
  colorScheme?: string;
  onLocaleChange?: (fn: (s: string) => void) => () => void;
  onColorSchemeChange?: (fn: (s: string) => void) => () => void;
};
export type Surface = {
  initial?: Destination;
  projects?: () => Project[];
  openThread?: (id: string) => Promise<void>;
  close?: () => void;
  scrollContainer?: "self" | "host" | "auto";
};
// Some Host APIs expose the activation-time locale and deliver later choices through events.
const reportedLocale = new WeakMap<HostApi, string>();
export function listenAppearance(
  api: HostApi,
  doc: Document,
  update: (locale: string, scheme: string) => void,
) {
  const html = doc.documentElement,
    media = doc.defaultView?.matchMedia?.("(prefers-color-scheme: dark)");
  let locale = reportedLocale.get(api) ?? api.locale,
    scheme = api.colorScheme,
    lastLocale: string | undefined,
    lastScheme: string | undefined;
  const resolveScheme = () => {
    if (scheme) return scheme;
    if (doc.body?.hasAttribute("data-ds-dark-theme")) return "dark";
    const themeAttr = html.getAttribute("data-theme");
    if (themeAttr === "dark" || themeAttr === "light") return themeAttr;
    if (html.classList.contains("dark")) return "dark";
    if (html.classList.contains("light")) return "light";
    const cssScheme = doc.body
      ? doc.defaultView?.getComputedStyle(doc.body).colorScheme
      : undefined;
    if (cssScheme === "light" || cssScheme === "dark") return cssScheme;
    return media?.matches ? "dark" : "light";
  };
  const apply = () => {
    const nextLocale = locale || html.lang || "en";
    const nextScheme = resolveScheme();
    if (nextLocale === lastLocale && nextScheme === lastScheme) return;
    lastLocale = nextLocale;
    lastScheme = nextScheme;
    update(nextLocale, nextScheme);
  };
  const obs = new MutationObserver(apply);
  obs.observe(html, {
    attributes: true,
    attributeFilter: ["lang", "class", "style", "data-theme"],
  });
  if (doc.body) {
    obs.observe(doc.body, {
      attributes: true,
      attributeFilter: ["data-ds-dark-theme", "class", "style"],
    });
  }
  media?.addEventListener("change", apply);
  const offLocale = api.onLocaleChange?.((s) => {
      reportedLocale.set(api, s);
      locale = s;
      apply();
    }),
    offScheme = api.onColorSchemeChange?.((s) => {
      scheme = s;
      apply();
    });
  apply();
  return () => {
    obs.disconnect();
    offLocale?.();
    offScheme?.();
    media?.removeEventListener("change", apply);
  };
}
