/**
 * Zero-dependency, CSP-safe Mermaid-to-SVG renderer for council diagrams.
 * Supports flowchart/graph (with subgraphs, shapes, multi-line labels, edge styles),
 * stateDiagram / stateDiagram-v2 (with [*] start/end and curved back-edges),
 * and sequenceDiagram (participants, actors, messages, notes).
 * Returns null for unsupported syntax so callers fall back cleanly to a code block.
 */

export type MermaidRenderResult = {
  svg: string;
  kind: "flowchart" | "state" | "sequence";
};

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function unquote(raw: string): string {
  const s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function splitLines(label: string): string[] {
  return label
    .replace(/\\n/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l, i, arr) => l.length > 0 || arr.length === 1);
}

/** Estimate visual text width in px for mixed CJK + Latin labels. */
function measureLinePx(line: string, fontSize = 12.5): number {
  let units = 0;
  for (const ch of line) {
    const cp = ch.codePointAt(0) ?? 0;
    const wide =
      (cp >= 0x2e80 && cp <= 0x9fff) ||
      (cp >= 0xac00 && cp <= 0xd7af) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      cp >= 0x20000;
    if (wide) units += 1.05;
    else if (/[A-ZWM@]/.test(ch)) units += 0.68;
    else if (/[il1.,:;!|'` ]/.test(ch)) units += 0.34;
    else units += 0.56;
  }
  return Math.ceil(units * fontSize);
}

function wrapLines(rawLines: string[], maxCharsPx: number, fontSize = 12): string[] {
  const out: string[] = [];
  for (const line of rawLines) {
    if (!line || measureLinePx(line, fontSize) <= maxCharsPx) {
      out.push(line);
      continue;
    }
    let cur = "";
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (cur && measureLinePx(cur + ch, fontSize) > maxCharsPx) {
        // Prefer breaking at last space or punctuation/separator to avoid splitting English words
        let breakAt = -1;
        for (let j = cur.length - 1; j >= Math.floor(cur.length * 0.45); j--) {
          if (/[\s/·，。、；：）)]/.test(cur[j])) {
            breakAt = j + 1;
            break;
          }
        }
        if (breakAt > 0 && breakAt < cur.length) {
          out.push(cur.slice(0, breakAt).trimEnd());
          cur = cur.slice(breakAt).trimStart() + ch;
        } else {
          out.push(cur.trimEnd());
          cur = ch.trimStart();
        }
      } else {
        cur += ch;
      }
    }
    if (cur) out.push(cur.trimEnd());
  }
  return out;
}

function renderMultilineText(
  x: number,
  centerY: number,
  lines: string[],
  fontSize: number,
  lineHeight: number,
  cls: string,
  anchor: "middle" | "start" = "middle",
): string {
  const totalH = lines.length * lineHeight;
  const startY = centerY - totalH / 2 + lineHeight * 0.72;
  const tspans = lines
    .map(
      (line, i) =>
        `<tspan x="${x.toFixed(1)}" y="${(startY + i * lineHeight).toFixed(1)}">${esc(line)}</tspan>`,
    )
    .join("");
  return `<text class="${cls}" text-anchor="${anchor}" font-size="${fontSize}">${tspans}</text>`;
}

const SHARED_SVG_STYLE = `
.m-bg { fill: var(--mermaid-bg, transparent); }
.m-cluster { fill: var(--mermaid-cluster-bg, rgba(40, 89, 198, 0.05)); stroke: var(--mermaid-cluster-border, rgba(40, 89, 198, 0.34)); stroke-width: 1.4; }
.m-cluster-head { fill: var(--mermaid-cluster-head, rgba(40, 89, 198, 0.11)); }
.m-cluster-title { fill: var(--mermaid-ink, currentColor); font-weight: 700; font-family: system-ui, -apple-system, "PingFang SC", sans-serif; }
.m-node { fill: var(--mermaid-node-bg, var(--card, #ffffff)); stroke: var(--mermaid-node-border, var(--primary, var(--accent, #2859c6))); stroke-width: 1.45; }
.m-node-state { fill: var(--mermaid-node-bg, var(--card, #ffffff)); stroke: var(--mermaid-node-border, var(--primary, var(--accent, #2859c6))); stroke-width: 1.5; }
.m-node-text { fill: var(--mermaid-ink, currentColor); font-weight: 560; font-family: system-ui, -apple-system, "PingFang SC", sans-serif; }
.m-edge { fill: none; stroke: var(--mermaid-edge, var(--muted, #526582)); stroke-width: 1.65; stroke-linecap: round; stroke-linejoin: round; }
.m-edge-dotted { stroke-dasharray: 5 4; }
.m-edge-thick { stroke-width: 2.5; }
.m-edge-label-bg { fill: var(--mermaid-label-bg, var(--card, #ffffff)); stroke: var(--mermaid-label-border, var(--line, rgba(128,128,128,0.28))); stroke-width: 1; }
.m-edge-label { fill: var(--mermaid-ink, currentColor); font-weight: 500; font-family: system-ui, -apple-system, "PingFang SC", sans-serif; }
.m-term-fill { fill: var(--mermaid-accent, var(--primary, var(--accent, #2859c6))); }
.m-term-ring { fill: none; stroke: var(--mermaid-accent, var(--primary, var(--accent, #2859c6))); stroke-width: 2; }
.m-actor-line { stroke: var(--mermaid-edge, var(--muted, #526582)); stroke-width: 1.2; stroke-dasharray: 4 4; opacity: 0.65; }
.m-note { fill: var(--mermaid-note-bg, rgba(255, 206, 67, 0.22)); stroke: var(--mermaid-note-border, rgba(180, 114, 13, 0.45)); stroke-width: 1.2; }
`.trim();

function svgDefs(uid: string): string {
  return (
    `<defs>` +
    `<marker id="${uid}-end" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">` +
    `<path d="M 0 1.2 L 9 5 L 0 8.8 z" class="m-term-fill"/>` +
    `</marker>` +
    `<marker id="${uid}-start" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto">` +
    `<path d="M 10 1.2 L 1 5 L 10 8.8 z" class="m-term-fill"/>` +
    `</marker>` +
    `</defs>`
  );
}

// ---------------------------------------------------------------------------
// 1. Flowchart / Graph Renderer
// ---------------------------------------------------------------------------

type FlowShape = "rect" | "round" | "stadium" | "diamond" | "circle" | "cylinder";
type FlowNode = {
  id: string;
  label: string;
  shape: FlowShape;
  cluster?: string;
  order: number;
};
type FlowCluster = {
  id: string;
  title: string;
  nodeIds: string[];
  order: number;
};
type FlowEdge = {
  from: string;
  to: string;
  label: string;
  style: "solid" | "dotted" | "thick";
  arrowStart: boolean;
  arrowEnd: boolean;
};

