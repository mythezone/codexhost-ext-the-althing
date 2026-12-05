import { translate, type Locale } from "../../shared/i18n.ts";
import {
  BRAINSTORM_BRANCH_IDS,
  BRAINSTORM_STAGES,
} from "../../shared/brainstorming.ts";
import type {
  Topic,
  SubAgenda,
  Contribution,
  ChairInterjection,
} from "./models.ts";

export function readInterjections(
  metadata: Record<string, unknown> | undefined,
  agendaId?: string,
  subAgendaId?: string,
): ChairInterjection[] {
  const host = metadata?.codexhost;
  if (!host || typeof host !== "object" || Array.isArray(host)) return [];
  const raw = (host as Record<string, unknown>).interjections;
  if (!Array.isArray(raw)) return [];
  const items: ChairInterjection[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.message !== "string" || !rec.message.trim()) continue;
    const entryAgenda =
      typeof rec.agendaId === "string" && rec.agendaId ? rec.agendaId : null;
    const entrySub =
      typeof rec.subAgendaId === "string" && rec.subAgendaId
        ? rec.subAgendaId
        : null;
    if (agendaId && entryAgenda && entryAgenda !== agendaId) continue;
    if (subAgendaId && entrySub && entrySub !== subAgendaId) continue;
    items.push({
      id: typeof rec.id === "string" ? rec.id : "",
      agendaId: entryAgenda,
      subAgendaId: entrySub,
      message: rec.message.trim(),
      createdAt: typeof rec.createdAt === "string" ? rec.createdAt : "",
    });
  }
  return items;
}

