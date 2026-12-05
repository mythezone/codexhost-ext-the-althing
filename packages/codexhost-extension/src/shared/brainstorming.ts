export type BrainstormStageId =
  | "framing"
  | "ideation"
  | "convergence"
  | "blueprint";

export type BrainstormBranchId =
  | "scamper"
  | "six-hats"
  | "reverse-premortem"
  | "analogical-cross"
  | "crazy-moonshots"
  | "rapid-validation";

export type BrainstormBranchMode = "auto" | "custom";

export type BrainstormConfig = {
  branch_mode: BrainstormBranchMode;
  branches: BrainstormBranchId[];
  selected_branches?: BrainstormBranchId[];
};

export type BrainstormStageSpec = {
  id: BrainstormStageId;
  order: number;
  titleEn: string;
  titleZh: string;
  summaryEn: string;
  summaryZh: string;
  deliverableEn: string;
  deliverableZh: string;
};

export type BrainstormBranchSpec = {
  id: BrainstormBranchId;
  stage: "ideation" | "blueprint";
  nameEn: string;
  nameZh: string;
  shortEn: string;
  shortZh: string;
  summaryEn: string;
  summaryZh: string;
  guide: string;
};

export const BRAINSTORM_STAGES: readonly BrainstormStageSpec[] = [
  {
    id: "framing",
    order: 1,
    titleEn: "Stage 1 · Framing & HMW Discovery",
    titleZh: "阶段 1 · 问题界定与 HMW 拆解",
    summaryEn:
      "Reframe the raw brief into How Might We questions, target users, hidden constraints, and success criteria.",
    summaryZh:
      "将原始主题重述为清晰的 HMW（我们如何才能…）触发问句、核心场景、隐性约束与成功标准。",
    deliverableEn: "Problem Framing & HMW Report",
    deliverableZh: "问题界定与 HMW 阶段报告",
  },
  {
    id: "ideation",
    order: 2,
    titleEn: "Stage 2 · Divergent Ideation & Mashup",
    titleZh: "阶段 2 · 发散共创与灵感碰撞",
    summaryEn:
      "Generate high-volume, cross-domain ideas under Yes-and rules and anti-bias perspective shifts, plus active creative branches.",
    summaryZh:
      "坚持先发散后评判（Yes, and…）与防思维定势多维切换，高密度产出创意并执行选定的创意分支。",
    deliverableEn: "Idea Pool & Concept Clusters Report",
    deliverableZh: "创意池与灵感聚类阶段报告",
  },
  {
    id: "convergence",
    order: 3,
    titleEn: "Stage 3 · Clustering & Priority Matrix",
    titleZh: "阶段 3 · 聚类收敛与优先级矩阵",
    summaryEn:
      "Group concepts into affinity clusters, evaluate with an Impact × Effort matrix, and formulate 2–3 contrasting candidate directions.",
    summaryZh:
      "对创意池做亲和聚类，用「影响力 × 投入度」矩阵筛选，并收敛出 2–3 条差异化候选路线及权衡对比。",
    deliverableEn: "Priority Matrix & Candidate Directions Report",
    deliverableZh: "优先级矩阵与候选路线阶段报告",
  },
  {
    id: "blueprint",
    order: 4,
    titleEn: "Stage 4 · Stress-Testing & Action Blueprint",
    titleZh: "阶段 4 · 压力测试与行动蓝图",
    summaryEn:
      "Run Pre-Mortem risk proofing, design MVP validation experiments, and produce an actionable roadmap.",
    summaryZh:
      "对头部方案进行事前验尸与可行性压测，明确 MVP 范围、验证实验与下一阶段落地路线图。",
    deliverableEn: "Stress-Test & Action Plan Report",
    deliverableZh: "压测与落地蓝图阶段报告",
  },
] as const;