type Box = { x: number; y: number; w: number; h: number };

const NODE_TOKEN_RE =
  /^([A-Za-z0-9_.\u4e00-\u9fff-]+)(?:\s*(\(\[[\s\S]*?\]\)|\[\([\s\S]*?\)\]|\(\([\s\S]*?\)\)|\[[\s\S]*?\]|\([\s\S]*?\)|\{[\s\S]*?\}))?$/;

function parseNodeToken(
  token: string,
): { id: string; label?: string; shape?: FlowShape } | null {
  const m = NODE_TOKEN_RE.exec(token.trim());
  if (!m) return null;
  const id = m[1];
  const raw = m[2];
  if (!raw) return { id };
  if (raw.startsWith("([") && raw.endsWith("])"))
    return { id, label: unquote(raw.slice(2, -2)), shape: "stadium" };
  if (raw.startsWith("[(") && raw.endsWith(")]"))
    return { id, label: unquote(raw.slice(2, -2)), shape: "cylinder" };
  if (raw.startsWith("((") && raw.endsWith("))"))
    return { id, label: unquote(raw.slice(2, -2)), shape: "circle" };
  if (raw.startsWith("[") && raw.endsWith("]"))
    return { id, label: unquote(raw.slice(1, -1)), shape: "rect" };
  if (raw.startsWith("(") && raw.endsWith(")"))
    return { id, label: unquote(raw.slice(1, -1)), shape: "round" };
  if (raw.startsWith("{") && raw.endsWith("}"))
    return { id, label: unquote(raw.slice(1, -1)), shape: "diamond" };
  return { id };
}

type ParsedEdge = {
  left: string;
  right: string;
  label: string;
  style: "solid" | "dotted" | "thick";
  arrowStart: boolean;
  arrowEnd: boolean;
};

const EDGE_PATTERNS: {
  re: RegExp;
  style: "solid" | "dotted" | "thick";
  arrowStart: boolean;
  arrowEnd: boolean;
  hasLabel: boolean;
}[] = [
  // Quoted or plain inline labels: A <-- "lbl" --> B, A -- "lbl" --> B, A -. "lbl" .-> B, A == "lbl" ==> B
  {
    re: /^(.+?)\s+<--\s+(.+?)\s+-->\s+(.+)$/,
    style: "solid",
    arrowStart: true,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+<-\.\s+(.+?)\s+\.->\s+(.+)$/,
    style: "dotted",
    arrowStart: true,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+--\s+(.+?)\s+-->\s+(.+)$/,
    style: "solid",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+-\.\s+(.+?)\s+\.->\s+(.+)$/,
    style: "dotted",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+==\s+(.+?)\s+==>\s+(.+)$/,
    style: "thick",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+--\s+(.+?)\s+---\s+(.+)$/,
    style: "solid",
    arrowStart: false,
    arrowEnd: false,
    hasLabel: true,
  },
  // Pipe labels: A -->|lbl| B, A -.->|lbl| B, A ==>|lbl| B, A <-->|lbl| B
  {
    re: /^(.+?)\s+<-->\s*\|([^|]+)\|\s*(.+)$/,
    style: "solid",
    arrowStart: true,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+<-\.->\s*\|([^|]+)\|\s*(.+)$/,
    style: "dotted",
    arrowStart: true,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+-->\s*\|([^|]+)\|\s*(.+)$/,
    style: "solid",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+-\.->\s*\|([^|]+)\|\s*(.+)$/,
    style: "dotted",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+==>\s*\|([^|]+)\|\s*(.+)$/,
    style: "thick",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: true,
  },
  {
    re: /^(.+?)\s+---\s*\|([^|]+)\|\s*(.+)$/,
    style: "solid",
    arrowStart: false,
    arrowEnd: false,
    hasLabel: true,
  },
  // Bare arrows: A <--> B, A --> B, A -.-> B, A ==> B, A --- B
  {
    re: /^(.+?)\s+<-->\s+(.+)$/,
    style: "solid",
    arrowStart: true,
    arrowEnd: true,
    hasLabel: false,
  },
  {
    re: /^(.+?)\s+<-\.->\s+(.+)$/,
    style: "dotted",
    arrowStart: true,
    arrowEnd: true,
    hasLabel: false,
  },
  {
    re: /^(.+?)\s+-->\s+(.+)$/,
    style: "solid",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: false,
  },
  {
    re: /^(.+?)\s+-\.->\s+(.+)$/,
    style: "dotted",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: false,
  },
  {
    re: /^(.+?)\s+==>\s+(.+)$/,
    style: "thick",
    arrowStart: false,
    arrowEnd: true,
    hasLabel: false,
  },
  {
    re: /^(.+?)\s+---\s+(.+)$/,
    style: "solid",
    arrowStart: false,
    arrowEnd: false,
    hasLabel: false,
  },
];

function parseEdgeLine(line: string): ParsedEdge | null {
  for (const pat of EDGE_PATTERNS) {
    const m = pat.re.exec(line);
    if (!m) continue;
    if (pat.hasLabel) {
      return {
        left: m[1].trim(),
        label: unquote(m[2]),
        right: m[3].trim(),
        style: pat.style,
        arrowStart: pat.arrowStart,
        arrowEnd: pat.arrowEnd,
      };
    }
    return {
      left: m[1].trim(),
      label: "",
      right: m[2].trim(),
      style: pat.style,
      arrowStart: pat.arrowStart,
      arrowEnd: pat.arrowEnd,
    };
  }
  return null;
}