const definitions = [
  [
    "council-standard",
    "Standard Council",
    "Independent analysis, peer critique and synthesis.",
    ["opening", "critique", "synthesis_request"],
    "parallel",
  ],
  [
    "adversarial-debate",
    "Adversarial Debate",
    "Sequential claims, challenges and rebuttals.",
    ["opening", "critique", "rebuttal", "synthesis_request"],
    "sequential",
  ],
  [
    "rapid-panel",
    "Rapid Panel",
    "One independent response from each expert.",
    ["opening"],
    "parallel",
  ],
  [
    "brainstorming",
    "Brainstorming",
    "Facilitated diverge-then-converge workshop with optional creative branches, per-stage reports, and a final action blueprint.",
    ["opening", "critique", "synthesis_request"],
    "parallel",
  ],
] as const;
export const protocols = definitions.map(
  ([id, name, description, default_phases, execution_mode]) => ({
    id,
    name,
    description,
    default_phases,
    execution_mode,
    recommended_rounds: default_phases.length,
    schema_hints: {
      execution_mode,
      round_types: default_phases,
      ...(id === "brainstorming"
        ? {
            facilitator_led: true,
            stages: BRAINSTORM_STAGES.map((s) => s.id),
            optional_branches: BRAINSTORM_BRANCH_IDS,
          }
        : {}),
    },
  }),
);
export function capabilities(methods: string[]) {
  return {
    service: "the-althing",
    api_version: "1.4.0",
    protocol_version: "1.0",
    skills_distributed_by_server: false,
    public_base_url: "",
    auth: {
      read_requires_key: false,
      write_requires_key: false,
      header: "",
      alternative_header: "",
    },
    features: {
      live_sse: false,
      agenda_hierarchy: true,
      parallel_sub_agendas: true,
      peer_critique_rounds: true,
      summary_with_expandable_fulltext: true,
      agenda_reports: true,
      final_reports: true,
      standalone_html_reports: true,
      archive_export: true,
      archive_import: true,
      runtime_themes: false,
      plugin_registry: false,
      report_markdown_hints: true,
      paginated_topics: true,
      live_run_status: true,
      batch_body_fetch: true,
      mobile_convene: true,
      chair_interjection: true,
      brainstorming_workflow: true,
    },
    protocols,
    exporters: [
      ["archive-zip", "Portable Archive", "application/zip", "zip"],
      ["markdown-bundle", "Markdown Bundle", "application/zip", "zip"],
      ["standalone-html", "Standalone HTML", "text/html", "html"],
    ].map(([id, name, media_type, extension]) => ({
      id,
      name,
      media_type,
      extension,
    })),
    report_renderers: [
      { id: "authored-html", format: "html" },
      { id: "editorial-markdown", format: "markdown" },
    ],
    themes: ["editorial-paper", "cool-slate", "obsidian-night"].map((id) => ({
      id,
      name: id,
    })),
    methods: [...methods],
    endpoints: Object.fromEntries(
      methods.map((path) => [path, { method: "invoke", path }]),
    ),
  };
}
export function roundPrompt(
  t: Topic,
  s: SubAgenda,
  type: string,
  targets: Contribution[],
  locale: Locale = "en",
) {
  const l = (en: string, zh: string) => translate(locale, en, zh);
  const interjections = readInterjections(t.metadata, s.agenda_id, s.id);
  const isBrainstorm = t.protocol_id === "brainstorming";
  const parentAgenda = t.agendas.find((a) => a.id === s.agenda_id);
  const priorStageSummaries = isBrainstorm
    ? t.agendas
        .filter(
          (a) =>
            a.id !== s.agenda_id &&
            a.conclusion_summary.trim().length > 0 &&
            (a.order_index ?? 0) < (parentAgenda?.order_index ?? Infinity),
        )
        .map(
          (a) =>
            `${a.code || a.id} · ${a.title}\n${a.conclusion_summary}` +
            (a.conclusion_key_points.length
              ? "\n" + a.conclusion_key_points.map((p) => "- " + p).join("\n")
              : ""),
        )
    : [];
  const instruction = isBrainstorm
    ? type === "critique"
      ? l(
          'Brainstorming cross-pollination round ("Yes, and…" + constructive upgrade): cite peer contribution IDs, mash up at least two ideas into a stronger hybrid concept, elevate one promising spark with concrete mechanics, and flag one sharp blind spot or unstated assumption to fortify.',
          '头脑风暴交叉激荡轮（"Yes, and…" 建设性叠加与升级）：引用同伴发言 ID，将至少两个点子跨界组合成更强的新方案，为最具潜力的灵感补齐落地机制，并精准指出一个关键盲点或隐含假设。',
        )
      : type === "rebuttal"
        ? l(
            "Brainstorming refinement round: incorporate the cited mashups and blind-spot critiques to sharpen your strongest concept, clarify its differentiator, and note the highest-leverage next test.",
            "头脑风暴深化迭代轮：吸收上述叠加建议与盲点提醒，打磨你最具突破性的方案，明确差异化价值与最关键的验证步骤。",
          )
        : l(
            "Brainstorming facilitation round: follow the current stage objective and technique strictly. During discovery/ideation, defer premature rejection, push past obvious answers with anti-bias perspective shifts (user emotion, mechanics/tech, business leverage, contrarian edge cases), and name each distinct idea crisply. During convergence/blueprint stages, score trade-offs rigorously (Impact × Effort, Pre-Mortem failure modes, concrete MVP tests).",
            "头脑风暴共创轮：严格遵循当前阶段目标与创意技法。若处于问题界定/发散共创阶段，请坚持「先发散、不急于否决」，通过多维度切换（用户情绪、产品机制/技术、商业杠杆、逆向边界）突破惯性答案，并为每个独立创意给出清晰命名与核心亮点；若处于聚类收敛/压力测试阶段，请严格给出「影响力×投入度」权衡、事前验尸风险或可执行 MVP 验证方案。",
          )
    : type === "critique"
      ? l(
          "Identify the strongest supported claim, a consequential disagreement, and an observation that could resolve it. Cite the public contribution IDs.",
          "指出证据最充分的主张、一个重要分歧，以及能够澄清分歧的观察。引用公开发言的 ID。",
        )
      : type === "rebuttal"
        ? l(
            "Address the cited critique. State your revised conclusion, what evidence changed it, and what remains unresolved.",
            "回应引用的质询，说明修订后的结论、促使你改判的证据，以及未解决的问题。",
          )
        : l(
            "Give your independent public assessment, evidence for each finding, assumptions, and unresolved uncertainty.",
            "给出独立的公开评估，说明每项结论的证据、前提假设和尚存的不确定性。",
          );
  return [
    t.title,
    t.description,
    ...(isBrainstorm && parentAgenda
      ? [
          `${l("Current brainstorming stage:", "当前头脑风暴阶段：")} ${parentAgenda.code ? parentAgenda.code + " · " : ""}${parentAgenda.title}` +
            (parentAgenda.objective ? `\n${parentAgenda.objective}` : ""),
        ]
      : []),
    ...priorStageSummaries,
    s.title,
    s.prompt_framing,
    ...t.agendas
      .flatMap((a) => a.sub_agendas)
      .filter((dep) => s.depends_on.includes(dep.id))
      .map((dep) => dep.id + " / " + dep.synthesis_summary),
    ...(interjections.length
      ? [
          l("Chair guidance:", "主席会中补充指示：") +
            "\n" +
            interjections.map((item) => "- " + item.message).join("\n"),
        ]
      : []),
    instruction,
    ...targets.map(
      (c) => c.id + " / " + c.panelist_name + "\n" + c.full_content,
    ),
    isBrainstorm
      ? l(
          "Return public Markdown with a concise lead summary, 3–6 clearly named ideas or concrete findings as bullets (with hook, mechanism, or trade-off), and optional Stance tags: on the last line (e.g. moonshot, quick-win, contrarian, mashup).",
          "使用 Markdown，以简短导语开头，用列表列出 3–6 个清晰命名的创意或结构化结论（包含核心亮点、机制或权衡）。可在末行用 Stance tags: 标注标签（如 跃迁创意、速赢方案、逆向破局、跨界融合）。",
        )
      : l(
          "Return public Markdown with a concise lead, 3–5 principal findings as bullets, and optional Stance tags: on the last line.",
          "使用 Markdown，以简短摘要开头，用列表列出 3–5 项主要发现。可在末行用 Stance tags: 标注立场。",
        ),
  ]
    .filter(Boolean)
    .join("\n\n");
}
export function moderatorPrompt(kind: string, context: unknown) {
  const ctxObj =
    context && typeof context === "object"
      ? (context as Record<string, unknown>)
      : null;
  const isBrainstorm = ctxObj?.protocol === "brainstorming";
  const autoAssign =
    kind === "plan" && Boolean(ctxObj?.auto_assign_roles);
  const planBase = isBrainstorm
    ? "You are the Brainstorming Facilitator taking full end-to-end ownership of this workshop. Return only one JSON object, without commentary or a code fence. Write titles, objectives, and framing in the same language as the topic. Its agendas field is a non-empty array of exactly 4 sequential Stage agendas implementing a mature diverge-then-converge brainstorming workflow: (1) Stage 1: Problem Framing & HMW Discovery (1 sub-agenda with depends_on: [] to clarify context, target users, hidden constraints, success criteria, and sharp 'How Might We' questions); (2) Stage 2: Divergent Ideation & Branch Exploration (1 core generative ideation sub-agenda enforcing Yes-and rules and anti-bias perspective shifts with depends_on pointing to Stage 1, PLUS 1 dedicated parallel sub-agenda for EACH active divergent branch from brainstorm_branches — scamper, six-hats, analogical-cross, crazy-moonshots — also depending on Stage 1, with explicit technique instructions in prompt_framing); (3) Stage 3: Convergent Clustering & Priority Matrix (1 sub-agenda depending on ALL Stage 2 sub-agendas to cluster the idea pool, score on an Impact x Effort matrix, and define 2-3 contrasting candidate directions with trade-offs); (4) Stage 4: Stress-Testing & Action Blueprint (1 core Pre-Mortem & MVP Action Plan sub-agenda depending on Stage 3, PLUS dedicated sub-agendas for any active blueprint branch — reverse-premortem, rapid-validation — depending on Stage 3). Inspect context.brainstorm: if branch_mode is 'custom', activate the exact branches in context.brainstorm.branches (if empty, run the clean 4-stage core flow with no extra branch sub-agendas); if branch_mode is 'auto', select the 1-2 highest-leverage optional branches from context.brainstorm_branch_catalog that best fit this topic and build dedicated sub-agendas for them. Include a top-level selected_branches (string[] of activated branch IDs) in your JSON. Each agenda has title (non-empty string), objective (string), and sub_agendas (array). Each sub-agenda has title (non-empty string), prompt_framing (string), execution_mode (parallel or sequential), and depends_on (string[] of other sub-agenda IDs in this topic). You may give agendas and sub-agendas short local string IDs in id (the server automatically guarantees global uniqueness and remaps depends_on links)."
    : "Return only one JSON object, without commentary or a code fence. Write titles, objectives, and framing in the same language as the topic. Its agendas field is a non-empty array of objects. Each agenda has a title (non-empty string), objective (string) and sub_agendas (array). Each sub-agenda has a title (non-empty string), prompt_framing (string) and execution_mode (parallel or sequential). You may give agendas and sub-agendas short local string IDs in id (the server automatically guarantees global uniqueness and remaps depends_on links). Set depends_on only on sub-agendas, to a string[] of other sub-agenda IDs in this topic.";
  const planExtra = autoAssign
    ? " You may also include optional subtitle (concise framing string), domain_tags (up to 4 concise strings), and panelist_roles (array of { id, role } matching the existing roster IDs to tailor each seat's creative/research role to this specific topic without changing seat count or harnesses)."
    : "";
  const instructions: Record<string, string> = isBrainstorm
    ? {
        synthesis:
          "As Brainstorming Facilitator, synthesize this sub-agenda in Markdown: preserve all standout and wild ideas in named clusters, highlight the best cross-pollination mashups, note key tensions or assumptions surfaced, and state concrete handoff inputs for the next brainstorming stage. Cite response IDs inline.",
        agenda_conclusion:
          "As Brainstorming Facilitator, produce the Stage Summary & Stage Report payload for this brainstorming stage. Return only one JSON object, without commentary or a code fence. Use conclusion_summary (a rich non-empty stage summary covering the stage's deliverable — HMW framing, idea clusters & branch sparks, Impact x Effort priority tiers & 2-3 directions, or Pre-Mortem & MVP plan), conclusion_key_points (string[] of concrete stage outputs and top ideas/decisions with inline response IDs), and open_disagreements (string[] of unresolved creative tensions, high-risk assumptions, or notable moonshot/parking-lot ideas to keep visible). Each array item must be a plain string, never a nested object. Use [] when there are no items.",
        report:
          "As Brainstorming Facilitator, write the Final Master Brainstorming Report in standalone GitHub-Flavored Markdown (without wrapping the entire report in a code fence or raw HTML). Structure it cleanly with standard headings and GFM tables covering: (1) Executive Summary & Recommended Direction, (2) Problem Framing & Key HMW Questions (linking Stage 1), (3) Curated Idea Bank, Concept Clusters & Active Creative Branch Highlights (linking Stage 2, preserving wild/moonshot ideas in a Parking Lot subsection so bold sparks are not lost), (4) Impact x Effort Priority Matrix (GFM table) and 2-3 Contrasting Candidate Approaches with Trade-offs & Facilitator Recommendation (linking Stage 3), and (5) Pre-Mortem Failure Modes, Guardrails, Validation Experiments & Concrete Next-Step Action Blueprint (linking Stage 4). Attribute key sparks and decisions to public response IDs.",
        plan: planBase + planExtra,
      }
    : {
        synthesis:
          "Synthesize the evidence, consensus, minority positions and remaining uncertainty in Markdown.",
        agenda_conclusion:
          "Return only one JSON object, without commentary or a code fence. Use conclusion_summary (a non-empty string), conclusion_key_points (string[]) and open_disagreements (string[]). Each array item must be a plain string, never a nested object. Include response IDs inline in those strings. Use [] when there are no items.",
        report:
          "Write a standalone GitHub-Flavored Markdown report using standard heading hierarchy and GFM tables (without wrapping the entire report in a code fence or raw HTML) covering methods, evidence, implications, and uncertainty. Link each relevant agenda conclusion.",
        plan: planBase + planExtra,
      };
  return [
    instructions[kind],
    ...(kind === "plan"
      ? []
      : [
          "Attribute claims to public response IDs. Identify the roster and all failed or omitted slots.",
        ]),
    JSON.stringify(context),
  ].join("\n\n");
}
