import { resolveLocale, translate, type Locale } from "../shared/i18n.ts";
import { sameAssignment } from "../shared/agents.ts";
import path from "node:path";
import { z } from "zod";
import { Lexer, type Token } from "marked";
import {
  CodexHostBridge,
  HostError,
  modelRef,
  type Model,
  type ThreadSnapshot,
} from "./codexhost-bridge.ts";
import { Store } from "./storage.ts";
import {
  Council,
  hydrate,
  input,
  validateDependencies,
  meanPercent,
  type StoredTopic,
} from "./domain/council.ts";
import {
  uid,
  now,
  id,
  roundType,
  contributionKind,
  type ChairInterjection,
  type Json,
} from "./domain/models.ts";
import {
  roundPrompt,
  moderatorPrompt,
  readInterjections,
} from "./domain/protocols.ts";

const config = z.object({
  harnessId: z.string().min(1).default("codex"),
  model: z.union([modelRef, z.string()]).nullable().default(null),
  thinking: z.string().default(""),
  threadId: z.string().nullable().default(null),
});
type Config = z.infer<typeof config>;
export type RunKind =
  | "panelist"
  | "synthesis"
  | "agenda_conclusion"
  | "report"
  | "plan";
export type Run = {
  id: string;
  kind: RunKind;
  topicId: string;
  agendaId?: string;
  subAgendaId?: string;
  dispatchId?: string;
  locale?: Locale;
  panelistId?: string;
  attribution?: {
    panelist_name: string;
    role: string;
    provider: string;
    model: string;
    reasoning_effort: string;
    subscription: string;
  };
  threadId: string | null;
  harnessId: string;
  model: Model | null;
  thinking: string;
  roundNumber?: number;
  roundType?: z.infer<typeof roundType>;
  contributionKind?: z.infer<typeof contributionKind>;
  targetContributionIds?: string[];
  status: "queued" | "running" | "completed" | "cancelled" | "failed";
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  progressText?: string;
  contributionId?: string;
  reportId?: string;
  error?: string;
  retryOf?: string;
  turnId?: string;
  previousTurnId?: string;
  continuing?: boolean;
  cancelRequested?: boolean;
  publishReport?: boolean;
  completeTopic?: boolean;
  task?: string;
  refs?: string[];
};
export type MobileRunStatus = {
  runId: string;
  topicId: string;
  kind: RunKind;
  panelistId: string;
  panelistName: string;
  harnessId: string;
  threadId: string | null;
  roundNumber: number;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  startedAt: string;
  elapsedMs: number;
  stepSummary?: string;
  agendaId?: string;
  subAgendaId?: string;
  contributionId?: string;
  reportId?: string;
  error?: string;
};
type State = {
  project_cwd: string;
  project_label: string;
  panelist_threads: Record<string, Config>;
  moderator_config?: Config;
  council_thread_id?: string | null;
  auto_dispatch?: boolean;
  auto_assign_roles?: boolean;
  interjections?: ChairInterjection[];
  runs: Run[];
};
function buildStepSummary(tree: StoredTopic, r: Run, locale: Locale): string {
  const l = (en: string, zh: string) => translate(locale, en, zh);
  if (r.status === "failed") return r.error?.trim() || l("Failed", "执行失败");
  if (r.status === "cancelled")
    return r.error?.trim() || l("Cancelled", "已取消");
  if (live(r) && r.progressText?.trim()) return r.progressText.trim();
  const agenda = r.agendaId
    ? tree.agendas.find((a) => a.id === r.agendaId)
    : undefined;
  const sub = r.subAgendaId
    ? tree.agendas
        .flatMap((a) => a.sub_agendas)
        .find((s) => s.id === r.subAgendaId)
    : undefined;
  const scope = sub?.code || sub?.title || agenda?.code || agenda?.title || "";
  let base: string;
  if (r.kind === "panelist") {
    if (r.roundType === "critique")
      base = l("Peer critique", "正在交叉质询") + (scope ? " " + scope : "");
    else if (r.roundType === "rebuttal")
      base = l("Rebuttal", "正在反驳回应") + (scope ? " " + scope : "");
    else if (r.roundType === "synthesis_request")
      base = l("Synthesis input", "正在补充综述") + (scope ? " " + scope : "");
    else
      base =
        l("Opening statement", "正在首轮立论") + (scope ? " " + scope : "");
  } else if (r.kind === "plan") {
    base = l("Planning council agendas", "正在规划议程");
  } else if (r.kind === "synthesis") {
    base = l("Synthesizing", "正在综述") + (scope ? " " + scope : "");
  } else if (r.kind === "agenda_conclusion") {
    base = l("Concluding agenda", "正在总结议程") + (scope ? " " + scope : "");
  } else {
    base = l("Generating final report", "正在撰写最终报告");
  }
  if (r.status === "queued") return l("Queued · ", "排队中 · ") + base;
  if (r.status === "completed") return l("Completed · ", "已完成 · ") + base;
  return base;
}
export function toMobileRunStatus(
  tree: StoredTopic,
  r: Run,
  locale?: Locale,
  nowMs = Date.now(),
): MobileRunStatus {
  const effectiveLocale = locale ?? r.locale ?? "en";
  const panelist = r.panelistId
    ? tree.panelists.find((p) => p.id === r.panelistId)
    : undefined;
  const panelistId = r.panelistId ?? "moderator";
  const panelistName =
    r.attribution?.panelist_name ||
    panelist?.name ||
    (r.kind === "panelist"
      ? panelistId
      : tree.moderator.name || translate(effectiveLocale, "Moderator", "主持人"));
  const startMs = Date.parse(r.startedAt);
  const endMs = r.finishedAt ? Date.parse(r.finishedAt) : nowMs;
  const elapsedMs =
    Number.isFinite(startMs) && Number.isFinite(endMs)
      ? Math.max(0, Math.round(endMs - startMs))
      : 0;
  const stepSummary = buildStepSummary(tree, r, effectiveLocale);
  return {
    runId: r.id,
    topicId: r.topicId,
    kind: r.kind,
    panelistId,
    panelistName,
    harnessId: r.harnessId,
    threadId: r.threadId ?? null,
    roundNumber: r.roundNumber ?? 0,
    status: r.status,
    startedAt: r.startedAt,
    elapsedMs,
    ...(stepSummary ? { stepSummary } : {}),
    ...(r.agendaId ? { agendaId: r.agendaId } : {}),
    ...(r.subAgendaId ? { subAgendaId: r.subAgendaId } : {}),
    ...(r.contributionId ? { contributionId: r.contributionId } : {}),
    ...(r.reportId ? { reportId: r.reportId } : {}),
    ...(r.error ? { error: r.error } : {}),
  };
}
function unwrapMarkdownFence(text: string): string {
  const match = /^```(?:markdown|md)[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(
    text.trim(),
  );
  return match ? match[1].trim() : text;
}
function hasDiscussions(t: StoredTopic) {
  return t.agendas.some((a) =>
    a.sub_agendas.some(
      (s) => s.dispatches.length > 0 || s.contributions.length > 0,
    ),
  );
}
function state(t: StoredTopic): State {
  const raw = input(t.metadata.codexhost ?? {});
  const s = {
    ...raw,
    project_cwd: String(raw.project_cwd ?? ""),
    project_label: String(raw.project_label ?? ""),
    panelist_threads: Object.assign(
      Object.create(null),
      raw.panelist_threads ?? {},
    ),
    runs: raw.runs ?? [],
  } as State;
  t.metadata.codexhost = s as unknown as Json;
  return s;
}
const live = (r: Run) => r.status === "queued" || r.status === "running";
const completedStatus = (s: string) => s === "completed" || s === "idle";
const interrupted = (s: string) =>
  ["cancelled", "canceled", "interrupted"].includes(s);
const update = (c: Council, r: Run, fields: Partial<Run>) => {
  Object.assign(r, fields, { updatedAt: now() });
  c.emit("run.updated", r.id);
};
function structured(
  text: string,
  field: string,
): Record<string, unknown> | undefined {
  function candidate(source: string) {
    try {
      const value = JSON.parse(source);
      if (
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.hasOwn(value, field)
      )
        return value as Record<string, unknown>;
    } catch {
      // Explanatory prose and examples can contain braces as well.
    }
  }
  for (const fence of text.matchAll(
    /^ {0,3}`{3}json[ \t]*\r?\n([\s\S]*?)^ {0,3}`{3}[ \t]*\r?$/gim,
  )) {
    const value = candidate(fence[1]);
    if (value) return value;
  }
  let depth = 0,
    start = 0,
    quoted = false;
  for (let i = text.indexOf("{"); i >= 0 && i < text.length; i++) {
    const ch = text[i];
    if (quoted && ch === "\\") i++;
    else if (depth && ch === '"') quoted = !quoted;
    else if (!quoted && ch === "{") {
      if (!depth) start = i;
      depth++;
    } else if (!quoted && depth && ch === "}" && --depth === 0) {
      const value = candidate(text.slice(start, i + 1));
      if (value) return value;
    }
  }
}

const contentFields = [
  "title",
  "topic",
  "point",
  "summary",
  "claim",
  "description",
  "detail",
  "text",
  "positions",
  "evidence",
];
function readable(value: unknown): string {
  if (value == null) return "";
  if (typeof value !== "object") return String(value).trim();
  if (Array.isArray(value))
    return value.map(readable).filter(Boolean).join("；");
  const entries = Object.entries(value);
  const fields = new Map(entries);
  return [
    ...contentFields.map((key) => readable(fields.get(key))),
    ...entries
      .filter(([key]) => !contentFields.includes(key))
      .map(([key, item]) => {
        const description = readable(item);
        return description && key + ": " + description;
      }),
  ]
    .filter(Boolean)
    .join("；");
}
function strings(value: unknown) {
  return (Array.isArray(value) ? value : [value]).map(readable).filter(Boolean);
}

function metadataLine(line: string) {
  const plain = line.replace(/[`*]/g, "").trim();
  if (plain.length > 240) return false;
  return plain
    .split(/\s*[·•|｜]\s*/u)
    .every(
      (part) =>
        /^(?:(?:日期|生成日期|date)\s*[:：]?\s*)?\d{4}\s*(?:[-/.年])\s*\d{1,2}\s*(?:[-/.月])\s*\d{1,2}\s*日?$/i.test(
          part,
        ) ||
        /^(?:(?:协议|讨论协议|protocol)\s*[:：]?\s*)?(?:rapid-panel|adversarial-debate|council-standard)$/i.test(
          part,
        ) ||
        /^(?:主题|议题|话题|topic)[\s_-]*ID\s*[:：]?\s*[\w.-]+$/i.test(part),
    );
}
function onlyLink(token: Token): boolean {
  if (token.type === "link" || token.type === "br") return true;
  if (token.type === "em" || token.type === "strong")
    return token.tokens?.every(onlyLink) ?? false;
  return token.type === "text" && !token.text.trim();
}
function extract(
  text: string,
  kind: "panelist" | "agenda_conclusion" | "report",
) {
  const agenda = kind === "agenda_conclusion";
  const field = agenda ? "conclusion_summary" : "summary";
  // A Markdown report can quote JSON evidence with its own summary field.
  const obj =
    kind === "report" && /^ {0,3}#{1,6}[ \t]+/m.test(text)
      ? undefined
      : structured(text, field);
  if (obj) {
    const points = strings(agenda ? obj.conclusion_key_points : obj.key_points);
    return {
      summary: readable(obj[field]) || points[0] || "",
      key_points: agenda ? points : points.slice(0, 5),
      stance_tags: strings(obj.stance_tags),
      open_disagreements: strings(obj.open_disagreements),
    };
  }

  const prose: string[] = [],
    bullets: string[] = [],
    findings: string[] = [],
    disagreements: string[] = [];
  let section = "",
    summary = "",
    tags: string[] = [];
  function collect(tokens: Token[], list = false) {
    for (const token of tokens) {
      if (token.type === "heading") {
        section = token.text.toLowerCase();
      } else if (token.type === "blockquote") collect(token.tokens ?? [], list);
      else if (token.type === "list") {
        for (const item of token.items) collect(item.tokens, true);
      } else if (token.type === "paragraph" || token.type === "text") {
        const lines = (token.text as string)
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => {
            const stance =
              /^(?:\*\*)?(?:stance tags|立场标签)(?:\*\*)?\s*[:：](?:\*\*)?\s*/i.exec(
                line,
              );
            if (stance) {
              tags = line
                .slice(stance[0].length)
                .split(/[,，]/)
                .map((s) => s.trim())
                .filter(Boolean);
              return false;
            }
            if (
              !line ||
              line.startsWith("|") ||
              /^<a\s+(?:id|name)\s*=\s*(?:"[^"]*"|'[^']*')\s*>\s*<\/a>$/i.test(
                line,
              ) ||
              metadataLine(line) ||
              /^(?:目录|table of contents|contents)[:：]?$/i.test(
                line.replace(/[\*_]/g, ""),
              )
            )
              return false;
            return !Lexer.lexInline(line).every(onlyLink);
          });
        const line = lines.join(" ");
        if (!line) continue;
        if (
          /未决分歧|尚存分歧|open disagreements|unresolved disagreements/i.test(
            section,
          )
        ) {
          disagreements.push(line);
          continue;
        }
        if (
          /结论|主要发现|核心要点|关键要点|\b(?:findings|takeaways|conclusions|key points)\b/i.test(
            section,
          ) &&
          !/摘要/.test(section)
        )
          findings.push(line);
        if (list) bullets.push(line);
        else {
          prose.push(line);
          if (!summary && /摘要|summary|abstract/i.test(section))
            summary = line;
        }
      }
    }
  }
  collect(Lexer.lex(text));
  const lead = summary || prose[0] || bullets[0] || "";
  const candidates = findings.filter(
    (line) => line !== lead || bullets.includes(line),
  );
  const points = candidates.length
    ? candidates
    : bullets.length
      ? bullets
      : prose.filter((line) => line !== lead);
  return {
    summary: lead.slice(0, 800),
    key_points: agenda ? points : points.slice(0, 5),
    stance_tags: tags,
    open_disagreements: disagreements,
  };
}
function progress(c: Council, subId: string) {
  const runs = state(c.tree).runs.filter(
    (r) => r.subAgendaId === subId && r.kind === "panelist",
  );
  const slots = new Set(runs.map((r) => r.dispatchId + "/" + r.panelistId));
  const done = new Set(
    runs
      .filter((r) => r.status === "completed")
      .map((r) => r.dispatchId + "/" + r.panelistId),
  );
  const s = c.get("sub_agenda", subId);
  if (s.status !== "completed")
    c.patch("sub_agenda", s.id, {
      progress_pct: meanPercent(done.size * 100, slots.size + 1),
      current_activity: done.size + " / " + slots.size + " " + translate(runs.at(-1)?.locale ?? "en", "panelist responses", "专家已发言"),
    });
}
function makeRun(tid: string, kind: RunKind, cfg: Config): Run {
  const stamp = now();
  return {
    id: uid(),
    topicId: tid,
    kind,
    harnessId: cfg.harnessId,
    model: cfg.model,
    thinking: cfg.thinking,
    threadId: null,
    status: "queued",
    startedAt: stamp,
    updatedAt: stamp,
  };
}
export class Orchestrator {
  private activeTopics = new Set<string>();
  private inFlight = new Map<string, Promise<void>>();
  private timer?: NodeJS.Timeout;
  private cycle?: Promise<void>;
  private disposed = false;
  constructor(
    private store: Store,
    private bridge: CodexHostBridge,
    private interval = 2500,
  ) {}
  async resume() {
    for (const card of await this.store.list())
      if (card.activeRunCount) this.activeTopics.add(card.id);
    this.wake();
  }
  private wake(tid?: string) {
    if (this.disposed) return;
    if (tid) this.activeTopics.add(tid);
    if (!this.activeTopics.size) return;
    this.timer ??= setInterval(() => this.tick(), this.interval).unref();
    this.tick();
  }
  private tick() {
    if (this.disposed || this.cycle) return;
    this.cycle = this.scan()
      .catch(() => {
        /* Retry store access on the next tick. */
      })
      .finally(() => {
        this.cycle = undefined;
      });
  }
  private async scan() {
    for (const tid of this.activeTopics) {
      const c = await this.store.serial(
        async () => new Council(await this.store.load(tid)),
      );
      const runs = state(c.tree).runs.filter(live);
      if (!runs.length) {
        this.activeTopics.delete(tid);
        continue;
      }
      for (const r of runs) {
        if (this.disposed || this.inFlight.has(r.id)) continue;
        const sequential =
          r.subAgendaId &&
          c.get("sub_agenda", r.subAgendaId).execution_mode === "sequential";
        if (
          r.status === "queued" &&
          sequential &&
          runs.find((other) => other.subAgendaId === r.subAgendaId)?.id !== r.id
        )
          continue;
        if (
          r.status === "queued" &&
          r.panelistId &&
          runs.find((other) => other.panelistId === r.panelistId)?.id !== r.id
        )
          continue;
        const job = this.advance(tid, r.id)
          .catch(() => {
            /* A disk failure leaves the durable run available for recovery. */
          })
          .finally(() => this.inFlight.delete(r.id));
        this.inFlight.set(r.id, job);
      }
    }
    if (!this.activeTopics.size) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
  private edit<T>(
    tid: string,
    rid: string,
    fn: (c: Council, r: Run, s: State) => T,
  ) {
    return this.store.transaction(tid, (c) => {
      const s = state(c.tree),
        r = s.runs.find((r) => r.id === rid);
      if (!r) throw Error("Unknown run");
      return fn(c, r, s);
    });
  }
  async dispatchRound(
    tid: string,
    subId: string,
    params: Record<string, unknown>,
  ) {
    const result = await this.store.transaction(tid, (c) => {
      const sub = c.get("sub_agenda", subId),
        t = c.tree,
        s = state(t);
      if (t.status === "archived" || !path.isAbsolute(s.project_cwd))
        throw Error("Dispatch requires an active local project");
      if (
        sub.depends_on.some(
          (dep) => c.get("sub_agenda", dep).status !== "completed",
        )
      )
        throw Error("Complete dependent sub-agenda synthesis first");
      const panel = z
        .array(id)
        .nonempty()
        .parse(params.target_panelist_ids ?? t.panelists.map((p) => p.id));
      if (new Set(panel).size !== panel.length)
        throw Error("Duplicate panelist slots");
      const round = roundType.parse(params.round_type ?? "opening");
      const number = z
        .number()
        .int()
        .positive()
        .parse(
          params.round_number ??
            sub.dispatches.reduce((n, d) => Math.max(n, d.round_number), 0) + 1,
        );
      const targets = z
        .array(id)
        .parse(params.target_contribution_ids ?? [])
        .map((k) => c.get("contribution", k));
      const locale = resolveLocale(params.locale);
      const prompt = z
        .string()
        .min(1)
        .parse(
          params.prompt_full ??
            roundPrompt(hydrate(t), { ...sub, dispatches: [] }, round, targets, locale),
        );
      const d = c.create(
        "dispatch",
        {
          title: params.title ?? sub.title + " · " + round,
          round_number: number,
          round_type: round,
          prompt_summary: params.prompt_summary ?? sub.title,
          prompt_full: prompt,
          target_panelist_ids: panel,
          moderator_name: t.moderator.name,
        },
        subId,
      );
      const runs = panel.map((pid) => {
        const p = t.panelists.find((p) => p.id === pid)!;
        const cfg = config.parse(
          s.panelist_threads[pid] ?? {
            model: p.model || null,
            thinking: p.reasoning_effort,
            harnessId: p.provider || "codex",
          },
        );
        const r: Run = {
          ...makeRun(tid, "panelist", cfg),
          locale,
          panelistId: pid,
          attribution: {
            panelist_name: p.name,
            role: p.role,
            provider: p.provider,
            model: p.model,
            reasoning_effort: p.reasoning_effort,
            subscription: p.subscription,
          },
          dispatchId: d.id,
          agendaId: sub.agenda_id,
          subAgendaId: subId,
          roundNumber: number,
          roundType: round,
          contributionKind: contributionKind.parse(
            params.contribution_kind ??
              (["critique", "rebuttal"].includes(round) ? round : "analysis"),
          ),
          targetContributionIds: targets.map((c) => c.id),
          refs: z
            .array(z.string().url())
            .max(16)
            .parse(params.refs ?? []),
        };
        s.runs.push(r);
        c.emit("run.queued", r.id);
        return r;
      });
      c.patch("sub_agenda", subId, {
        status: ["critique", "rebuttal"].includes(round)
          ? "critiquing"
          : "dispatching",
      });
      if (t.status === "draft")
        c.patch("topic", tid, { status: "in_progress" });
      progress(c, subId);
      return { dispatch: { ...d, contributions: [] }, runs };
    });
    this.wake(tid);
    return result;
  }
  async moderate(
    kind: Exclude<RunKind, "panelist">,
    tid: string,
    p: Record<string, unknown>,
  ) {
    const r = await this.store.transaction(tid, (c) => {
      const t = c.tree,
        s = state(t);
      if (t.status === "archived" || !path.isAbsolute(s.project_cwd))
        throw Error("Moderator requires an active local project");
      const cfg = config.parse(
        p.moderator_config ??
          s.moderator_config ?? {
            harnessId: t.moderator.provider || "codex",
            model: t.moderator.model || null,
          },
      );
      const r = makeRun(tid, kind, cfg);
      r.locale = resolveLocale(p.locale);
      if (kind === "synthesis") {
        const sub = c.get("sub_agenda", p.subAgendaId);
        r.subAgendaId = sub.id;
        r.agendaId = sub.agenda_id;
        const slots = s.runs.filter(
          (r) => r.kind === "panelist" && r.subAgendaId === sub.id,
        );
        if (
          slots.some(
            (slot) =>
              !slots.some(
                (other) =>
                  other.dispatchId === slot.dispatchId &&
                  other.panelistId === slot.panelistId &&
                  other.status === "completed",
              ),
          )
        )
          throw Error("Outstanding panelist slots");
      } else if (kind === "agenda_conclusion" || p.agendaId)
        r.agendaId = c.get("agenda", p.agendaId).id;
      r.completeTopic = z.boolean().parse(p.completeTopic ?? false);
      r.publishReport = z.boolean().parse(p.publishReport ?? false);
      if (p.prompt) r.task = z.string().parse(p.prompt);
      if (
        s.runs.some(
          (x) =>
            live(x) &&
            x.kind === r.kind &&
            x.agendaId === r.agendaId &&
            x.subAgendaId === r.subAgendaId,
        )
      )
        throw Error("Moderator run already active");
      s.runs.push(r);
      c.emit("run.queued", r.id);
      return r;
    });
    this.wake(tid);
    return r;
  }
  private task(c: Council, r: Run) {
    if (r.kind === "panelist") {
      const p = c.tree.panelists.find((p) => p.id === r.panelistId)!;
      return (
        "You are " +
        (r.attribution?.panelist_name ?? p.name) +
        " (" +
        (r.attribution?.role ?? p.role) +
        ").\n\n" +
        c.get("dispatch", r.dispatchId).prompt_full
      );
    }
    const t = hydrate(c.tree),
      agendas = t.agendas
        .filter((a) => !r.agendaId || a.id === r.agendaId)
        .map((a) => ({
          ...a,
          sub_agendas: a.sub_agendas
            .filter((s) => !r.subAgendaId || s.id === r.subAgendaId)
            .map((s) => ({
              ...s,
              dispatches: s.dispatches.map(({ contributions, ...d }) => d),
            })),
        }));
    const hostState = state(c.tree);
    const interjections = readInterjections(
      c.tree.metadata,
      r.agendaId,
      r.subAgendaId,
    );
    const ctx = {
      topic: t.title,
      description: t.description,
      protocol: t.protocol_id,
      roster: t.panelists,
      moderator: {
        ...t.moderator,
        ...input(input(t.metadata.codexhost ?? {}).moderator_display ?? {}),
      },
      ...(r.kind === "plan" &&
      hostState.auto_assign_roles &&
      !hasDiscussions(c.tree)
        ? { auto_assign_roles: true }
        : {}),
      ...(interjections.length ? { chair_interjections: interjections } : {}),
      agendas,
      failed_slots: hostState.runs
        .filter((r) => r.status === "failed" || r.status === "cancelled")
        .map((r) => ({ id: r.id, panelist: r.panelistId, error: r.error })),
    };
    return [r.task, moderatorPrompt(r.kind, ctx)].filter(Boolean).join("\n\n");
  }
  private async advance(tid: string, rid: string) {
    try {
      const job = await this.edit(tid, rid, (c, r, s) => {
        if (!live(r)) return null;
        if (r.status === "queued") {
          update(c, r, { status: "running", startedAt: now() });
          if (
            r.kind === "panelist" &&
            c.get("sub_agenda", r.subAgendaId).status === "dispatching"
          )
            c.patch("sub_agenda", r.subAgendaId!, { status: "in_progress" });
        }
        const thread =
          r.panelistId &&
          s.panelist_threads[r.panelistId] &&
          sameAssignment(s.panelist_threads[r.panelistId], r) &&
          ["critique", "rebuttal"].includes(r.roundType ?? "")
            ? s.panelist_threads[r.panelistId]?.threadId
            : null;
        const parentThreadId =
          s.council_thread_id || s.moderator_config?.threadId || undefined;
        let taskName: string;
        if (r.kind === "panelist") {
          const seat = c.tree.panelists.find((p) => p.id === r.panelistId);
          const name =
            r.attribution?.panelist_name ||
            seat?.name ||
            r.panelistId ||
            "Expert";
          const role = r.attribution?.role || seat?.role || "";
          taskName = (role ? name + " · " + role : name).slice(0, 120);
        } else if (!parentThreadId) {
          taskName = c.tree.title.slice(0, 120);
        } else {
          taskName = (r.kind + " · " + c.tree.title).slice(0, 120);
        }
        return {
          r: { ...r },
          thread,
          parentThreadId,
          taskName,
          cwd: s.project_cwd,
          task: r.threadId ? null : this.task(c, r),
        };
      });
      if (!job || this.disposed) return;
      const { r, thread, parentThreadId, taskName, cwd, task } = job;
      if (r.cancelRequested && (r.threadId || thread)) {
        if (r.threadId) {
          try {
            await this.bridge.cancelThread(r.threadId);
          } catch (e) {
            if (e instanceof HostError && e.transient) {
              await this.activity(tid, rid, e.message);
              return;
            }
            throw e;
          }
        }
        return await this.end(tid, rid, "cancelled", "Cancelled by user");
      }
      if (!r.threadId) {
        let receipt: { threadId: string; turnId?: string };
        let clearedStaleParent = false;
        if (thread) {
          const before = await this.bridge.readThread(thread);
          if (
            !completedStatus(before.status) &&
            !interrupted(before.status) &&
            before.status !== "failed"
          )
            throw Error("Panelist Thread is busy");
          await this.edit(tid, rid, (c, r) =>
            update(c, r, {
              threadId: thread,
              continuing: true,
              previousTurnId: before.turn?.turnId ?? "",
            }),
          );
          try {
            receipt = await this.bridge.sendThread(thread, task!);
          } catch (e) {
            if (e instanceof HostError && e.transient) {
              await this.activity(
                tid,
                rid,
                "Checking whether Host accepted the turn",
              );
              return;
            }
            throw e;
          }
        } else {
          const startReq = {
            harness: r.harnessId,
            cwd,
            model: r.model ?? undefined,
            thinking: r.thinking,
            task: task!,
            taskName,
            refs: r.refs ?? [],
            requestId: r.id,
          };
          if (parentThreadId) {
            try {
              receipt = await this.bridge.delegateStart({
                ...startReq,
                parentThreadId,
              });
            } catch (e) {
              if (
                e instanceof HostError &&
                !e.transient &&
                /parent|thread.*not.?found|unknown.*thread/i.test(e.message)
              ) {
                clearedStaleParent = true;
                receipt = await this.bridge.delegateStart({
                  ...startReq,
                  requestId: r.id + "-root",
                });
              } else {
                throw e;
              }
            }
          } else {
            receipt = await this.bridge.delegateStart(startReq);
          }
        }
        if (!receipt.threadId) throw Error("Host returned no Thread ID");
        await this.edit(tid, rid, (c, r, s) => {
          update(c, r, {
            threadId: receipt.threadId,
            ...(receipt.turnId ? { turnId: receipt.turnId } : {}),
          });
          if (clearedStaleParent) {
            s.council_thread_id = null;
            if (s.moderator_config) s.moderator_config.threadId = null;
          }
          if (r.kind !== "panelist" && !s.council_thread_id) {
            s.council_thread_id = receipt.threadId;
            if (s.moderator_config) {
              s.moderator_config.threadId = receipt.threadId;
            }
          }
          if (
            r.panelistId &&
            (!s.panelist_threads[r.panelistId] ||
              sameAssignment(s.panelist_threads[r.panelistId], r))
          )
            s.panelist_threads[r.panelistId] = {
              threadId: receipt.threadId,
              harnessId: r.harnessId,
              model: r.model,
              thinking: r.thinking,
            };
        });
        return;
      }
      let view: ThreadSnapshot;
      try {
        view = await this.bridge.readThread(r.threadId);
      } catch (e) {
        if (e instanceof HostError && e.transient) {
          await this.activity(tid, rid, e.message);
          return;
        }
        throw e;
      }
      if (view.threadId !== r.threadId)
        throw Error("Host returned a different Thread");
      if (
        r.continuing &&
        (!view.turn?.turnId || view.turn.turnId === r.previousTurnId)
      ) {
        if (Date.now() - Date.parse(r.startedAt) > 30000)
          throw Error("Host has not confirmed a new panelist turn");
        return;
      }
      if (r.turnId && view.turn?.turnId && r.turnId !== view.turn.turnId)
        throw Error("Thread advanced to a different turn");
      if (!r.turnId && view.turn?.turnId)
        await this.edit(tid, rid, (c, run) =>
          update(c, run, { turnId: view.turn!.turnId }),
        );
      if (interrupted(view.status) || interrupted(view.turn?.status ?? ""))
        return await this.end(
          tid,
          rid,
          "cancelled",
          view.result?.message || "Thread interrupted",
        );
      if (view.status === "failed" || view.turn?.status === "failed")
        return await this.end(
          tid,
          rid,
          "failed",
          view.result?.message || "Thread failed",
        );
      if (!completedStatus(view.status)) {
        await this.activity(
          tid,
          rid,
          view.progress?.at(-1)?.text || "Thread " + view.status,
        );
        return;
      }
      let output = view.result?.text;
      if (!output?.trim()) {
        const messages = await this.bridge.readThread(r.threadId, "messages"),
          turn = messages.turns?.[0];
        if (
          turn &&
          completedStatus(turn.status) &&
          (!view.turn?.turnId || turn.turnId === view.turn.turnId) &&
          (!r.continuing || turn.turnId !== r.previousTurnId)
        )
          output = turn.messages.findLast(
            (m) => m.role === "agent" && m.text.trim(),
          )?.text;
      }
      if (!output?.trim())
        throw Error(
          view.result?.message || "Thread finished without a final response",
        );
      await this.ingest(tid, rid, output);
    } catch (e) {
      if (!this.disposed)
        await this.end(tid, rid, "failed", (e as Error).message);
    }
  }
  private activity(tid: string, rid: string, message: string) {
    return this.edit(tid, rid, (c, r) => {
      if (!live(r) || r.progressText === message) return;
      update(c, r, { progressText: message.slice(0, 1024) });
      if (r.subAgendaId)
        c.patch("sub_agenda", r.subAgendaId, {
          current_activity: r.progressText,
        });
    });
  }
  private end(
    tid: string,
    rid: string,
    status: "cancelled" | "failed",
    error: string,
  ) {
    return this.edit(tid, rid, (c, r) => {
      if (live(r)) {
        update(c, r, {
          status,
          error: error.slice(0, 1024),
          finishedAt: now(),
        });
        if (r.subAgendaId)
          c.patch("sub_agenda", r.subAgendaId, { current_activity: r.error });
      }
    });
  }
  private async ingest(tid: string, rid: string, text: string) {
    const autoDispatch = await this.edit(tid, rid, (c, r, s) => {
      if (!live(r) || r.cancelRequested) return null;
      let nextSub: { subAgendaId: string; locale: Locale } | null = null;
      if (r.kind === "panelist") {
        const { summary, key_points, stance_tags } = extract(text, r.kind);
        const con = c.create(
          "contribution",
          {
            dispatch_id: r.dispatchId,
            panelist_id: r.panelistId,
            ...r.attribution,
            round_number: r.roundNumber,
            kind: r.contributionKind,
            target_contribution_ids: r.targetContributionIds,
            full_content: text,
            summary: summary || translate(r.locale ?? "en", "See the full response.", "见发言全文。"),
            key_points,
            stance_tags,
            duration_ms: Math.max(0, Date.now() - Date.parse(r.startedAt)),
          },
          r.subAgendaId,
        );
        r.contributionId = con.id;
      } else if (r.kind === "synthesis")
        c.patch("sub_agenda", r.subAgendaId!, {
          synthesis_summary: text,
          status: "completed",
          current_activity: "",
        });
      else if (r.kind === "plan") {
        const parsedPlan = structured(text, "agendas");
        const plan = z
          .array(z.record(z.unknown()))
          .min(1)
          .safeParse(parsedPlan?.agendas);
        if (!plan.success)
          throw Error(
            "The moderator plan must contain a non-empty agendas array of agenda objects.",
          );
        if (s.auto_assign_roles && !hasDiscussions(c.tree) && parsedPlan) {
          const patch: Record<string, unknown> = {};
          if (Array.isArray(parsedPlan.panelist_roles)) {
            const roleMap = new Map<string, string>();
            for (const item of parsedPlan.panelist_roles) {
              if (
                item &&
                typeof item === "object" &&
                typeof (item as Record<string, unknown>).id === "string" &&
                typeof (item as Record<string, unknown>).role === "string"
              ) {
                const role = ((item as Record<string, unknown>).role as string)
                  .trim()
                  .slice(0, 160);
                if (role)
                  roleMap.set((item as Record<string, unknown>).id as string, role);
              }
            }
            if (roleMap.size) {
              patch.panelists = c.tree.panelists.map((p) => ({
                ...p,
                role: roleMap.get(p.id) ?? p.role,
              }));
            }
          }
          if (
            !c.tree.subtitle &&
            typeof parsedPlan.subtitle === "string" &&
            parsedPlan.subtitle.trim()
          ) {
            patch.subtitle = parsedPlan.subtitle.trim().slice(0, 400);
          }
          if (
            !c.tree.domain_tags.length &&
            Array.isArray(parsedPlan.domain_tags)
          ) {
            const tags = parsedPlan.domain_tags
              .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 48))
              .slice(0, 5);
            if (tags.length) patch.domain_tags = tags;
          }
          if (Object.keys(patch).length) c.patch("topic", tid, patch);
        }
        s.auto_assign_roles = false;
        for (const [index, agenda] of plan.data.entries()) {
          try {
            c.create("agenda", agenda, tid, false);
          } catch (error) {
            if (!(error instanceof z.ZodError)) throw error;
            const issue = error.issues[0];
            throw Error(
              `Invalid moderator plan at agendas[${index}].${issue.path.join(".")}: ${issue.message}`,
            );
          }
        }
        validateDependencies(c.tree);
        c.rollup();
        if (s.auto_dispatch && !r.cancelRequested && c.tree.panelists.length > 0) {
          s.auto_dispatch = false;
          const allSubs = c.tree.agendas.flatMap((a) => a.sub_agendas);
          const first =
            allSubs.find((sub) => sub.depends_on.length === 0) ?? allSubs[0];
          if (first) {
            nextSub = { subAgendaId: first.id, locale: r.locale ?? "en" };
          }
        }
      } else {
        let body = r.kind === "report" ? unwrapMarkdownFence(text) : text,
          title = c.tree.title;
        if (r.agendaId) title = c.get("agenda", r.agendaId).title;
        if (r.kind === "agenda_conclusion") {
          const { summary, key_points, open_disagreements } = extract(
            text,
            r.kind,
          );
          if (!summary)
            throw Error(
              "The moderator returned no readable agenda conclusion.",
            );
          c.patch("agenda", r.agendaId!, {
            conclusion_summary: summary,
            conclusion_key_points: key_points,
            open_disagreements,
            status: "completed",
          });
          const locale =
            r.locale && r.locale !== "en"
              ? r.locale
              : /[ぁ-ヿ]/u.test(summary)
                ? "ja"
                : /[가-힣]/u.test(summary)
                  ? "ko"
                  : /\p{Script=Han}{2}/u.test(summary)
                    ? "zh-CN"
                    : "en";
          const l = (en: string, zh: string) => translate(locale, en, zh);
          body = [
            "## " + l("Summary", "结论摘要"),
            summary,
            "## " + l("Key Findings", "关键结论"),
            key_points.map((p) => "- " + p).join("\n") ||
              l("No key findings were listed.", "主持人未列出关键结论。"),
            "## " + l("Open Disagreements", "未决分歧"),
            open_disagreements.map((p) => "- " + p).join("\n") ||
              l("No open disagreements were listed.", "主持人未列出未决分歧。"),
          ].join("\n\n");
        }
        c.reportLocale = r.locale ?? "en";
        if (r.kind === "report" || r.publishReport)
          r.reportId = c.create(
            "report",
            { title, agenda_id: r.agendaId ?? null, markdown_content: body },
            tid,
          ).id;
        if (r.kind === "report" && !r.agendaId && r.completeTopic) {
          const result = extract(text, r.kind);
          c.patch("topic", tid, {
            executive_summary: result.summary,
            key_takeaways: result.key_points,
            status: "completed",
          });
        }
      }
      update(c, r, { status: "completed", finishedAt: now() });
      if (r.kind === "panelist") progress(c, r.subAgendaId!);
      return nextSub;
    });
    if (autoDispatch && !this.disposed) {
      try {
        await this.dispatchRound(tid, autoDispatch.subAgendaId, {
          round_type: "opening",
          locale: autoDispatch.locale,
        });
      } catch {
        // Keep the planned agendas intact even if auto-dispatch cannot start.
      }
    }
  }
  async cancel(tid: string, rid: string) {
    const r = await this.edit(tid, rid, (c, r) => {
      if (!live(r)) throw Error("Run is already terminal");
      if (r.status === "queued")
        update(c, r, {
          status: "cancelled",
          finishedAt: now(),
          error: "Cancelled before dispatch",
        });
      else
        update(c, r, {
          cancelRequested: true,
          progressText: "Cancellation requested",
        });
      return r;
    });
    this.wake(tid);
    return r;
  }
  async retry(tid: string, rid: string) {
    const next = await this.edit(tid, rid, (c, r, s) => {
      if (c.tree.status === "archived")
        throw Error("Cannot retry an archived run");
      if (
        !["cancelled", "failed"].includes(r.status) ||
        s.runs.some((x) => x.retryOf === rid)
      )
        throw Error("Retry the latest failed or cancelled attempt");
      const {
        error,
        finishedAt,
        threadId,
        previousTurnId,
        turnId,
        cancelRequested,
        continuing,
        progressText,
        ...previous
      } = r;
      const next: Run = {
        ...previous,
        id: uid(),
        retryOf: rid,
        threadId: null,
        status: "queued",
        startedAt: now(),
        updatedAt: now(),
      };
      s.runs.push(next);
      c.emit("run.queued", next.id);
      return next;
    });
    this.wake(tid);
    return next;
  }
  async runs(tid: string) {
    return this.store.serial(
      async () => state(await this.store.load(tid)).runs,
    );
  }
  async enrichedRuns(
    tid: string,
    opts: { activeOnly?: boolean; locale?: Locale } = {},
  ): Promise<(Run & MobileRunStatus)[]> {
    return this.store.serial(async () => {
      const tree = await this.store.load(tid);
      const list = state(tree).runs;
      const filtered = opts.activeOnly ? list.filter(live) : list;
      const nowMs = Date.now();
      return filtered.map((r) => ({
        ...r,
        ...toMobileRunStatus(tree, r, opts.locale, nowMs),
      }));
    });
  }
  async mobileRunsSince(
    tid?: string,
    opts: { includeRuns?: boolean; locale?: Locale } = {},
  ): Promise<MobileRunStatus[]> {
    if (tid) {
      return this.store.serial(async () => {
        try {
          const tree = await this.store.load(tid);
          const nowMs = Date.now();
          return state(tree)
            .runs.slice(-50)
            .map((r) => toMobileRunStatus(tree, r, opts.locale, nowMs));
        } catch {
          return [];
        }
      });
    }
    const activeIds = await this.store.activeTopicIds();
    if (!activeIds.length) return [];
    return this.store.serial(async () => {
      const nowMs = Date.now();
      const out: MobileRunStatus[] = [];
      for (const topicId of activeIds.slice(0, 20)) {
        try {
          const tree = await this.store.load(topicId);
          for (const r of state(tree).runs) {
            if (live(r)) out.push(toMobileRunStatus(tree, r, opts.locale, nowMs));
          }
        } catch {
          // Ignore deleted or unreadable topic races.
        }
      }
      return out;
    });
  }
  async dispose() {
    this.disposed = true;
    clearInterval(this.timer);
    this.timer = undefined;
    this.bridge.dispose();
    await this.cycle;
    await Promise.allSettled(this.inFlight.values());
    await this.store.drain();
  }
}