function renderFlowchart(lines: string[], uid: string): MermaidRenderResult | null {
  const head = /^(?:flowchart|graph)\s*(LR|RL|TD|TB|BT)?\s*$/i.exec(lines[0]);
  if (!head) return null;
  const dir = (head[1] || "TB").toUpperCase();
  const horizontal = dir === "LR" || dir === "RL";

  const nodes = new Map<string, FlowNode>();
  const clusters = new Map<string, FlowCluster>();
  const edges: FlowEdge[] = [];
  const clusterStack: string[] = [];
  let order = 0;

  function ensureNode(
    id: string,
    label?: string,
    shape?: FlowShape,
    inCluster?: string,
  ) {
    if (clusters.has(id)) return;
    const existing = nodes.get(id);
    if (existing) {
      if (label !== undefined) existing.label = label;
      if (shape !== undefined) existing.shape = shape;
      if (inCluster && !existing.cluster) {
        existing.cluster = inCluster;
        clusters.get(inCluster)?.nodeIds.push(id);
      }
      return;
    }
    const node: FlowNode = {
      id,
      label: label ?? id,
      shape: shape ?? "rect",
      cluster: inCluster,
      order: order++,
    };
    nodes.set(id, node);
    if (inCluster) clusters.get(inCluster)?.nodeIds.push(id);
  }

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("%%")) continue;
    if (
      /^(?:classDef|class|style|linkStyle|click|direction)\b/i.test(raw)
    ) {
      continue;
    }
    if (raw === "end") {
      clusterStack.pop();
      continue;
    }
    const subMatch =
      /^subgraph\s+([A-Za-z0-9_.\u4e00-\u9fff-]+)\s*\[([\s\S]+)\]\s*$/i.exec(
        raw,
      ) || /^subgraph\s+(.+)$/i.exec(raw);
    if (subMatch) {
      const id = subMatch[2]
        ? subMatch[1].trim()
        : unquote(subMatch[1]).replace(/\s+/g, "_");
      const title = subMatch[2] ? unquote(subMatch[2]) : unquote(subMatch[1]);
      if (!clusters.has(id)) {
        clusters.set(id, { id, title, nodeIds: [], order: order++ });
      }
      clusterStack.push(id);
      continue;
    }

    const currentCluster = clusterStack.at(-1);
    const parsedEdge = parseEdgeLine(raw);
    if (parsedEdge) {
      const leftNodes = parsedEdge.left.split(/\s*&\s*/);
      const rightNodes = parsedEdge.right.split(/\s*&\s*/);
      for (const lTok of leftNodes) {
        const lNode = parseNodeToken(lTok);
        if (!lNode) continue;
        if (!clusters.has(lNode.id))
          ensureNode(lNode.id, lNode.label, lNode.shape, currentCluster);
        for (const rTok of rightNodes) {
          const rNode = parseNodeToken(rTok);
          if (!rNode) continue;
          if (!clusters.has(rNode.id))
            ensureNode(rNode.id, rNode.label, rNode.shape, currentCluster);
          edges.push({
            from: lNode.id,
            to: rNode.id,
            label: parsedEdge.label,
            style: parsedEdge.style,
            arrowStart: parsedEdge.arrowStart,
            arrowEnd: parsedEdge.arrowEnd,
          });
        }
      }
      continue;
    }

    // Standalone node declaration (possibly semicolon-separated)
    for (const part of raw.split(";")) {
      const tok = parseNodeToken(part);
      if (tok) ensureNode(tok.id, tok.label, tok.shape, currentCluster);
    }
  }

  if (nodes.size === 0 && clusters.size === 0) return null;

  // Measure every node
  const nodeFont = 12;
  const nodeLineH = 16.5;
  const nodeLines = new Map<string, string[]>();
  const nodeDims = new Map<string, { w: number; h: number }>();
  const maxNodeInnerW = clusters.size > 0 ? 310 : 280;

  for (const [id, n] of nodes) {
    const wrapped = wrapLines(splitLines(n.label), maxNodeInnerW, nodeFont);
    nodeLines.set(id, wrapped);
    const textW = Math.max(
      90,
      ...wrapped.map((l) => measureLinePx(l, nodeFont)),
    );
    const padX = n.shape === "diamond" ? 36 : 24;
    const padY = n.shape === "diamond" ? 26 : 16;
    const w = Math.min(maxNodeInnerW + padX, Math.max(116, textW + padX));
    const h = Math.max(40, wrapped.length * nodeLineH + padY);
    nodeDims.set(id, { w, h });
  }

  // Group top-level layout units: each cluster is one unit, each unclustered node is one unit
  type Unit = {
    id: string;
    kind: "cluster" | "node";
    order: number;
    w: number;
    h: number;
    headerH: number;
  };
  const units = new Map<string, Unit>();
  const clusterPadX = 16;
  const clusterPadBottom = 16;
  const clusterNodeGap = 12;
  const clusterHeaderH = 34;

  for (const [cid, cl] of clusters) {
    const titleW = measureLinePx(cl.title, 12.5) + 32;
    const childW = cl.nodeIds.length
      ? Math.max(...cl.nodeIds.map((nid) => nodeDims.get(nid)!.w))
      : 160;
    const w = Math.max(titleW, childW + clusterPadX * 2);
    // Stretch child nodes inside a cluster to a clean uniform column width
    const innerW = w - clusterPadX * 2;
    for (const nid of cl.nodeIds) {
      nodeDims.get(nid)!.w = innerW;
    }
    const childrenH = cl.nodeIds.reduce(
      (sum, nid, idx) =>
        sum + nodeDims.get(nid)!.h + (idx > 0 ? clusterNodeGap : 0),
      0,
    );
    const h = clusterHeaderH + 14 + Math.max(44, childrenH) + clusterPadBottom;
    units.set(cid, {
      id: cid,
      kind: "cluster",
      order: cl.order,
      w,
      h,
      headerH: clusterHeaderH,
    });
  }
  for (const [nid, n] of nodes) {
    if (n.cluster) continue;
    const d = nodeDims.get(nid)!;
    units.set(nid, {
      id: nid,
      kind: "node",
      order: n.order,
      w: d.w,
      h: d.h,
      headerH: 0,
    });
  }

  // Map every node/cluster id to its top-level unit id
  const unitOf = (id: string) => nodes.get(id)?.cluster ?? id;

  // Assign ranks via acyclic topological ordering respecting declaration order for cycles
  const unitList = [...units.values()].sort((a, b) => a.order - b.order);
  const unitOrder = new Map<string, number>(
    unitList.map((u, idx) => [u.id, idx]),
  );
  const rank = new Map<string, number>();
  const outAdj = new Map<string, Set<string>>();
  const inDeg = new Map<string, number>();
  for (const u of unitList) {
    outAdj.set(u.id, new Set());
    inDeg.set(u.id, 0);
  }
  // Build a DAG by orienting bidirectional/cycle edges along first-seen declaration order
  const directedPairs = new Set<string>();
  for (const e of edges) {
    let u = unitOf(e.from);
    let v = unitOf(e.to);
    if (u === v || !units.has(u) || !units.has(v)) continue;
    // Skip reverse edge if forward edge already exists (prevents cycles pushing first-declared hubs right)
    if (directedPairs.has(`${v}::${u}`)) continue;
    // Bidirectional edge: orient by declaration order
    if (e.arrowStart && e.arrowEnd && (unitOrder.get(u) ?? 0) > (unitOrder.get(v) ?? 0)) {
      [u, v] = [v, u];
    }
    // Check if adding u -> v creates a cycle
    const stack = [v];
    const seen = new Set<string>();
    let createsCycle = false;
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur === u) {
        createsCycle = true;
        break;
      }
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const nxt of outAdj.get(cur) ?? []) stack.push(nxt);
    }
    if (createsCycle) continue;
    if (!outAdj.get(u)!.has(v)) {
      directedPairs.add(`${u}::${v}`);
      outAdj.get(u)!.add(v);
      inDeg.set(v, (inDeg.get(v) ?? 0) + 1);
    }
  }

  // Compute clean column ranks using Kahn + declaration-order tie-breaking
  const queue = unitList
    .filter((u) => (inDeg.get(u.id) ?? 0) === 0)
    .map((u) => u.id);
  for (const id of queue) rank.set(id, 0);
  const visited = new Set<string>(queue);
  let headIdx = 0;
  while (headIdx < queue.length) {
    const u = queue[headIdx++];
    const r = rank.get(u) ?? 0;
    for (const v of outAdj.get(u) ?? []) {
      const nextR = Math.max(rank.get(v) ?? 0, r + 1);
      rank.set(v, nextR);
      const deg = (inDeg.get(v) ?? 1) - 1;
      inDeg.set(v, deg);
      if (deg <= 0 && !visited.has(v)) {
        visited.add(v);
        queue.push(v);
      }
    }
  }
  for (const u of unitList) {
    if (!rank.has(u.id)) rank.set(u.id, 0);
  }

  // Group units by rank
  const rankGroups = new Map<number, Unit[]>();
  for (const u of unitList) {
    const r = rank.get(u.id) ?? 0;
    const arr = rankGroups.get(r) ?? [];
    arr.push(u);
    rankGroups.set(r, arr);
  }
  let sortedRanks = [...rankGroups.keys()].sort((a, b) => a - b);
  if (dir === "RL" || dir === "BT") sortedRanks = sortedRanks.reverse();

  // Compute coordinates
  const padOuter = 24;
  const rankGap = horizontal ? (edges.some((e) => e.label) ? 196 : 96) : 76;
  const siblingGap = horizontal ? 42 : 32;
  const unitBoxes = new Map<string, Box>();
  const nodeBoxes = new Map<string, Box>();

  let totalW = 0;
  let totalH = 0;

  if (horizontal) {
    const colWidths = sortedRanks.map((r) =>
      Math.max(...rankGroups.get(r)!.map((u) => u.w)),
    );
    const colHeights = sortedRanks.map((r) => {
      const list = rankGroups.get(r)!;
      return list.reduce(
        (s, u, idx) => s + u.h + (idx > 0 ? siblingGap : 0),
        0,
      );
    });
    const maxColH = Math.max(...colHeights, 100);
    let x = padOuter;
    sortedRanks.forEach((r, ci) => {
      const list = rankGroups.get(r)!;
      let y = padOuter + Math.max(0, (maxColH - colHeights[ci]) / 2);
      for (const u of list) {
        const bx = x + (colWidths[ci] - u.w) / 2;
        unitBoxes.set(u.id, { x: bx, y, w: u.w, h: u.h });
        y += u.h + siblingGap;
      }
      x += colWidths[ci] + rankGap;
    });
    totalW = x - rankGap + padOuter;
    totalH = maxColH + padOuter * 2;
  } else {
    const rowHeights = sortedRanks.map((r) =>
      Math.max(...rankGroups.get(r)!.map((u) => u.h)),
    );
    const rowWidths = sortedRanks.map((r) => {
      const list = rankGroups.get(r)!;
      return list.reduce(
        (s, u, idx) => s + u.w + (idx > 0 ? siblingGap : 0),
        0,
      );
    });
    const maxRowW = Math.max(...rowWidths, 200);
    let y = padOuter;
    sortedRanks.forEach((r, ri) => {
      const list = rankGroups.get(r)!;
      let x = padOuter + Math.max(0, (maxRowW - rowWidths[ri]) / 2);
      for (const u of list) {
        const by = y + (rowHeights[ri] - u.h) / 2;
        unitBoxes.set(u.id, { x, y: by, w: u.w, h: u.h });
        x += u.w + siblingGap;
      }
      y += rowHeights[ri] + rankGap;
    });
    totalW = maxRowW + padOuter * 2;
    totalH = y - rankGap + padOuter;
  }

  // Place nodes inside clusters and standalone nodes
  for (const [cid, cl] of clusters) {
    const box = unitBoxes.get(cid)!;
    let cy = box.y + clusterHeaderH + 14;
    for (const nid of cl.nodeIds) {
      const d = nodeDims.get(nid)!;
      nodeBoxes.set(nid, { x: box.x + clusterPadX, y: cy, w: d.w, h: d.h });
      cy += d.h + clusterNodeGap;
    }
  }
  for (const [nid, n] of nodes) {
    if (!n.cluster) {
      nodeBoxes.set(nid, unitBoxes.get(nid)!);
    }
  }

  const boxOf = (id: string): Box | undefined =>
    nodeBoxes.get(id) ?? unitBoxes.get(id);

  // Render SVG layers: clusters -> edges -> nodes -> edge labels
  const clusterSvg: string[] = [];
  for (const [cid, cl] of clusters) {
    const b = unitBoxes.get(cid)!;
    clusterSvg.push(
      `<g class="m-cluster-group">` +
        `<rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="12" class="m-cluster"/>` +
        `<path d="M ${(b.x + 12).toFixed(1)} ${b.y.toFixed(1)} H ${(b.x + b.w - 12).toFixed(1)} Q ${(b.x + b.w).toFixed(1)} ${b.y.toFixed(1)} ${(b.x + b.w).toFixed(1)} ${(b.y + 12).toFixed(1)} V ${(b.y + clusterHeaderH).toFixed(1)} H ${b.x.toFixed(1)} V ${(b.y + 12).toFixed(1)} Q ${b.x.toFixed(1)} ${b.y.toFixed(1)} ${(b.x + 12).toFixed(1)} ${b.y.toFixed(1)} Z" class="m-cluster-head"/>` +
        `<text x="${(b.x + 14).toFixed(1)}" y="${(b.y + 21.5).toFixed(1)}" font-size="12.5" class="m-cluster-title">${esc(cl.title)}</text>` +
        `</g>`,
    );
  }

  const nodeSvg: string[] = [];
  for (const [nid, n] of nodes) {
    const b = nodeBoxes.get(nid)!;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    let shapeEl = "";
    if (n.shape === "diamond") {
      shapeEl = `<polygon points="${cx.toFixed(1)},${b.y.toFixed(1)} ${(b.x + b.w).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(b.y + b.h).toFixed(1)} ${b.x.toFixed(1)},${cy.toFixed(1)}" class="m-node"/>`;
    } else if (n.shape === "circle") {
      const r = Math.max(b.w, b.h) / 2;
      shapeEl = `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(b.w / 2).toFixed(1)}" ry="${(r * 0.72).toFixed(1)}" class="m-node"/>`;
    } else if (n.shape === "stadium") {
      shapeEl = `<rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="${(b.h / 2).toFixed(1)}" class="m-node"/>`;
    } else if (n.shape === "cylinder") {
      const ry = 8;
      shapeEl =
        `<path d="M ${b.x.toFixed(1)} ${(b.y + ry).toFixed(1)} ` +
        `A ${(b.w / 2).toFixed(1)} ${ry} 0 0 1 ${(b.x + b.w).toFixed(1)} ${(b.y + ry).toFixed(1)} ` +
        `V ${(b.y + b.h - ry).toFixed(1)} ` +
        `A ${(b.w / 2).toFixed(1)} ${ry} 0 0 1 ${b.x.toFixed(1)} ${(b.y + b.h - ry).toFixed(1)} Z" class="m-node"/>` +
        `<ellipse cx="${cx.toFixed(1)}" cy="${(b.y + ry).toFixed(1)}" rx="${(b.w / 2).toFixed(1)}" ry="${ry}" class="m-node"/>`;
    } else {
      const rx = n.shape === "round" ? 14 : 8;
      shapeEl = `<rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="${rx}" class="m-node"/>`;
    }
    const textEl = renderMultilineText(
      cx,
      cy,
      nodeLines.get(nid)!,
      nodeFont,
      nodeLineH,
      "m-node-text",
    );
    nodeSvg.push(`<g>${shapeEl}${textEl}</g>`);
  }

  // Track parallel edge offsets & placed label boxes so labels never overlap
  const pairTotals = new Map<string, number>();
  for (const e of edges) {
    const k = [e.from, e.to].sort().join("::");
    pairTotals.set(k, (pairTotals.get(k) ?? 0) + 1);
  }
  const pairSeen = new Map<string, number>();
  const placedLabels: Box[] = [];
  const edgeSvg: string[] = [];
  const labelSvg: string[] = [];

  for (const e of edges) {
    const a = boxOf(e.from);
    const b = boxOf(e.to);
    if (!a || !b) continue;
    const pairKey = [e.from, e.to].sort().join("::");
    const totalForPair = pairTotals.get(pairKey) ?? 1;
    const idxForPair = pairSeen.get(pairKey) ?? 0;
    pairSeen.set(pairKey, idxForPair + 1);
    const offset =
      totalForPair <= 1
        ? 0
        : (idxForPair - (totalForPair - 1) / 2) * 58;

    const acx = a.x + a.w / 2;
    const acy = a.y + a.h / 2;
    const bcx = b.x + b.w / 2;
    const bcy = b.y + b.h / 2;
    const dx = bcx - acx;
    const dy = bcy - acy;

    let x1: number, y1: number, x2: number, y2: number;
    let pathD: string;
    let lx: number, ly: number;

    if (Math.abs(dx) >= Math.abs(dy) * 0.65) {
      const rightwards = dx >= 0;
      x1 = rightwards ? a.x + a.w : a.x;
      x2 = rightwards ? b.x : b.x + b.w;
      y1 = Math.max(a.y + 16, Math.min(a.y + a.h - 16, acy + offset * 0.55));
      y2 = Math.max(b.y + 16, Math.min(b.y + b.h - 16, bcy + offset * 0.55));
      const mx = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      // If a long horizontal edge passes over an intermediate top-level unit, bow cleanly above or below it
      const minX = Math.min(x1, x2) + 8;
      const maxX = Math.max(x1, x2) - 8;
      const fromUnit = unitOf(e.from);
      const toUnit = unitOf(e.to);
      const blockers = [...unitBoxes.entries()]
        .filter(
          ([uidKey, ub]) =>
            uidKey !== fromUnit &&
            uidKey !== toUnit &&
            ub.x < maxX &&
            ub.x + ub.w > minX &&
            midY >= ub.y - 26 &&
            midY <= ub.y + ub.h + 26,
        )
        .map(([, ub]) => ub);
      const blocked = blockers.length > 0;
      let goAboveBlocker = false;
      if (blocked) {
        const minTop = Math.min(...blockers.map((u) => u.y));
        const maxBot = Math.max(...blockers.map((u) => u.y + u.h));
        goAboveBlocker = acy <= (minTop + maxBot) / 2;
        const clearY = goAboveBlocker
          ? Math.max(padOuter + 14, minTop - 64 - Math.abs(offset) * 0.55)
          : Math.min(totalH - padOuter - 14, maxBot + 64 + Math.abs(offset) * 0.55);
        pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${mx.toFixed(1)} ${clearY.toFixed(1)}, ${mx.toFixed(1)} ${clearY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        lx = mx;
        ly = 0.125 * y1 + 0.75 * clearY + 0.125 * y2;
      } else {
        const bend = Math.min(Math.abs(x2 - x1) * 0.42, 72) * (rightwards ? 1 : -1);
        pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + bend).toFixed(1)} ${(y1 + offset * 0.35).toFixed(1)}, ${(x2 - bend).toFixed(1)} ${(y2 + offset * 0.35).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        lx = mx;
        ly = midY + offset * 0.25;
      }
      // Keep blocked-edge labels strictly clear of blocker boxes
      if (blocked) {
        const minTop = Math.min(...blockers.map((u) => u.y));
        const maxBot = Math.max(...blockers.map((u) => u.y + u.h));
        if (goAboveBlocker && ly > minTop - 26) ly = minTop - 26;
        if (!goAboveBlocker && ly < maxBot + 26) ly = maxBot + 26;
      }
    } else {
      const downwards = dy >= 0;
      x1 = Math.max(a.x + 16, Math.min(a.x + a.w - 16, acx + offset * 0.55));
      x2 = Math.max(b.x + 16, Math.min(b.x + b.w - 16, bcx + offset * 0.55));
      y1 = downwards ? a.y + a.h : a.y;
      y2 = downwards ? b.y : b.y + b.h;
      const bend = Math.min(Math.abs(y2 - y1) * 0.42, 56) * (downwards ? 1 : -1);
      pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + offset * 0.35).toFixed(1)} ${(y1 + bend).toFixed(1)}, ${(x2 + offset * 0.35).toFixed(1)} ${(y2 - bend).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      lx = (x1 + x2) / 2 + offset * 0.25;
      ly = (y1 + y2) / 2;
    }

    const cls =
      "m-edge" +
      (e.style === "dotted"
        ? " m-edge-dotted"
        : e.style === "thick"
          ? " m-edge-thick"
          : "");
    const mStart = e.arrowStart ? ` marker-start="url(#${uid}-start)"` : "";
    const mEnd = e.arrowEnd ? ` marker-end="url(#${uid}-end)"` : "";
    edgeSvg.push(`<path d="${pathD}" class="${cls}"${mStart}${mEnd}/>`);

    if (e.label) {
      const lFont = 11;
      const lLineH = 14.5;
      const lLines = wrapLines(splitLines(e.label), 178, lFont);
      const lw = Math.max(...lLines.map((l) => measureLinePx(l, lFont))) + 14;
      const lh = lLines.length * lLineH + 8;
      lx = Math.max(padOuter + lw / 2, Math.min(totalW - padOuter - lw / 2, lx));
      ly = Math.max(padOuter + lh / 2, Math.min(totalH - padOuter - lh / 2, ly));
      // De-overlap against previously placed edge labels and top-level cluster boxes
      for (let attempt = 0; attempt < 8; attempt++) {
        const hitLabel = placedLabels.find(
          (p) =>
            Math.abs(p.x - lx) < (p.w + lw) / 2 + 4 &&
            Math.abs(p.y - ly) < (p.h + lh) / 2 + 4,
        );
        if (hitLabel) {
          const above = ly <= hitLabel.y;
          const tryAbove = hitLabel.y - (hitLabel.h + lh) / 2 - 6;
          if (above && tryAbove >= padOuter + lh / 2) {
            ly = tryAbove;
          } else {
            ly = hitLabel.y + (hitLabel.h + lh) / 2 + 6;
          }
          continue;
        }
        const hitBox = [...unitBoxes.values()].find(
          (ub) =>
            lx + lw / 2 > ub.x + 2 &&
            lx - lw / 2 < ub.x + ub.w - 2 &&
            ly + lh / 2 > ub.y + 2 &&
            ly - lh / 2 < ub.y + ub.h - 2,
        );
        if (hitBox) {
          const tryAbove = hitBox.y - lh / 2 - 8;
          if (ly <= hitBox.y + hitBox.h / 2 && tryAbove >= padOuter + lh / 2) {
            ly = tryAbove;
          } else {
            ly = hitBox.y + hitBox.h + lh / 2 + 8;
          }
          continue;
        }
        break;
      }
      placedLabels.push({ x: lx, y: ly, w: lw, h: lh });
      labelSvg.push(
        `<g>` +
          `<rect x="${(lx - lw / 2).toFixed(1)}" y="${(ly - lh / 2).toFixed(1)}" width="${lw.toFixed(1)}" height="${lh.toFixed(1)}" rx="6" class="m-edge-label-bg"/>` +
          renderMultilineText(lx, ly, lLines, lFont, lLineH, "m-edge-label") +
          `</g>`,
      );
    }
  }

  const w = Math.ceil(totalW);
  const h = Math.ceil(totalH);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Mermaid flowchart">` +
    `<style>${SHARED_SVG_STYLE}</style>` +
    svgDefs(uid) +
    `<rect width="${w}" height="${h}" class="m-bg"/>` +
    clusterSvg.join("") +
    edgeSvg.join("") +
    nodeSvg.join("") +
    labelSvg.join("") +
    `</svg>`;
  return { svg, kind: "flowchart" };
}

