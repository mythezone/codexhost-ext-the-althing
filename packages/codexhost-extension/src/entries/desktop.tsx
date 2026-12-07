import { resolveLocale, translate as localize } from "../shared/i18n";
import { installCouncilCommand } from "./composer-command";
import {
  assignTopicsToProjects,
  findProjectAnchors,
  findTopPlacement,
  isNativeSidebarNavigationClick,
  mountTargetForProjectAnchor,
  NAV_RAIL_SELECTOR,
  normalizeThreadId,
  ROW_SELECTOR,
  SIDEBAR_SCROLL_SELECTOR,
  type SidebarRowLike,
} from "./sidebar-placement";
import { mountWorkspace } from "../frontend/App";
import {
  listenAppearance,
  activeCouncil,
  workspaceKey,
  type Destination,
  type HostApi,
  type Project,
} from "../frontend/host";
import { RpcClient, watchEvents } from "../frontend/rpc-client";
import type { Card } from "../frontend/types";

type Desktop = HostApi & {
  dom: {
    mount: (
      el: Element,
      parent: Element,
      position?: "prepend" | "append" | "before" | "after",
    ) => void;
    mark?: (target: Element, name: string) => void;
    unmark?: (target: Element, name: string) => void;
  };
  sidebar: {
    observeRows: (cb: (rows: readonly SidebarRowLike[]) => void) => () => void;
    markThreadRead?: (id: string) => Promise<void> | void;
  };
  threads?: {
    markRead?: (id: string) => Promise<void> | void;
  };
  navigate: { openThread: (id: string) => Promise<void> };
  track: (fn: () => void) => void;
};

const EMPTY_TITLE_PLACEHOLDER =
  /^(?:untitled|new\s+(?:thread|chat)|未命名|新对话|新聊天|新会话|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function isTreeChildrenForMain(
  treeChildren: Element,
  mainRows: ReadonlySet<HTMLElement>,
): HTMLElement | null {
  let prev = treeChildren.previousElementSibling;
  for (let steps = 0; prev && steps < 3; steps++) {
    for (const main of mainRows) {
      if (prev === main || prev.contains(main)) return main;
    }
    prev = prev.previousElementSibling;
  }
  const parentNode = treeChildren.closest(
    '[data-codexhost-sidebar-tree-node],[role="listitem"],li',
  );
  if (parentNode) {
    for (const main of mainRows) {
      if (parentNode.contains(main) && !treeChildren.contains(main))
        return main;
    }
  }
  return null;
}
declare const define: (extension: {
  activate: (api: Desktop) => () => void;
}) => void;

const sidebar = SIDEBAR_SCROLL_SELECTOR,
  rail = NAV_RAIL_SELECTOR,
  owned = "[data-althing-owned]",
  agentIconSelector = "[data-codexhost-sidebar-agent-icon]",
  markerPrefix = "data-cx-the-althing-";
const foreign = [
  "children",
  "toggle",
  "expand",
  "summary",
  "virtual",
  "motion",
  "node",
  "action",
]
  .map((k) => "[data-codexhost-sidebar-tree-" + k + "]")
  .join(",");

function element<K extends keyof HTMLElementTagNameMap>(tag: K, kind: string) {
  const el = document.createElement(tag);
  el.dataset.althingOwned = kind;
  return el;
}

function icon(size = 16) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute(
    "d",
    "M2 8 12 3l10 5v2H2zm3 4h3v7H5zm6 0h2v7h-2zm5 0h3v7h-3zM2 21h20v2H2z",
  );
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
}

function threadRowAnchor(
  row: HTMLElement,
  isHorizontalFlex: (el: Element) => boolean,
): {
  target: Element;
  position: "before";
} | null {
  const titleTrigger = row.querySelector<HTMLElement>(
    "[data-thread-title-trigger]",
  );
  if (titleTrigger) {
    if (
      titleTrigger.parentElement &&
      isHorizontalFlex(titleTrigger.parentElement)
    ) {
      return { target: titleTrigger, position: "before" };
    }
    const innerTitle = titleTrigger.querySelector("[data-thread-title]");
    if (innerTitle) return { target: innerTitle, position: "before" };
    return { target: titleTrigger, position: "before" };
  }
  const title = row.querySelector("[data-thread-title]");
  if (title) return { target: title, position: "before" };
  return null;
}

const ACTIVE_THREAD_SELECTOR =
  '[data-app-action-sidebar-thread-active],[data-app-action-sidebar-thread-selected],[aria-current],[aria-selected="true"],[data-active="true"],[data-selected="true"]';

function isAlreadyMounted(
  node: Element,
  anchor: Element,
  position: "prepend" | "append" | "before" | "after",
): boolean {
  if (position === "after") return anchor.nextElementSibling === node;
  if (position === "before") return anchor.previousElementSibling === node;
  if (position === "prepend")
    return node.parentElement === anchor && anchor.firstElementChild === node;
  return node.parentElement === anchor;
}

function resolveTopVisibility(
  s: Record<string, unknown>,
): "always" | "active" | "hidden" {
  if (
    s.sidebarEntryVisibility === "always" ||
    s.sidebarEntryVisibility === "active" ||
    s.sidebarEntryVisibility === "hidden"
  ) {
    return s.sidebarEntryVisibility;
  }
  // Preserve explicit opt-out from earlier versions while adopting "always" as the new default.
  if (s.sidebarAlthingVisibility === "hidden") return "hidden";
  return "always";
}