export const BRAINSTORM_BRANCHES: readonly BrainstormBranchSpec[] = [
  {
    id: "scamper",
    stage: "ideation",
    nameEn: "SCAMPER Transformation",
    nameZh: "SCAMPER 创意变形",
    shortEn: "SCAMPER",
    shortZh: "SCAMPER",
    summaryEn:
      "Systematically Substitute, Combine, Adapt, Modify, Put to another use, Eliminate, and Reverse existing patterns.",
    summaryZh:
      "按替代、合并、改造、调整、另作他用、消除、逆转 7 个维度系统变形，跳出惯性设计。",
    guide:
      "Apply all 7 SCAMPER lenses (Substitute, Combine, Adapt, Modify/Magnify, Put to another use, Eliminate, Reverse/Rearrange) to produce distinct concrete transformations rather than incremental tweaks.",
  },
  {
    id: "six-hats",
    stage: "ideation",
    nameEn: "Six Thinking Hats",
    nameZh: "六顶思考帽",
    shortEn: "Six Hats",
    shortZh: "六顶思考帽",
    summaryEn:
      "Parallel thinking across Facts (White), Intuition (Red), Caution (Black), Value (Yellow), Creativity (Green), and Meta-Control (Blue).",
    summaryZh:
      "分角色并行覆盖事实(白)、直觉(红)、风险(黑)、价值(黄)、创意(绿)与统筹(蓝)，避免无效争论。",
    guide:
      "Assign or rotate de Bono's Six Thinking Hats (White=facts/data, Red=gut/emotion, Black=caution/flaws, Yellow=optimistic value, Green=wild alternatives, Blue=meta-framing) so every angle is explored in parallel without premature criticism.",
  },
  {
    id: "reverse-premortem",
    stage: "blueprint",
    nameEn: "Reverse Brainstorming & Pre-Mortem",
    nameZh: "逆向破局与事前验尸",
    shortEn: "Reverse & Pre-Mortem",
    shortZh: "逆向与验尸",
    summaryEn:
      "Ask how to guarantee failure, invert every failure mode into breakthrough ideas, and build pre-launch guardrails.",
    summaryZh:
      "先假设项目彻底失败或反向思考「如何把事情做砸」，再将致命缺陷反转为破局创意与防线。",
    guide:
      "Assume the top direction failed catastrophically 6 months after launch. List concrete failure modes (technical, adoption, operational, incentive), invert each failure into a breakthrough idea or design guardrail, and define early-warning tripwires.",
  },
  {
    id: "analogical-cross",
    stage: "ideation",
    nameEn: "Cross-Domain Analogy & First Principles",
    nameZh: "跨界类比与第一性原理",
    shortEn: "Analogy & 1st Principles",
    shortZh: "跨界类比",
    summaryEn:
      "Deconstruct assumptions to first principles and transplant winning mechanics from unrelated domains.",
    summaryZh:
      "拆解隐含假设回归第一性原理，从游戏、航空、生物、开源社区等无关领域移植成熟机制。",
    guide:
      "First list and challenge 3–5 unstated industry assumptions (first principles), then borrow concrete mechanisms from at least 3 unrelated domains (e.g. games, aviation safety, biology, hospitality, open-source ecosystems) and map them back to the topic.",
  },
  {
    id: "crazy-moonshots",
    stage: "ideation",
    nameEn: "10x Moonshots & Extreme Constraints",
    nameZh: "十倍跃迁与极端约束",
    shortEn: "10x Moonshots",
    shortZh: "十倍跃迁",
    summaryEn:
      "Force extreme constraint flips (zero budget, 10-second UX, 100x scale, zero human ops) to spark non-obvious leaps.",
    summaryZh:
      "施加极端约束翻转（零预算、10 秒完成、百倍规模、无人值守），逼出非线性跃迁方案。",
    guide:
      "Generate non-incremental 10x concepts by applying extreme constraint flips: (1) What if this had to work in 10 seconds with zero setup? (2) What if scale were 100x with zero human ops? (3) What if budget were near-zero? Extract practical sparks from each wild concept.",
  },
  {
    id: "rapid-validation",
    stage: "blueprint",
    nameEn: "Prototype & 48h Validation Sprint",
    nameZh: "原型验证与 48h 实验",
    shortEn: "Validation Sprint",
    shortZh: "快速验证",
    summaryEn:
      "Turn top candidates into 48-hour smoke tests, fake-door prototypes, quantitative success thresholds, and kill criteria.",
    summaryZh:
      "把头部候选方案拆解为 48 小时最小验证原型、关键指标阈值与继续/终止（Go/No-Go）判据。",
    guide:
      "For each top candidate direction, design a concrete 48-hour minimum viable test or prototype (smoke test, concierge MVP, or technical spike), specifying hypothesis, exact test setup, quantitative success threshold, and explicit kill/pivot criteria.",
  },
] as const;