// ---------------------------------------------------------------------------
// 2. State Diagram Renderer (stateDiagram / stateDiagram-v2)
// ---------------------------------------------------------------------------

type StateEdge = { from: string; to: string; label: string };

function renderStateDiagram(lines: string[], uid: string): MermaidRenderResult | null {
  if (!/^stateDiagram(?:-v2)?\s*$/i.test(lines[0])) return null;

  const states = new Map<string, { id: string; label: string; kind: "normal" | "start" | "end"; order: number }>();
  const edges: StateEdge[] = [];
  let order = 0;
  let startCount = 0;
  let endCount = 0;

  function ensureState(id: string, label?: string, kind: "normal" | "start" | "end" = "normal") {
    const existing = states.get(id);
    if (existing) {
      if (label && existing.label === existing.id) existing.label = label;
      return;
    }
    states.set(id, { id, label: label ?? id.replace(/_/g, " "), kind, order: order++ });
  }

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("%%") || /^direction\b/i.test(raw) || raw === "{" || raw === "}") continue;
    // state "Label" as Alias
    const aliasM = /^state\s+"([^"]+)"\s+as\s+([A-Za-z0-9_.-]+)\s*$/i.exec(raw);
    if (aliasM) {
      ensureState(aliasM[2], aliasM[1]);
      continue;
    }
    // Transition: tolerant of missing space around --> (e.g. Online_Ready -->Quarantined_Revoked: ...)
    const trM = /^(\[\*\]|[A-Za-z0-9_.\u4e00-\u9fff-]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_.\u4e00-\u9fff-]+)(?:\s*:\s*(.*))?$/.exec(raw);
    if (trM) {
      let from = trM[1];
      let to = trM[2];
      const label = (trM[3] ?? "").trim();
      if (from === "[*]") {
        from = `__start_${startCount++}`;
        ensureState(from, "", "start");
      } else {
        ensureState(from);
      }
      if (to === "[*]") {
        to = `__end_${endCount++}`;
        ensureState(to, "", "end");
      } else {
        ensureState(to);
      }
      edges.push({ from, to, label });
      continue;
    }
    // State description: StateA : description
    const descM = /^([A-Za-z0-9_.\u4e00-\u9fff-]+)\s*:\s*(.+)$/.exec(raw);
    if (descM) {
      ensureState(descM[1], `${descM[1]}\n${descM[2].trim()}`);
    }
  }

  if (states.size === 0) return null;

  // Assign vertical levels from start states (ignoring back-edges via BFS depth)
  const stateList = [...states.values()].sort((a, b) => a.order - b.order);
  const level = new Map<string, number>();
  const startIds = stateList
    .filter((s) => s.kind === "start")
    .map((s) => s.id);
  const roots = startIds.length ? startIds : [stateList[0].id];
  const q: string[] = [];
  for (const r of roots) {
    level.set(r, 0);
    q.push(r);
  }
  let qi = 0;
  while (qi < q.length) {
    const u = q[qi++];
    const lu = level.get(u) ?? 0;
    for (const e of edges) {
      if (e.from !== u) continue;
      if (!level.has(e.to)) {
        level.set(e.to, lu + 1);
        q.push(e.to);
      }
    }
  }
  for (const s of stateList) {
    if (!level.has(s.id)) level.set(s.id, stateList.indexOf(s));
  }
  // Ensure terminal end states sit at the very bottom
  const maxNonEnd = Math.max(
    0,
    ...stateList.filter((s) => s.kind !== "end").map((s) => level.get(s.id) ?? 0),
  );
  for (const s of stateList) {
    if (s.kind === "end") level.set(s.id, maxNonEnd + 1);
  }

  // Group by level
  const rows = new Map<number, typeof stateList>();
  for (const s of stateList) {
    const lv = level.get(s.id) ?? 0;
    const arr = rows.get(lv) ?? [];
    arr.push(s);
    rows.set(lv, arr);
  }
  const sortedLevels = [...rows.keys()].sort((a, b) => a - b);

  const font = 12.5;
  const lineH = 16.5;
  const dims = new Map<string, { w: number; h: number; lines: string[] }>();
  for (const s of stateList) {
    if (s.kind === "start" || s.kind === "end") {
      dims.set(s.id, { w: 22, h: 22, lines: [] });
    } else {
      const wrapped = wrapLines(splitLines(s.label), 240, font);
      const w = Math.max(128, ...wrapped.map((l) => measureLinePx(l, font) + 28));
      const h = Math.max(38, wrapped.length * lineH + 16);
      dims.set(s.id, { w, h, lines: wrapped });
    }
  }

  // Calculate layout with generous right lane for transition labels & back-edges
  const hasLabels = edges.some((e) => e.label);
  const labelLaneW = hasLabels ? 360 : 0;
  const backEdgeLaneW = edges.some((e) => (level.get(e.to) ?? 0) <= (level.get(e.from) ?? 0))
    ? 64
    : 0;
  const padX = 24 + backEdgeLaneW;
  const padY = 24;
  const rowGap = hasLabels ? 56 : 44;
  const colGap = 36;

  const rowWidths = sortedLevels.map((lv) =>
    rows
      .get(lv)!
      .reduce((sum, s, i) => sum + dims.get(s.id)!.w + (i > 0 ? colGap : 0), 0),
  );
  const coreW = Math.max(...rowWidths, 200);
  const boxes = new Map<string, Box>();

  let y = padY;
  sortedLevels.forEach((lv, ri) => {
    const list = rows.get(lv)!;
    const rowH = Math.max(...list.map((s) => dims.get(s.id)!.h));
    let x = padX + (coreW - rowWidths[ri]) / 2;
    for (const s of list) {
      const d = dims.get(s.id)!;
      boxes.set(s.id, {
        x,
        y: y + (rowH - d.h) / 2,
        w: d.w,
        h: d.h,
      });
      x += d.w + colGap;
    }
    y += rowH + rowGap;
  });

  const totalW = Math.ceil(padX + coreW + labelLaneW + 24);
  const totalH = Math.ceil(y - rowGap + padY);

  const edgeSvg: string[] = [];
  const labelSvg: string[] = [];
  const placedStateLabels: { y1: number; y2: number }[] = [];
  let backIdx = 0;

  for (const e of edges) {
    const a = boxes.get(e.from)!;
    const b = boxes.get(e.to)!;
    const la = level.get(e.from) ?? 0;
    const lb = level.get(e.to) ?? 0;
    const acx = a.x + a.w / 2;
    const acy = a.y + a.h / 2;
    const bcx = b.x + b.w / 2;
    const bcy = b.y + b.h / 2;

    let d: string;
    let lx: number;
    let ly: number;
    let labelAnchor: "start" | "middle" = "start";

    if (lb > la) {
      const x1 = acx;
      const y1 = a.y + a.h;
      const x2 = bcx;
      const y2 = b.y;
      if (lb - la === 1) {
        const my = (y1 + y2) / 2;
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${my.toFixed(1)}, ${x2.toFixed(1)} ${my.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        lx = Math.max(a.x + a.w, b.x + b.w) + 18;
        ly = my;
      } else {
        // Skip-level forward edge routed gently to the right of the nodes
        const laneX = padX + coreW + 18;
        d = `M ${(a.x + a.w).toFixed(1)} ${acy.toFixed(1)} C ${laneX.toFixed(1)} ${acy.toFixed(1)}, ${laneX.toFixed(1)} ${bcy.toFixed(1)}, ${(b.x + b.w).toFixed(1)} ${bcy.toFixed(1)}`;
        lx = laneX + 10;
        ly = (acy + bcy) / 2;
      }
    } else if (bcx > acx + 24) {
      // Back-edge upward into a right-column state: route directly into its bottom without crossing left nodes
      const x1 = a.x + a.w;
      const y1 = acy;
      const x2 = bcx;
      const y2 = b.y + b.h;
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x2.toFixed(1)} ${y1.toFixed(1)}, ${x2.toFixed(1)} ${(y2 + 34).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      lx = padX + coreW + 18;
      ly = (y1 + y2) / 2;
      labelAnchor = "start";
    } else {
      // Back-edge routed cleanly along the left lane
      const laneX = Math.max(16, padX - 24 - backIdx * 18);
      backIdx++;
      d = `M ${a.x.toFixed(1)} ${acy.toFixed(1)} C ${laneX.toFixed(1)} ${acy.toFixed(1)}, ${laneX.toFixed(1)} ${bcy.toFixed(1)}, ${b.x.toFixed(1)} ${bcy.toFixed(1)}`;
      lx = padX + coreW + 18;
      ly = (acy + bcy) / 2;
      labelAnchor = "start";
    }

    edgeSvg.push(`<path d="${d}" class="m-edge" marker-end="url(#${uid}-end)"/>`);
    if (e.label) {
      const lFont = 11;
      const lLineH = 14.5;
      const lLines = wrapLines(splitLines(e.label), Math.max(180, labelLaneW - 28), lFont);
      const lw = Math.max(...lLines.map((l) => measureLinePx(l, lFont))) + 14;
      const lh = lLines.length * lLineH + 6;
      const rx = labelAnchor === "start" ? Math.min(lx, totalW - lw - 12) : lx - lw / 2;
      let ry = Math.max(8, Math.min(totalH - lh - 8, ly - lh / 2));
      for (const prev of placedStateLabels) {
        if (ry < prev.y2 + 4 && ry + lh > prev.y1 - 4) {
          ry = prev.y2 + 5;
        }
      }
      placedStateLabels.push({ y1: ry, y2: ry + lh });
      labelSvg.push(
        `<g>` +
          `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${lw.toFixed(1)}" height="${lh.toFixed(1)}" rx="6" class="m-edge-label-bg"/>` +
          renderMultilineText(rx + 7, ry + lh / 2, lLines, lFont, lLineH, "m-edge-label", "start") +
          `</g>`,
      );
    }
  }

  const nodeSvg: string[] = [];
  for (const s of stateList) {
    const b = boxes.get(s.id)!;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    if (s.kind === "start") {
      nodeSvg.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="8" class="m-term-fill"/>`);
    } else if (s.kind === "end") {
      nodeSvg.push(
        `<g><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="10" class="m-term-ring"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" class="m-term-fill"/></g>`,
      );
    } else {
      nodeSvg.push(
        `<g>` +
          `<rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="10" class="m-node-state"/>` +
          renderMultilineText(cx, cy, dims.get(s.id)!.lines, font, lineH, "m-node-text") +
          `</g>`,
      );
    }
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" role="img" aria-label="Mermaid state diagram">` +
    `<style>${SHARED_SVG_STYLE}</style>` +
    svgDefs(uid) +
    `<rect width="${totalW}" height="${totalH}" class="m-bg"/>` +
    edgeSvg.join("") +
    nodeSvg.join("") +
    labelSvg.join("") +
    `</svg>`;
  return { svg, kind: "state" };
}