function activate(api: Desktop) {
  const ctrl = new AbortController(),
    rpc = new RpcClient(api.backend, ctrl.signal);
  let topVisibility: "active" | "always" | "hidden" = "always",
    groupsEnabled = true,
    hostLocale = "en",
    preference: unknown = "auto",
    rows: readonly SidebarRowLike[] = [],
    cards: Card[] = [],
    projects: Project[] = [],
    threads = new Map<string, string>();
  const groups = new Map<
      Element,
      { box: HTMLElement; target: Element; position: "after" | "append"; signature: string }
    >(),
    expanded = new Map<string, boolean>(),
    expandedTopics = new Map<string, boolean>(),
    decoratedMainRows = new Set<HTMLElement>(),
    fallbackThreadIconRows = new Set<HTMLElement>(),
    foldedRows = new Set<HTMLElement>(),
    councilSubRows = new Set<HTMLElement>(),
    fallbackTitleEls = new Set<HTMLElement>(),
    resolvedThreadTitles = new Map<string, string>(),
    requestedThreadTitles = new Set<string>(),
    markedReadThreads = new Set<string>();
  let styleMetricsCache = new WeakMap<
      Element,
      { fontSize: string; minHeight: string; borderRadius: string }
    >(),
    horizontalFlexCache = new WeakMap<Element, boolean>();
  let overlay: HTMLElement | undefined,
    unmount: (() => void) | undefined,
    resize: ResizeObserver | undefined,
    frame = 0,
    measured: Element[] = [],
    known: Project[] = [],
    lastCatalogRefresh = 0,
    titleBatchTimer: ReturnType<typeof setTimeout> | undefined;
  const queuedTitleIds = new Set<string>();

  function clearLayoutCaches() {
    styleMetricsCache = new WeakMap();
    horizontalFlexCache = new WeakMap();
  }

  function isHorizontalFlexCached(el: Element): boolean {
    const cached = horizontalFlexCache.get(el);
    if (cached !== undefined) return cached;
    const view = el.ownerDocument?.defaultView;
    const style = view?.getComputedStyle?.(el);
    const result = Boolean(
      style?.display?.includes("flex") &&
        !style.flexDirection.startsWith("column"),
    );
    horizontalFlexCache.set(el, result);
    return result;
  }

  function readStyleMetrics(el: Element): {
    fontSize: string;
    minHeight: string;
    borderRadius: string;
  } {
    const cached = styleMetricsCache.get(el);
    if (cached) return cached;
    const style = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
    const metrics = {
      fontSize: style?.fontSize || "",
      minHeight: style?.minHeight || "",
      borderRadius: style?.borderRadius || "",
    };
    styleMetricsCache.set(el, metrics);
    return metrics;
  }

  function markNative(el: Element, name: string) {
    const attr = markerPrefix + name;
    if (el.hasAttribute(attr)) return;
    if (
      typeof api.dom.mark === "function" &&
      !api.signal.aborted &&
      !ctrl.signal.aborted
    ) {
      api.dom.mark(el, name);
    } else {
      el.setAttribute(attr, "");
    }
  }

  function unmarkNative(el: Element, name: string) {
    const attr = markerPrefix + name;
    if (!el.hasAttribute(attr)) return;
    if (typeof api.dom.unmark === "function") {
      // desktop-extension-api.ts throws AbortError once api.signal is aborted and reclaim() removes all marks.
      if (!api.signal.aborted) api.dom.unmark(el, name);
    } else {
      el.removeAttribute(attr);
    }
  }

  function queueThreadTitleFetch(threadId: string) {
    if (
      !threadId ||
      resolvedThreadTitles.has(threadId) ||
      requestedThreadTitles.has(threadId) ||
      requestedThreadTitles.size >= 200
    )
      return;
    requestedThreadTitles.add(threadId);
    queuedTitleIds.add(threadId);
    if (titleBatchTimer) return;
    titleBatchTimer = setTimeout(() => {
      titleBatchTimer = undefined;
      if (ctrl.signal.aborted || !queuedTitleIds.size) return;
      const batch = [...queuedTitleIds].slice(0, 30);
      for (const id of batch) queuedTitleIds.delete(id);
      void rpc
        .call<{ titles?: Record<string, string> }>("codexhost/thread-titles", {
          threadIds: batch,
        })
        .then((res) => {
          if (ctrl.signal.aborted || !res?.titles) return;
          let changed = false;
          for (const [id, title] of Object.entries(res.titles)) {
            const norm = normalizeThreadId(id);
            if (norm && typeof title === "string" && title.trim()) {
              resolvedThreadTitles.set(norm, title.trim());
              changed = true;
            }
          }
          if (changed) schedule();
        })
        .catch(() => {});
      if (queuedTitleIds.size) {
        const nextId = [...queuedTitleIds][0];
        queuedTitleIds.delete(nextId);
        requestedThreadTitles.delete(nextId);
        queueThreadTitleFetch(nextId);
      }
    }, 60);
  }

  function markSubthreadRead(threadId: string) {
    if (!threadId || markedReadThreads.has(threadId)) return;
    markedReadThreads.add(threadId);
    const fn = api.threads?.markRead || api.sidebar?.markThreadRead;
    if (typeof fn === "function") {
      try {
        void Promise.resolve(fn(threadId)).catch(() => {});
      } catch {
        // Ignore optional host markRead failures.
      }
    }
  }

  const top = element("button", "top");
  top.type = "button";
  const topText = document.createElement("span"),
    pill = document.createElement("small");
  top.append(icon(), topText, pill);

  const translate = (en: string, zh: string) =>
    localize(resolveLocale(hostLocale, preference), en, zh);

  function syncTopSelected() {
    const current = top.getAttribute("aria-current");
    if (overlay) {
      if (current !== "page") top.setAttribute("aria-current", "page");
    } else if (current !== null) {
      top.removeAttribute("aria-current");
    }
  }

  function close() {
    resize?.disconnect();
    measured = [];
    resize = undefined;
    unmount?.();
    unmount = undefined;
    overlay?.remove();
    overlay = undefined;
    syncTopSelected();
  }

  function measureOverlayPlacement(): {
    nodes: Element[];
    left: string;
    top: string;
  } | null {
    if (!overlay) return null;
    const scroll = document.querySelector(sidebar),
      nodes = [
        scroll?.closest("aside") || scroll,
        document.querySelector(rail),
      ].filter((n): n is Element => !!n);
    const bounds = nodes
      .map((n) => n.getBoundingClientRect())
      .filter((b) => b.width > 0 && b.height > 0);
    return {
      nodes,
      left: Math.max(0, ...bounds.map((b) => b.right)) + "px",
      top:
        Math.max(
          0,
          Math.min(...(bounds.length ? bounds.map((b) => b.top) : [0])),
        ) + "px",
    };
  }

  function applyOverlayPlacement(
    metrics: { nodes: Element[]; left: string; top: string } | null,
  ) {
    if (!overlay || !metrics) return;
    const { nodes, left, top: topPos } = metrics;
    if (
      nodes.length !== measured.length ||
      nodes.some((n, i) => n !== measured[i])
    ) {
      resize?.disconnect();
      for (const n of nodes) resize?.observe(n);
      measured = nodes;
    }
    if (overlay.style.left !== left) overlay.style.left = left;
    if (overlay.style.top !== topPos) overlay.style.top = topPos;
  }

  function place() {
    applyOverlayPlacement(measureOverlayPlacement());
  }

  function open(destination: Destination) {
    if (overlay) {
      overlay.dispatchEvent(
        new CustomEvent("althing:navigate", { detail: destination }),
      );
      return;
    }
    overlay = element("section", "overlay");
    api.dom.mount(overlay, document.body);
    if (typeof ResizeObserver !== "undefined")
      resize = new ResizeObserver(place);
    place();
    syncTopSelected();
    unmount = mountWorkspace(overlay, api, {
      initial: destination,
      projects: () => known,
      close,
      scrollContainer: "self",
      openThread: async (id) => {
        close();
        await api.navigate.openThread(id);
      },
    });
  }

  top.onclick = () => open({});

  function saved(cwd: string) {
    try {
      return localStorage.getItem("the-althing.project." + cwd) === "open";
    } catch {
      return false;
    }
  }

  function refreshHostCatalog(force = false) {
    const now = Date.now();
    if (!force && now - lastCatalogRefresh < 4_000) return;
    lastCatalogRefresh = now;
    void rpc
      .call<{ projects: Project[] }>("codexhost/projects")
      .then((r) => {
        if (Array.isArray(r.projects)) {
          projects = r.projects;
          schedule();
        }
      })
      .catch(() => {});
    void rpc
      .call<{
        threads: { id?: string; threadId?: string; thread?: string; cwd?: string }[];
      }>("codexhost/threads", { limit: 100 })
      .then((r) => {
        let changed = false;
        for (const t of r.threads ?? []) {
          if (!t.cwd) continue;
          const rawId = t.threadId || t.id || t.thread || "";
          const norm = normalizeThreadId(rawId);
          if (norm && threads.get(norm) !== t.cwd) {
            threads.set(norm, t.cwd);
            changed = true;
          }
          if (rawId && threads.get(rawId) !== t.cwd) {
            threads.set(rawId, t.cwd);
          }
        }
        if (changed) schedule();
      })
      .catch(() => {});
  }

  type ThreadDecorationPlan = {
    mainByThread: Map<string, Card>;
    subThreadMap: Map<
      string,
      { label: string; harnessId: string; topic: Card }
    >;
    rowPairs: Map<HTMLElement, string>;
    activeComposerId: string;
    rowHasAgentIcon: Map<HTMLElement, boolean>;
    fallbackAnchors: Map<
      HTMLElement,
      { target: Element; position: "before" } | null
    >;
  };

  function collectThreadDecorationPlan(
    scroll: Element | null,
  ): ThreadDecorationPlan {
    const mainByThread = new Map<string, Card>();
    const subThreadMap = new Map<
      string,
      { label: string; harnessId: string; topic: Card }
    >();
    for (const c of cards) {
      const mainId = normalizeThreadId(c.council_thread_id);
      if (mainId) mainByThread.set(mainId, c);
    }
    for (const c of cards) {
      for (const sub of c.sub_threads ?? []) {
        const subId = normalizeThreadId(sub.threadId);
        if (subId && !mainByThread.has(subId)) {
          subThreadMap.set(subId, {
            label: sub.label,
            harnessId: sub.harnessId,
            topic: c,
          });
        }
      }
      if (c.panelist_bindings) {
        for (const [pid, binding] of Object.entries(c.panelist_bindings)) {
          const subId = normalizeThreadId(binding.threadId);
          if (subId && !mainByThread.has(subId) && !subThreadMap.has(subId)) {
            const seat = c.panelists.find((p) => p.id === pid);
            const label = seat
              ? seat.role
                ? `${seat.name} · ${seat.role}`
                : seat.name
              : binding.harnessId || pid;
            subThreadMap.set(subId, {
              label,
              harnessId: binding.harnessId,
              topic: c,
            });
          }
        }
      }
    }

    const rowPairs = new Map<HTMLElement, string>();
    for (const r of rows) {
      const norm = normalizeThreadId(r.threadId);
      if (norm && r.element.isConnected) rowPairs.set(r.element, norm);
    }
    if (scroll) {
      scroll.querySelectorAll<HTMLElement>(ROW_SELECTOR).forEach((el) => {
        if (rowPairs.has(el)) return;
        const norm = normalizeThreadId(
          el.getAttribute("data-app-action-sidebar-thread-id"),
        );
        if (norm) rowPairs.set(el, norm);
      });
    }

    const activeComposerId = normalizeThreadId(
      document
        .querySelector("[data-above-composer-conversation-id]")
        ?.getAttribute("data-above-composer-conversation-id"),
    );

    const rowHasAgentIcon = new Map<HTMLElement, boolean>();
    const fallbackAnchors = new Map<
      HTMLElement,
      { target: Element; position: "before" } | null
    >();
    for (const [el, normId] of rowPairs) {
      if (!mainByThread.has(normId)) continue;
      const hasAgentIcon = Boolean(el.querySelector(agentIconSelector));
      rowHasAgentIcon.set(el, hasAgentIcon);
      if (!hasAgentIcon) {
        fallbackAnchors.set(el, threadRowAnchor(el, isHorizontalFlexCached));
      }
    }

    return {
      mainByThread,
      subThreadMap,
      rowPairs,
      activeComposerId,
      rowHasAgentIcon,
      fallbackAnchors,
    };
  }

  function syncThreadDecorations(plan: ThreadDecorationPlan) {
    const {
      mainByThread,
      subThreadMap,
      rowPairs,
      activeComposerId,
      rowHasAgentIcon,
      fallbackAnchors,
    } = plan;

    const nextMain = new Set<HTMLElement>();
    const mainTopicByRow = new Map<HTMLElement, Card>();
    const nextFolded = new Set<HTMLElement>();
    const nextCouncilSubs = new Set<HTMLElement>();
    const nextFallbackTitleEls = new Set<HTMLElement>();
    const althingLabel = translate("The Althing", "议事厅");

    // Pass 1: Decorate council main thread rows first so native tree children can resolve their parent council.
    for (const [el, normId] of rowPairs) {
      const mainTopic = mainByThread.get(normId);
      if (!mainTopic) continue;
      nextMain.add(el);
      mainTopicByRow.set(el, mainTopic);
      markNative(el, "main-thread");

      if (rowHasAgentIcon.get(el)) {
        // Host [data-codexhost-sidebar-agent-icon] is present: CSS ::before swaps the icon
        // without touching Host DOM or breaking agentIcon.nextElementSibling === titleTrigger.
        if (fallbackThreadIconRows.has(el)) {
          fallbackThreadIconRows.delete(el);
          el.querySelector('[data-althing-owned="thread-icon"]')?.remove();
        }
        continue;
      }

      const anchor = fallbackAnchors.get(el) ?? null;
      if (anchor) {
        fallbackThreadIconRows.add(el);
        const existing = el.querySelector<HTMLElement>(
          '[data-althing-owned="thread-icon"]',
        );
        const badge = existing ?? element("span", "thread-icon");
        if (!existing) {
          badge.setAttribute("role", "img");
          badge.append(icon(14));
        }
        const tip = `${althingLabel} · ${mainTopic.title}`;
        if (badge.getAttribute("aria-label") !== tip) {
          badge.setAttribute("aria-label", tip);
        }
        if (badge.title !== tip) {
          badge.title = tip;
        }
        if (!isAlreadyMounted(badge, anchor.target, anchor.position)) {
          api.dom.mount(badge, anchor.target, anchor.position);
        }
      }
    }

    // Pass 2: Fold top-level sub-agent duplicates, mark all council sub-agents read, and fill missing titles.
    for (const [el, normId] of rowPairs) {
      if (nextMain.has(el)) continue;
      const knownSub = subThreadMap.get(normId);
      const treeBox = el.closest("[data-codexhost-sidebar-tree-children]");
      const parentMainEl = treeBox
        ? isTreeChildrenForMain(treeBox, nextMain)
        : null;
      const parentTopic = parentMainEl
        ? mainTopicByRow.get(parentMainEl)
        : knownSub?.topic;

      if (!knownSub && !parentMainEl) continue;

      // Mark every council sub-agent row as read by default (CSS suppresses unread dot/bold + optional host API).
      nextCouncilSubs.add(el);
      markNative(el, "council-subthread");
      markSubthreadRead(normId);

      // Fill missing/placeholder titles (e.g. native codex child threads whose thread/list omits title).
      const titleEl =
        el.querySelector<HTMLElement>("[data-thread-title]") ||
        el.querySelector<HTMLElement>("[data-thread-title-trigger]");
      if (titleEl) {
        const rawTitle = (titleEl.textContent || "").trim();
        const isUnnamed = !rawTitle || EMPTY_TITLE_PLACEHOLDER.test(rawTitle);
        if (isUnnamed) {
          let fallback =
            knownSub?.label || resolvedThreadTitles.get(normId) || "";
          if (!fallback) {
            queueThreadTitleFetch(normId);
            const agentAttr =
              el
                .querySelector(agentIconSelector)
                ?.getAttribute("data-codexhost-sidebar-agent-icon") || "";
            const seatLabel = agentAttr
              ? agentAttr[0].toUpperCase() + agentAttr.slice(1)
              : translate("Expert", "专家");
            fallback = parentTopic
              ? `${seatLabel} · ${parentTopic.title}`
              : seatLabel;
          }
          nextFallbackTitleEls.add(titleEl);
          if (rawTitle) {
            unmarkNative(titleEl, "empty-title");
            markNative(titleEl, "placeholder-title");
          } else {
            unmarkNative(titleEl, "placeholder-title");
            markNative(titleEl, "empty-title");
          }
          if (titleEl.dataset.althingFallbackTitle !== fallback) {
            titleEl.dataset.althingFallbackTitle = fallback;
          }
        }
      }

      // Hide top-level duplicate sub-thread rows outside CodexHost's native tree children.
      if (knownSub && !el.closest(foreign)) {
        const isActive =
          (activeComposerId && activeComposerId === normId) ||
          el.matches(ACTIVE_THREAD_SELECTOR) ||
          Boolean(el.querySelector(ACTIVE_THREAD_SELECTOR));
        if (!isActive) {
          const candidate = el.closest<HTMLElement>('[role="listitem"]') || el;
          if (
            candidate.querySelectorAll(ROW_SELECTOR).length === 1 &&
            !candidate.querySelector(owned)
          ) {
            nextFolded.add(candidate);
            markNative(candidate, "folded-subthread");
          }
        }
      }
    }

    for (const el of decoratedMainRows) {
      if (!nextMain.has(el)) {
        unmarkNative(el, "main-thread");
        fallbackThreadIconRows.delete(el);
        el.querySelector('[data-althing-owned="thread-icon"]')?.remove();
      }
    }
    decoratedMainRows.clear();
    for (const el of nextMain) decoratedMainRows.add(el);

    for (const el of foldedRows) {
      if (!nextFolded.has(el)) {
        unmarkNative(el, "folded-subthread");
      }
    }
    foldedRows.clear();
    for (const el of nextFolded) foldedRows.add(el);

    for (const el of councilSubRows) {
      if (!nextCouncilSubs.has(el)) {
        unmarkNative(el, "council-subthread");
      }
    }
    councilSubRows.clear();
    for (const el of nextCouncilSubs) councilSubRows.add(el);

    for (const el of fallbackTitleEls) {
      if (!nextFallbackTitleEls.has(el)) {
        delete el.dataset.althingFallbackTitle;
        unmarkNative(el, "empty-title");
        unmarkNative(el, "placeholder-title");
      }
    }
    fallbackTitleEls.clear();
    for (const el of nextFallbackTitleEls) fallbackTitleEls.add(el);
  }

  function update() {
    frame = 0;
    if (ctrl.signal.aborted) return;

    // Phase 1: Pure DOM / layout reads before any writes to avoid style/layout thrashing.
    const overlayMetrics = measureOverlayPlacement();
    const scroll = document.querySelector(sidebar),
      placement = findTopPlacement(document, owned, foreign, {
        isHorizontalFlex: isHorizontalFlexCached,
      });
    const decorationPlan = collectThreadDecorationPlan(scroll);

    let fontSize = "",
      topFontSize = "",
      styleSourceMetrics: {
        fontSize: string;
        minHeight: string;
        borderRadius: string;
      } | null = null;
    const title = translate("The Althing", "议事厅"),
      n = cards.filter(activeCouncil).length;
    const visible = new Set<Element>(),
      seen = new Set<string>();
    let candidates = new Map<Element, Project>(),
      topicsByProject = new Map<string, Card[]>(),
      mountSpecs = new Map<
        Element,
        { target: Element; position: "after" | "append" }
      >();

    if (placement) {
      const sampleParent =
        scroll || placement.anchor.parentElement || placement.anchor;
      const nativeLabel =
        sampleParent.querySelector("[data-thread-title]") ||
        sampleParent.querySelector(ROW_SELECTOR) ||
        placement.styleSource ||
        sampleParent.querySelector(
          "[data-app-action-sidebar-project-row],[data-sidebar-destination]",
        );
      fontSize = nativeLabel ? readStyleMetrics(nativeLabel).fontSize : "";
      if (!placement.compact) {
        const topSampleSource = placement.styleSource || nativeLabel;
        topFontSize = topSampleSource
          ? readStyleMetrics(topSampleSource).fontSize
          : "";
        styleSourceMetrics = placement.styleSource
          ? readStyleMetrics(placement.styleSource)
          : null;
      }

      const catalog = new Map<string, Project>();
      for (const c of cards)
        if (c.projectCwd)
          catalog.set(workspaceKey(c.projectCwd), {
            cwd: c.projectCwd,
            name: c.projectLabel || c.projectCwd.split(/[\\/]/).pop()!,
          });
      for (const p of projects) catalog.set(workspaceKey(p.cwd), p);

      candidates = scroll
        ? findProjectAnchors(scroll, rows, threads, catalog, owned, foreign)
        : new Map<Element, Project>();

      known = [...catalog.values()];

      const matchedProjects: Project[] = [];
      const seenMatched = new Set<string>();
      for (const p of candidates.values()) {
        const k = workspaceKey(p.cwd);
        if (!seenMatched.has(k)) {
          seenMatched.add(k);
          matchedProjects.push(p);
        }
      }
      topicsByProject = assignTopicsToProjects(cards, matchedProjects);
      if (groupsEnabled) {
        const seenRead = new Set<string>();
        for (const [anchor, p] of candidates) {
          const key = workspaceKey(p.cwd);
          if (seenRead.has(key)) continue;
          const topics = topicsByProject.get(key) ?? [];
          if (!topics.length) continue;
          seenRead.add(key);
          mountSpecs.set(
            anchor,
            mountTargetForProjectAnchor(
              anchor,
              ROW_SELECTOR,
              isHorizontalFlexCached,
            ),
          );
        }
      }
    }

    // Phase 2: Pure DOM writes with equality guards.
    applyOverlayPlacement(overlayMetrics);
    syncThreadDecorations(decorationPlan);
    if (!placement) {
      if (top.isConnected) top.remove();
      for (const { box } of groups.values()) box.remove();
      groups.clear();
      return;
    }

    if (topVisibility === "always" || (topVisibility === "active" && n > 0)) {
      if (placement.compact) {
        if (top.dataset.althingCompact !== "true")
          top.dataset.althingCompact = "true";
        if (top.style.fontSize !== "") top.style.fontSize = "";
        if (top.style.minHeight !== "") top.style.minHeight = "";
        if (top.style.borderRadius !== "") top.style.borderRadius = "";
      } else {
        if (top.dataset.althingCompact !== undefined)
          delete top.dataset.althingCompact;
        if (topFontSize && top.style.fontSize !== topFontSize) {
          top.style.fontSize = topFontSize;
        }
        if (styleSourceMetrics) {
          if (
            styleSourceMetrics.minHeight &&
            styleSourceMetrics.minHeight !== "0px" &&
            top.style.minHeight !== styleSourceMetrics.minHeight
          ) {
            top.style.minHeight = styleSourceMetrics.minHeight;
          }
          if (
            styleSourceMetrics.borderRadius &&
            styleSourceMetrics.borderRadius !== "0px" &&
            top.style.borderRadius !== styleSourceMetrics.borderRadius
          ) {
            top.style.borderRadius = styleSourceMetrics.borderRadius;
          }
        }
      }
      if (!isAlreadyMounted(top, placement.anchor, placement.position)) {
        api.dom.mount(top, placement.anchor, placement.position);
      }
    } else if (top.isConnected) {
      top.remove();
    }

    const tipText = n ? `${title} (${n})` : title;
    if (topText.textContent !== title) topText.textContent = title;
    if (top.getAttribute("aria-label") !== tipText) {
      top.setAttribute("aria-label", tipText);
    }
    if (top.title !== tipText) {
      top.title = tipText;
    }
    if (pill.hidden !== !n) pill.hidden = !n;
    const pillText = n ? String(n) : "";
    if (pill.textContent !== pillText) pill.textContent = pillText;
    const pillTitle = translate("Active councils", "活跃议题");
    if (pill.title !== pillTitle) pill.title = pillTitle;
    syncTopSelected();

    for (const [anchor, p] of candidates) {
      if (!groupsEnabled) break;
      const key = workspaceKey(p.cwd);
      if (seen.has(key)) continue;
      const topics = topicsByProject.get(key) ?? [];
      if (!topics.length) continue;
      seen.add(key);
      visible.add(anchor);
      const isOpen = expanded.get(p.cwd) ?? saved(p.cwd);
      const hasActiveInProject = topics.some(activeCouncil);
      const signature = JSON.stringify([
        p.cwd,
        isOpen,
        hasActiveInProject,
        title,
        topics.map((c) => [
          c.id,
          c.title,
          c.progress_pct,
          c.activeRunCount,
          c.status,
          Boolean(expandedTopics.get(c.id)),
          (c.sub_threads ?? []).map((st) => [
            st.threadId,
            st.label,
            st.harnessId,
            st.status,
          ]),
        ]),
      ]);
      const mountSpec = mountSpecs.get(anchor)!;
      let g = groups.get(anchor);
      if (
        !g?.box.isConnected ||
        g.target !== mountSpec.target ||
        g.position !== mountSpec.position ||
        !isAlreadyMounted(g.box, mountSpec.target, mountSpec.position)
      ) {
        const box = g?.box ?? element("div", "group");
        api.dom.mount(box, mountSpec.target, mountSpec.position);
        g = {
          box,
          target: mountSpec.target,
          position: mountSpec.position,
          signature: g?.signature ?? "",
        };
        groups.set(anchor, g);
      }
      if (fontSize && g.box.style.fontSize !== fontSize)
        g.box.style.fontSize = fontSize;
      if (g.signature === signature) continue;
      g.signature = signature;
      const header = element("button", "group-header");
      header.type = "button";
      header.setAttribute("aria-expanded", String(isOpen));
      const groupLabel = document.createElement("span");
      groupLabel.className = "althing-label";
      groupLabel.textContent = title;
      const groupCount = document.createElement("small");
      groupCount.className = "althing-count";
      groupCount.dataset.active = String(hasActiveInProject);
      groupCount.textContent = String(topics.length);
      const caret = document.createElement("span");
      caret.className = "althing-caret";
      caret.setAttribute("aria-hidden", "true");
      caret.textContent = isOpen ? "⌄" : "›";
      header.append(icon(15), groupLabel, groupCount, caret);
      header.onclick = () => {
        expanded.set(p.cwd, !isOpen);
        try {
          localStorage.setItem(
            "the-althing.project." + p.cwd,
            isOpen ? "closed" : "open",
          );
        } catch {}
        schedule();
      };
      g.box.replaceChildren(header);
      if (isOpen) {
        for (const c of topics) {
          const item = element("div", "topic-item");
          const rowBox = element("div", "topic-row");
          const b = element("button", "topic");
          b.type = "button";
          const titleSpan = document.createElement("span");
          titleSpan.className = "althing-topic-title";
          titleSpan.textContent = (activeCouncil(c) ? "● " : "") + c.title;
          const metaSpan = document.createElement("small");
          metaSpan.className = "althing-topic-meta";
          metaSpan.textContent = c.progress_pct + "%";
          b.title = `${c.title} · ${c.progress_pct}%`;
          b.append(titleSpan, metaSpan);
          b.onclick = () => open({ topicId: c.id, projectCwd: p.cwd });
          rowBox.append(b);

          const subs = c.sub_threads ?? [];
          const subOpen = expandedTopics.get(c.id) === true;
          if (subs.length > 0) {
            const toggle = element("button", "sub-toggle");
            toggle.type = "button";
            toggle.setAttribute("aria-expanded", String(subOpen));
            const toggleLabel =
              (subOpen
                ? translate("Collapse expert threads", "收起子专家对话")
                : translate("Expand expert threads", "展开子专家对话")) +
              ` (${subs.length})`;
            toggle.setAttribute("aria-label", toggleLabel);
            toggle.title = toggleLabel;
            toggle.textContent = `${subOpen ? "⌄" : "›"} ${subs.length}`;
            toggle.onclick = (e) => {
              e.stopPropagation();
              expandedTopics.set(c.id, !subOpen);
              schedule();
            };
            rowBox.append(toggle);
          }

          item.append(rowBox);

          if (subs.length > 0 && subOpen) {
            const subList = element("div", "sub-list");
            for (const sub of subs) {
              const sb = element("button", "sub-thread");
              sb.type = "button";
              const dot = document.createElement("span");
              dot.className = "althing-sub-dot";
              dot.dataset.status = sub.status;
              dot.setAttribute("aria-hidden", "true");
              const slabel = document.createElement("span");
              slabel.className = "althing-sub-label";
              slabel.textContent = sub.label;
              sb.append(dot, slabel);
              if (sub.harnessId) {
                const htag = document.createElement("small");
                htag.className = "althing-sub-harness";
                htag.textContent = sub.harnessId;
                sb.append(htag);
              }
              sb.title = sub.harnessId
                ? `${sub.label} (${sub.harnessId})`
                : sub.label;
              sb.onclick = () => {
                close();
                void api.navigate.openThread(sub.threadId);
              };
              subList.append(sb);
            }
            item.append(subList);
          }
          g.box.append(item);
        }
        const create = element("button", "new");
        create.type = "button";
        create.textContent = "+ " + translate("New Council", "新建议题");
        create.onclick = () => open({ newCouncil: true, projectCwd: p.cwd });
        g.box.append(create);
      }
    }
    for (const [anchor, g] of groups) {
      if (!visible.has(anchor)) {
        g.box.remove();
        groups.delete(anchor);
      }
    }
  }

  function schedule() {
    if (!ctrl.signal.aborted && !frame) frame = requestAnimationFrame(update);
  }

  const sidebarRegion = "aside," + sidebar + "," + rail;
  const isIgnoredSidebarChild = (n: Node, target: Element) => {
    if (!(n instanceof Element)) return false;
    if (n.matches(owned) || n.matches(foreign)) return true;
    if (n.matches(agentIconSelector)) {
      if (fallbackThreadIconRows.size === 0) return true;
      const row = target.closest<HTMLElement>(ROW_SELECTOR);
      return !row || !fallbackThreadIconRows.has(row);
    }
    return false;
  };
  const mutations = new MutationObserver((changes) => {
    if (
      changes.some((c) => {
        const target = c.target as Element;
        if (
          target.closest?.(owned) ||
          target.closest?.(foreign) ||
          target.closest?.(agentIconSelector)
        )
          return false;
        if (
          c.type === "attributes" &&
          c.attributeName === "data-above-composer-conversation-id"
        )
          return true;
        const changed = [...c.addedNodes, ...c.removedNodes];
        if (target.closest?.(sidebarRegion))
          return (
            c.type === "attributes" ||
            !changed.every((n) => isIgnoredSidebarChild(n, target))
          );
        return changed.some(
          (n) =>
            n instanceof Element &&
            !n.matches(owned) &&
            !n.matches(foreign) &&
            (n.matches(sidebarRegion) || n.querySelector(sidebarRegion)),
        );
      })
    )
      schedule();
  });
  mutations.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "data-project-cwd",
      "data-app-action-sidebar-project-id",
      "data-app-action-sidebar-project-label",
      "data-app-action-sidebar-project-collapsed",
      "data-app-action-sidebar-section-collapsed",
      "data-above-composer-conversation-id",
      "data-app-action-sidebar-thread-active",
      "data-app-action-sidebar-thread-selected",
      "aria-expanded",
      "aria-current",
      "aria-selected",
    ],
  });

  function activeProjectCwd() {
    // Codex Desktop marks the open conversation right above its composer.
    const aboveComposer = document
      .querySelector("[data-above-composer-conversation-id]")
      ?.getAttribute("data-above-composer-conversation-id");
    if (aboveComposer) {
      const cwd =
        threads.get(normalizeThreadId(aboveComposer)) ||
        threads.get(aboveComposer);
      if (cwd) return cwd;
    }

    const activeSelector =
      '[data-app-action-sidebar-thread-active],[data-app-action-sidebar-thread-selected],[aria-current],[aria-selected="true"],[data-active="true"],[data-selected="true"]';
    for (const r of rows) {
      if (!r.threadId) continue;
      if (
        r.element.matches(activeSelector) ||
        r.element.querySelector(activeSelector)
      ) {
        const cwd =
          threads.get(normalizeThreadId(r.threadId)) || threads.get(r.threadId);
        if (cwd) return cwd;
      }
    }
    const activeProject = document.querySelector(
      "[data-project-cwd][aria-current],[data-project-cwd][data-active='true'],[data-project-path][aria-current],[data-project-path][data-active='true']",
    );
    const attrCwd =
      activeProject?.getAttribute("data-project-cwd") ||
      activeProject?.getAttribute("data-project-path");
    if (attrCwd) return attrCwd;
    return known.length === 1 ? known[0].cwd : undefined;
  }

  const offCommand = installCouncilCommand(
    (cmd) => {
      const projectCwd = activeProjectCwd();
      if (cmd.immediate && cmd.prompt && !cmd.custom) {
        open({
          convenePrompt: cmd.prompt,
          conveneProtocol: cmd.protocol,
          conveneBrainstormBranches: cmd.brainstormBranches,
          conveneExpertCount: cmd.expertCount,
          projectCwd,
        });
      } else {
        open({
          althingMode: true,
          commandTopic: cmd.prompt,
          conveneProtocol: cmd.protocol,
          conveneBrainstormBranches: cmd.brainstormBranches,
          conveneExpertCount: cmd.expertCount,
          customSetup: cmd.custom,
          projectCwd,
        });
      }
    },
    (hasTopic) =>
      hasTopic
        ? translate("Enter Althing Mode", "进入议事厅模式")
        : translate("Start a council", "发起会议"),
    {
      mount: (node) => api.dom.mount(node, document.body, "append"),
    },
  );

  const offRows = api.sidebar.observeRows((r) => {
    rows = r;
    const hasUnknown = r.some((row) => {
      const id = normalizeThreadId(row.threadId);
      return row.isLocal && id && !threads.has(id);
    });
    if (hasUnknown) refreshHostCatalog();
    schedule();
  });

  const offAppearance = listenAppearance(api, document, (loc) => {
    hostLocale = loc;
    clearLayoutCaches();
    offCommand.refreshLabel();
    schedule();
  });

  let settingsChanged = false;
  const settings = (s: Record<string, unknown>) => {
    preference = s.language;
    offCommand.refreshLabel();
    groupsEnabled = s.showProjectAlthingItems !== false;
    topVisibility = resolveTopVisibility(s);
    schedule();
  };
  const offSettings = api.storage.onChange((s) => {
    settingsChanged = true;
    settings(s);
  });
  void api.storage
    .get()
    .then((s) => {
      if (!settingsChanged) settings(s);
    })
    .catch(() => {});

  let revision = 0;
  function sync() {
    const request = ++revision;
    void rpc
      .call<Card[]>("topics/list")
      .then((c) => {
        if (request === revision) {
          cards = c;
          schedule();
        }
      })
      .catch(() => {});
  }

  refreshHostCatalog(true);

  function native(event: Event) {
    if (!overlay) return;
    const path = event
      .composedPath()
      .filter((el): el is Element => el instanceof Element);
    if (path.some((el) => el.matches(owned))) return;
    if (
      path.some((el) =>
        isNativeSidebarNavigationClick(el, rows, owned, foreign),
      )
    )
      close();
  }

  const onResize = () => {
    clearLayoutCaches();
    place();
    schedule();
  };
  window.addEventListener("resize", onResize);
  document.addEventListener("click", native, true);
  sync();
  watchEvents(rpc, document, ctrl.signal, () => {
    sync();
    refreshHostCatalog();
  });
  schedule();

  function dispose() {
    if (ctrl.signal.aborted) return;
    ctrl.abort();
    close();
    cancelAnimationFrame(frame);
    clearTimeout(titleBatchTimer);
    titleBatchTimer = undefined;
    mutations.disconnect();
    offCommand();
    offRows();
    offSettings();
    offAppearance();
    top.remove();
    for (const el of decoratedMainRows) {
      unmarkNative(el, "main-thread");
      el.querySelector('[data-althing-owned="thread-icon"]')?.remove();
    }
    decoratedMainRows.clear();
    fallbackThreadIconRows.clear();
    for (const el of foldedRows) {
      unmarkNative(el, "folded-subthread");
    }
    foldedRows.clear();
    for (const el of councilSubRows) {
      unmarkNative(el, "council-subthread");
    }
    councilSubRows.clear();
    for (const el of fallbackTitleEls) {
      delete el.dataset.althingFallbackTitle;
      unmarkNative(el, "empty-title");
      unmarkNative(el, "placeholder-title");
    }
    fallbackTitleEls.clear();
    for (const { box } of groups.values()) box.remove();
    groups.clear();
    document.removeEventListener("click", native, true);
    window.removeEventListener("resize", onResize);
    api.signal.removeEventListener("abort", dispose);
  }
  api.track(dispose);
  api.signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}

define({ activate });