export const BRAINSTORM_BRANCH_IDS: readonly BrainstormBranchId[] =
  BRAINSTORM_BRANCHES.map((b) => b.id);

const branchSet = new Set<string>(BRAINSTORM_BRANCH_IDS);

export function isBrainstormBranchId(
  value: unknown,
): value is BrainstormBranchId {
  return typeof value === "string" && branchSet.has(value);
}

export function normalizeBrainstormBranches(
  values: unknown,
): BrainstormBranchId[] {
  if (!Array.isArray(values)) return [];
  const out: BrainstormBranchId[] = [];
  const seen = new Set<BrainstormBranchId>();
  for (const item of values) {
    if (isBrainstormBranchId(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

const branchPatterns: readonly [BrainstormBranchId, RegExp][] = [
  ["scamper", /\bscamper\b|奔驰法|奔馳法|创意变形|創意變形/i],
  [
    "six-hats",
    /\bsix[\s-]*(?:thinking[\s-]*)?hats?\b|六顶思考帽|六頂思考帽|6顶思考帽|シックスハット|6가지\s*사고\s*모자/i,
  ],
  [
    "reverse-premortem",
    /\b(?:pre[\s-]*mortem|reverse\s+brainstorm(?:ing)?)\b|事前验尸|事前驗屍|逆向头脑风暴|逆向脑暴|逆向破局/i,
  ],
  [
    "analogical-cross",
    /\b(?:first[\s-]*principles?|analog(?:y|ical)|cross[\s-]*domain)\b|第一性原理|跨界类比|跨界類比/i,
  ],
  [
    "crazy-moonshots",
    /\b(?:moonshots?|10x|crazy[\s-]*8s?|extreme\s+constraints?)\b|十倍跃迁|十倍躍遷|极端约束|極端約束|疯狂八分钟/i,
  ],
  [
    "rapid-validation",
    /\b(?:smoke[\s-]*test|validation\s+sprint|rapid\s+prototyp(?:e|ing)|48h)\b|原型验证|原型驗證|快速验证|最小验证/i,
  ],
];

export function detectBrainstormBranches(prompt: string): BrainstormBranchId[] {
  if (!prompt.trim()) return [];
  const hits: BrainstormBranchId[] = [];
  for (const [id, rx] of branchPatterns) {
    if (rx.test(prompt)) hits.push(id);
  }
  return hits;
}

export function readBrainstormConfig(
  metadata: Record<string, unknown> | undefined,
): BrainstormConfig | null {
  const host = metadata?.codexhost;
  if (!host || typeof host !== "object" || Array.isArray(host)) return null;
  const raw = (host as Record<string, unknown>).brainstorm;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const branches = normalizeBrainstormBranches(rec.branches);
  const selected = normalizeBrainstormBranches(rec.selected_branches);
  const branch_mode: BrainstormBranchMode =
    rec.branch_mode === "custom" || (rec.branch_mode !== "auto" && branches.length > 0)
      ? "custom"
      : "auto";
  return {
    branch_mode,
    branches,
    ...(selected.length ? { selected_branches: selected } : {}),
  };
}