// ---------------------------------------------------------------------------
// 3. Sequence Diagram Renderer (sequenceDiagram)
// ---------------------------------------------------------------------------

function renderSequenceDiagram(lines: string[], uid: string): MermaidRenderResult | null {
  if (!/^sequenceDiagram\s*$/i.test(lines[0])) return null;

  const participants: { id: string; label: string }[] = [];
  const pIndex = new Map<string, number>();
  type SeqItem =
    | { kind: "msg"; from: string; to: string; label: string; dotted: boolean }
    | { kind: "note"; targets: string[]; text: string };
  const items: SeqItem[] = [];

  function ensureParticipant(id: string, label?: string) {
    const idx = pIndex.get(id);
    if (idx !== undefined) {
      if (label) participants[idx].label = label;
      return;
    }
    pIndex.set(id, participants.length);
    participants.push({ id, label: label || id });
  }

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("%%") || /^(?:autonumber|activate|deactivate|loop|alt|else|opt|par|and|end)\b/i.test(raw)) continue;
    const partM = /^(?:participant|actor)\s+([A-Za-z0-9_.\u4e00-\u9fff-]+)(?:\s+as\s+(.+))?$/i.exec(raw);
    if (partM) {
      ensureParticipant(partM[1], partM[2]?.trim());
      continue;
    }
    const noteM = /^Note\s+(?:over|left of|right of)\s+([^:]+):\s*(.+)$/i.exec(raw);
    if (noteM) {
      const targets = noteM[1].split(",").map((s) => s.trim()).filter(Boolean);
      for (const t of targets) ensureParticipant(t);
      items.push({ kind: "note", targets, text: noteM[2].trim() });
      continue;
    }
    const msgM = /^([A-Za-z0-9_.\u4e00-\u9fff-]+)\s*(--?>>?|--?x|--?\))\s*([A-Za-z0-9_.\u4e00-\u9fff-]+)\s*:\s*(.*)$/.exec(raw);
    if (msgM) {
      ensureParticipant(msgM[1]);
      ensureParticipant(msgM[3]);
      items.push({
        kind: "msg",
        from: msgM[1],
        to: msgM[3],
        dotted: msgM[2].startsWith("--"),
        label: msgM[4].trim(),
      });
    }
  }

  if (participants.length === 0 || items.length === 0) return null;

  const colW = Math.max(
    156,
    ...participants.map((p) => measureLinePx(p.label, 12.5) + 42),
  );
  const padX = 24;
  const topY = 20;
  const headH = 38;
  const stepH = 46;
  const centerX = (id: string) => padX + (pIndex.get(id) ?? 0) * colW + colW / 2;

  const bodyStartY = topY + headH + 24;
  const bodyEndY = bodyStartY + items.length * stepH + 10;
  const totalW = Math.ceil(padX * 2 + participants.length * colW);
  const totalH = Math.ceil(bodyEndY + headH + 24);

  const out: string[] = [];
  // Lifelines + top/bottom participant boxes
  for (const p of participants) {
    const cx = centerX(p.id);
    const bw = Math.min(colW - 18, Math.max(100, measureLinePx(p.label, 12.5) + 26));
    out.push(
      `<line x1="${cx.toFixed(1)}" y1="${(topY + headH).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${bodyEndY.toFixed(1)}" class="m-actor-line"/>`,
    );
    for (const y of [topY, bodyEndY]) {
      out.push(
        `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${headH}" rx="8" class="m-node"/>` +
          renderMultilineText(cx, y + headH / 2, [p.label], 12.5, 16, "m-node-text"),
      );
    }
  }

  // Messages and notes
  items.forEach((item, i) => {
    const y = bodyStartY + i * stepH + 14;
    if (item.kind === "note") {
      const xs = item.targets.map(centerX);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const linesW = wrapLines(splitLines(item.text), Math.max(150, maxX - minX + 110), 11.5);
      const nw = Math.max(maxX - minX + 70, ...linesW.map((l) => measureLinePx(l, 11.5) + 20));
      const nh = Math.max(28, linesW.length * 15 + 10);
      const nx = (minX + maxX) / 2 - nw / 2;
      out.push(
        `<rect x="${nx.toFixed(1)}" y="${(y - nh / 2).toFixed(1)}" width="${nw.toFixed(1)}" height="${nh.toFixed(1)}" rx="6" class="m-note"/>` +
          renderMultilineText(nx + nw / 2, y, linesW, 11.5, 15, "m-edge-label"),
      );
      return;
    }
    const x1 = centerX(item.from);
    const x2 = centerX(item.to);
    const cls = "m-edge" + (item.dotted ? " m-edge-dotted" : "");
    if (x1 === x2) {
      out.push(
        `<path d="M ${x1.toFixed(1)} ${y.toFixed(1)} H ${(x1 + 42).toFixed(1)} V ${(y + 18).toFixed(1)} H ${(x1 + 2).toFixed(1)}" class="${cls}" marker-end="url(#${uid}-end)"/>`,
      );
      if (item.label)
        out.push(
          renderMultilineText(x1 + 48, y + 8, [item.label], 11.5, 15, "m-edge-label", "start"),
        );
    } else {
      out.push(
        `<line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" class="${cls}" marker-end="url(#${uid}-end)"/>`,
      );
      if (item.label) {
        out.push(
          renderMultilineText((x1 + x2) / 2, y - 10, [item.label], 11.5, 15, "m-edge-label"),
        );
      }
    }
  });

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" role="img" aria-label="Mermaid sequence diagram">` +
    `<style>${SHARED_SVG_STYLE}</style>` +
    svgDefs(uid) +
    `<rect width="${totalW}" height="${totalH}" class="m-bg"/>` +
    out.join("") +
    `</svg>`;
  return { svg, kind: "sequence" };
}

let uidCounter = 0;

export function renderMermaidSvg(source: string): MermaidRenderResult | null {
  const lines = source
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("%%"));
  if (lines.length === 0) return null;
  const uid = "m" + ((++uidCounter) % 100000);
  try {
    if (/^(?:flowchart|graph)\b/i.test(lines[0])) return renderFlowchart(lines, uid);
    if (/^stateDiagram(?:-v2)?\b/i.test(lines[0])) return renderStateDiagram(lines, uid);
    if (/^sequenceDiagram\b/i.test(lines[0])) return renderSequenceDiagram(lines, uid);
    return null;
  } catch {
    return null;
  }
}
