import { resolveLocale, translate, type Locale } from "../shared/i18n.ts";
import { sameAssignment } from "../shared/agents.ts";
import {
  BRAINSTORM_BRANCHES,
  normalizeBrainstormBranches,
  readBrainstormConfig,
  type BrainstormConfig,
} from "../shared/brainstorming.ts";
import path from "node:path";
import { z } from "zod";
import { Lexer, type Token } from "marked";
import {
  CodexHostBridge,
  HostError,
  modelRef,
  type Model,
  type Start,
  type ThreadSnapshot,
} from "./codexhost-bridge.ts";
import { Store } from "./storage.ts";
import type { HarnessHealthTracker } from "./harness-health.ts";
import {
  Council,
  hydrate,
  input,
  prepareAgendasForCreate,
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
  protocols,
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
export type AutoMode = "off" | "opening_only" | "full_council";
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
  waived?: boolean;
  emptyRetries?: number;
  nextAttemptAt?: number;
  downgradedThinking?: boolean;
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
  waived?: boolean;
};
type State = {
  project_cwd: string;
  project_label: string;
  panelist_threads: Record<string, Config>;
  moderator_config?: Config;
  council_thread_id?: string | null;
  auto_dispatch?: boolean;
  auto_mode?: AutoMode;
  auto_assign_roles?: boolean;
  brainstorm?: BrainstormConfig;
  interjections?: ChairInterjection[];
  runs: Run[];
};
export type RetryOverride = {
  harnessId?: string;
  model?: Model | null;
  thinking?: string;
};
export type OrchestratorOptions = {
  health?: HarnessHealthTracker;
  harnessStaggerMs?: number;
  emptyRetryDelayMs?: number;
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
    ...(r.waived ? { waived: true } : {}),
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
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) delete (r as Record<string, unknown>)[k];
    else (r as Record<string, unknown>)[k] = v;
  }
  r.updatedAt = now();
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
        /^(?:(?:协议|讨论协议|protocol)\s*[:：]?\s*)?(?:rapid-panel|adversarial-debate|council-standard|brainstorming)$/i.test(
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
const THINKING_ERROR_PATTERN =
  /thought_level|thinkingOptionId|thinking.*(?:unsupported|unavailable|invalid)|(?:unsupported|unavailable|invalid).*thinking/i;
const THREAD_REPLACE_PATTERN =
  /not.?found|unknown.*thread|context.?length|token.?limit|too.?long|max.?tokens|404\b/i;
function localizedModeratorKind(kind: RunKind, locale: Locale): string {
  const l = (en: string, zh: string) => translate(locale, en, zh);
  if (kind === "plan") return l("Agenda plan", "议程规划");
  if (kind === "synthesis") return l("Synthesis", "子议题综述");
  if (kind === "agenda_conclusion") return l("Agenda conclusion", "议程结论");
  if (kind === "report") return l("Final report", "总报告");
  return l("Moderator", "主持人");
}
function effectiveAutoMode(s: State): AutoMode {
  if (
    s.auto_mode === "off" ||
    s.auto_mode === "opening_only" ||
    s.auto_mode === "full_council"
  )
    return s.auto_mode;
  return s.auto_dispatch ? "full_council" : "off";
}
function sortedByOrder<T extends { order_index: number | null }>(rows: T[]) {
  return [...rows].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
}
function hasBlockedFailure(runs: Run[], match: (r: Run) => boolean) {
  return runs.some(
    (r) =>
      match(r) &&
      (r.status === "failed" || r.status === "cancelled") &&
      !r.waived &&
      !runs.some((other) => other.retryOf === r.id),
  );
}
export class Orchestrator {
  private activeTopics = new Set<string>();
  private inFlight = new Map<string, Promise<void>>();
  private advancing = new Set<string>();
  private pendingAdvance = new Set<string>();
  private lastHarnessStart = new Map<string, number>();
  private timer?: NodeJS.Timeout;
  private deferTimer?: NodeJS.Timeout;
  private recoverTimer?: NodeJS.Timeout;
  private cycle?: Promise<void>;
  private recovery?: Promise<void>;
  private disposed = false;
  private readonly harnessStaggerMs: number;
  private readonly emptyRetryDelayMs: number;
  constructor(
    private store: Store,
    private bridge: CodexHostBridge,
    private interval = 2500,
    private options: OrchestratorOptions = {},
  ) {
    this.harnessStaggerMs =
      options.harnessStaggerMs ?? (interval >= 500 ? 600 : 0);
    this.emptyRetryDelayMs =
      options.emptyRetryDelayMs ?? (interval >= 500 ? 2500 : 80);
  }
  async resume() {
    const cards = await this.store.list();
    for (const card of cards)
      if (card.activeRunCount) this.activeTopics.add(card.id);
    this.wake();
    const stuckIds = cards
      .filter(
        (card) =>
          card.status === "in_progress" &&
          card.agenda_count === 0 &&
          card.activeRunCount === 0,
      )
      .map((card) => card.id);
    if (stuckIds.length && !this.disposed) {
      this.recovery = this.recoverBlockedPlans(stuckIds, 0)
        .catch(() => {})
        .finally(() => {
          this.recovery = undefined;
        });
    }
  }
  private async readCompletedThreadOutput(threadId: string): Promise<string> {
    const view = await this.bridge.readThread(threadId);
    if (!completedStatus(view.status)) return "";
    let output = view.result?.text?.trim() || "";
    if (!output) {
      const messages = await this.bridge.readThread(threadId, "messages");
      const turn = messages.turns?.at(-1) ?? messages.turns?.[0];
      if (turn && completedStatus(turn.status)) {
        output =
          turn.messages
            .findLast((m) => m.role === "agent" && m.text.trim())
            ?.text?.trim() || "";
      }
    }
    return output;
  }
  private async recoverBlockedPlans(topicIds: string[], attempt: number) {
    const retryIds: string[] = [];
    for (const tid of topicIds) {
      if (this.disposed) return;
      let topic: StoredTopic;
      try {
        topic = await this.store.serial(() => this.store.load(tid));
      } catch {
        continue;
      }
      if (topic.status === "archived" || topic.agendas.length > 0) continue;
      const s = state(topic);
      if (s.runs.some((r) => live(r))) continue;
      const failedPlans = s.runs.filter(
        (r) =>
          r.kind === "plan" &&
          r.status === "failed" &&
          Boolean(r.threadId) &&
          /Resource ID already exists/i.test(r.error ?? ""),
      );
      if (!failedPlans.length) continue;
      let recovered = false;
      for (const planRun of failedPlans) {
        if (this.disposed || !planRun.threadId) break;
        let output = "";
        try {
          output = await this.readCompletedThreadOutput(planRun.threadId);
        } catch (e) {
          if (e instanceof HostError && e.transient) {
            retryIds.push(tid);
            break;
          }
          continue;
        }
        if (!output) continue;
        try {
          const applied = await this.store.transaction(tid, (c) => {
            if (c.tree.status === "archived" || c.tree.agendas.length > 0)
              return false;
            const st = state(c.tree);
            const target = st.runs.find((x) => x.id === planRun.id);
            if (!target || target.status !== "failed") return false;
            this.applyModeratorPlan(c, st, tid, output);
            update(c, target, {
              status: "completed",
              error: undefined,
              progressText: undefined,
              finishedAt: now(),
            });
            for (const other of st.runs) {
              if (
                other.id !== target.id &&
                other.kind === "plan" &&
                (other.status === "failed" || other.status === "cancelled") &&
                !other.waived
              ) {
                update(c, other, { waived: true });
              }
            }
            return true;
          });
          if (applied) {
            recovered = true;
            if (!this.disposed) {
              await this.advanceCouncil(tid);
            }
            break;
          }
        } catch {
          // Try next completed plan candidate if this thread's output was not a valid plan.
        }
      }
      if (recovered) continue;
    }
    if (retryIds.length && attempt < 2 && !this.disposed) {
      const waitMs = Math.min(3000, Math.max(150, this.interval));
      this.recoverTimer = setTimeout(() => {
        this.recoverTimer = undefined;
        if (this.disposed) return;
        this.recovery = this.recoverBlockedPlans(retryIds, attempt + 1)
          .catch(() => {})
          .finally(() => {
            this.recovery = undefined;
          });
      }, waitMs).unref();
    }
  }
  private scheduleDeferredTick(delayMs: number) {
    if (this.disposed || this.deferTimer) return;
    const wait = Math.max(25, Math.min(delayMs, Math.max(50, this.interval)));
    this.deferTimer = setTimeout(() => {
      this.deferTimer = undefined;
      this.tick();
    }, wait).unref();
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
    let minDeferMs = Infinity;
    for (const tid of this.activeTopics) {
      const c = await this.store.serial(
        async () => new Council(await this.store.load(tid)),
      );
      const runs = state(c.tree).runs.filter(live);
      if (!runs.length) {
        this.activeTopics.delete(tid);
        continue;
      }
      const nowMs = Date.now();
      for (const r of runs) {
        if (this.disposed || this.inFlight.has(r.id)) continue;
        if (r.status === "queued" && r.nextAttemptAt && nowMs < r.nextAttemptAt) {
          minDeferMs = Math.min(minDeferMs, r.nextAttemptAt - nowMs + 25);
          continue;
        }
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
        if (
          r.status === "queued" &&
          r.kind !== "panelist" &&
          runs.find((other) => other.kind !== "panelist")?.id !== r.id
        )
          continue;
        if (r.status === "queued" && this.harnessStaggerMs > 0) {
          const prevStart = this.lastHarnessStart.get(r.harnessId) ?? 0;
          const remaining = this.harnessStaggerMs - (nowMs - prevStart);
          if (remaining > 0) {
            minDeferMs = Math.min(minDeferMs, remaining + 25);
            continue;
          }
          this.lastHarnessStart.set(r.harnessId, nowMs);
        }
        const job = this.advance(tid, r.id)
          .catch(() => {
            /* A disk failure leaves the durable run available for recovery. */
          })
          .finally(() => this.inFlight.delete(r.id));
        this.inFlight.set(r.id, job);
      }
    }
    if (Number.isFinite(minDeferMs) && this.activeTopics.size) {
      this.scheduleDeferredTick(minDeferMs);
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
        const allowFailedSlots = z.boolean().parse(p.allowFailedSlots ?? false);
        const slots = s.runs.filter(
          (run) => run.kind === "panelist" && run.subAgendaId === sub.id,
        );
        if (slots.some((slot) => live(slot)))
          throw Error("Outstanding panelist slots");
        if (!allowFailedSlots) {
          const bySlot = new Map<string, Run[]>();
          for (const slot of slots) {
            const key = `${slot.dispatchId ?? ""}::${slot.panelistId ?? ""}`;
            const list = bySlot.get(key) ?? [];
            list.push(slot);
            bySlot.set(key, list);
          }
          for (const attempts of bySlot.values()) {
            const completed = attempts.some((x) => x.status === "completed");
            const latest = attempts.at(-1);
            if (!completed && !latest?.waived)
              throw Error("Outstanding panelist slots");
          }
        }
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
    const t = hydrate(c.tree, false, false),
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
    const brainstormCfg =
      t.protocol_id === "brainstorming"
        ? (readBrainstormConfig(c.tree.metadata) ?? {
            branch_mode: "auto" as const,
            branches: [],
          })
        : null;
    const ctx = {
      topic: t.title,
      description: t.description,
      protocol: t.protocol_id,
      roster: t.panelists,
      moderator: {
        ...t.moderator,
        ...input(input(t.metadata.codexhost ?? {}).moderator_display ?? {}),
      },
      ...(brainstormCfg ? { brainstorm: brainstormCfg } : {}),
      ...(brainstormCfg && r.kind === "plan"
        ? {
            brainstorm_branch_catalog: BRAINSTORM_BRANCHES.map((b) => ({
              id: b.id,
              stage: b.stage,
              name: b.nameEn,
              guide: b.guide,
            })),
          }
        : {}),
      ...(r.kind === "plan" &&
      hostState.auto_assign_roles &&
      !hasDiscussions(c.tree)
        ? { auto_assign_roles: true }
        : {}),
      ...(interjections.length ? { chair_interjections: interjections } : {}),
      agendas,
      ...(r.kind === "plan"
        ? {}
        : {
            failed_slots: hostState.runs
              .filter((x) => {
                if (x.kind !== "panelist") return false;
                if (x.status !== "failed" && x.status !== "cancelled")
                  return false;
                if (hostState.runs.some((other) => other.retryOf === x.id))
                  return false;
                if (r.subAgendaId && x.subAgendaId !== r.subAgendaId)
                  return false;
                if (r.agendaId && !r.subAgendaId && x.agendaId !== r.agendaId)
                  return false;
                if (
                  hostState.runs.some(
                    (other) =>
                      other.dispatchId === x.dispatchId &&
                      other.panelistId === x.panelistId &&
                      other.status === "completed",
                  )
                )
                  return false;
                return true;
              })
              .map((x) => ({
                id: x.id,
                panelist: x.panelistId,
                panelist_name: x.attribution?.panelist_name,
                harness: x.harnessId,
                status: x.status,
                waived: Boolean(x.waived),
                error: x.error,
              })),
          }),
    };
    // Reserve 16 KiB of the 2 MiB Host request for metadata around the escaped task.
    const budget = 2 * 1024 * 1024 - 16 * 1024;
    const subs = agendas.flatMap((a) => a.sub_agendas);
    const render = (note?: string) => {
      // Avoid materializing a multi-megabyte prompt when the raw text alone cannot fit.
      let size = 0;
      for (const sub of subs) {
        for (const d of sub.dispatches) size += d.prompt_full.length;
        for (const reply of sub.contributions) size += reply.full_content.length;
        if (size > budget) return;
      }
      const task = [r.task, note, moderatorPrompt(r.kind, ctx)]
        .filter(Boolean)
        .join("\n\n");
      if (Buffer.byteLength(JSON.stringify(task)) <= budget) return task;
    };
    const full = render();
    if (full) return full;
    for (const sub of subs)
      for (const d of sub.dispatches) d.prompt_full = "";
    const replies = render("Dispatch prompts are represented by their summaries.");
    if (replies) return replies;
    for (const sub of subs)
      sub.contributions = sub.contributions.map((reply) => ({
        ...reply,
        full_content: "",
      }));
    const summaries = render(
      "Only dispatch and response summaries are provided. Disclose this limitation and cite response IDs.",
    );
    if (summaries) return summaries;
    throw Error(
      "Moderator summaries exceed the Host request limit. Shorten the prompt or narrow the agenda scope.",
    );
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
        const reusePanelistThread =
          r.kind === "panelist" &&
          r.panelistId &&
          s.panelist_threads[r.panelistId] &&
          sameAssignment(s.panelist_threads[r.panelistId], r)
            ? s.panelist_threads[r.panelistId]?.threadId || null
            : null;
        const reuseModeratorThread =
          r.kind !== "panelist" &&
          (s.council_thread_id || s.moderator_config?.threadId) &&
          (!s.moderator_config || sameAssignment(s.moderator_config, r))
            ? (s.moderator_config?.threadId || s.council_thread_id || null)
            : null;
        const thread = reusePanelistThread || reuseModeratorThread;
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
          taskName = (
            role ? name + " · " + role : name + " · " + c.tree.title
          ).slice(0, 120);
        } else if (!parentThreadId) {
          taskName = c.tree.title.slice(0, 120);
        } else {
          taskName = (
            localizedModeratorKind(r.kind, r.locale ?? "en") +
            " · " +
            c.tree.title
          ).slice(0, 120);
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
        let receipt: { threadId: string; turnId?: string } | undefined;
        let clearedStaleParent = false;
        let downgradedThinking = false;
        if (thread) {
          let before: ThreadSnapshot | null = null;
          let fallbackToFresh = false;
          try {
            before = await this.bridge.readThread(thread);
          } catch (e) {
            if (e instanceof HostError && e.transient) {
              await this.activity(tid, rid, e.message);
              return;
            }
            if (
              e instanceof HostError &&
              THREAD_REPLACE_PATTERN.test(e.message)
            ) {
              fallbackToFresh = true;
            } else {
              throw e;
            }
          }
          if (before && !fallbackToFresh) {
            if (
              !completedStatus(before.status) &&
              !interrupted(before.status) &&
              before.status !== "failed"
            ) {
              if (Date.now() - Date.parse(r.startedAt) > 60_000)
                throw Error("Panelist Thread is busy");
              const delayMs = Math.min(1500, Math.max(80, this.interval));
              await this.edit(tid, rid, (c, run) => {
                if (!live(run) || run.cancelRequested) return;
                update(c, run, {
                  status: "queued",
                  nextAttemptAt: Date.now() + delayMs,
                });
              });
              this.scheduleDeferredTick(delayMs + 25);
              return;
            }
            await this.edit(tid, rid, (c, r) =>
              update(c, r, {
                threadId: thread,
                continuing: true,
                previousTurnId: before!.turn?.turnId ?? "",
              }),
            );
            try {
              receipt = await this.bridge.sendThread(thread, task!, {
                watch: false,
              });
            } catch (e) {
              if (e instanceof HostError && e.transient) {
                await this.activity(
                  tid,
                  rid,
                  "Checking whether Host accepted the turn",
                );
                return;
              }
              if (
                e instanceof HostError &&
                THREAD_REPLACE_PATTERN.test(e.message)
              ) {
                fallbackToFresh = true;
                await this.edit(tid, rid, (c, run, s) => {
                  update(c, run, {
                    threadId: null,
                    continuing: false,
                    previousTurnId: undefined,
                  });
                  if (
                    run.panelistId &&
                    s.panelist_threads[run.panelistId]?.threadId === thread
                  ) {
                    s.panelist_threads[run.panelistId].threadId = null;
                  }
                  if (
                    run.kind !== "panelist" &&
                    s.moderator_config?.threadId === thread
                  ) {
                    s.moderator_config.threadId = null;
                  }
                });
              } else {
                throw e;
              }
            }
          }
          if (fallbackToFresh) {
            receipt = undefined;
          }
        }
        if (!receipt) {
          const baseRequestId = r.emptyRetries
            ? `${r.id}-r${r.emptyRetries}`
            : r.id;
          const invokeStart = async (
            req: Omit<Start, "parentThreadId">,
            parent?: string,
          ): Promise<{ threadId: string; turnId?: string }> => {
            if (parent) {
              try {
                return await this.bridge.delegateStart({
                  ...req,
                  parentThreadId: parent,
                });
              } catch (e) {
                if (
                  e instanceof HostError &&
                  !e.transient &&
                  /parent|thread.*not.?found|unknown.*thread/i.test(e.message)
                ) {
                  clearedStaleParent = true;
                  return await this.bridge.delegateStart({
                    ...req,
                    requestId: (req.requestId ?? baseRequestId) + "-root",
                  });
                }
                throw e;
              }
            }
            return await this.bridge.delegateStart(req);
          };
          const startReq: Omit<Start, "parentThreadId"> = {
            harness: r.harnessId,
            cwd,
            model: r.model ?? undefined,
            thinking: r.thinking || undefined,
            task: task!,
            taskName,
            refs: r.refs ?? [],
            requestId: baseRequestId,
          };
          try {
            receipt = await invokeStart(startReq, parentThreadId);
          } catch (e) {
            if (
              e instanceof HostError &&
              !e.transient &&
              startReq.thinking &&
              /HTTP 400/i.test(e.message) &&
              THINKING_ERROR_PATTERN.test(e.message)
            ) {
              downgradedThinking = true;
              receipt = await invokeStart(
                {
                  ...startReq,
                  thinking: undefined,
                  requestId: baseRequestId + "-nothink",
                },
                clearedStaleParent ? undefined : parentThreadId,
              );
            } else {
              throw e;
            }
          }
        }
        if (!receipt.threadId) throw Error("Host returned no Thread ID");
        await this.edit(tid, rid, (c, r, s) => {
          const patch: Partial<Run> = {
            threadId: receipt.threadId,
            nextAttemptAt: undefined,
            ...(receipt.turnId ? { turnId: receipt.turnId } : {}),
          };
          if (downgradedThinking) {
            patch.thinking = "";
            patch.downgradedThinking = true;
            patch.progressText = translate(
              r.locale ?? "en",
              "Thinking level unsupported for this model; retried with Auto",
              "当前模型不支持该思考等级，已自动降级为 Auto 重试",
            );
            if (r.attribution) {
              r.attribution = { ...r.attribution, reasoning_effort: "Auto" };
            }
          }
          update(c, r, patch);
          if (clearedStaleParent) {
            s.council_thread_id = null;
            if (s.moderator_config) s.moderator_config.threadId = null;
          }
          if (r.kind !== "panelist" && !s.council_thread_id) {
            s.council_thread_id = receipt.threadId;
            if (s.moderator_config) {
              s.moderator_config.threadId = receipt.threadId;
            } else {
              s.moderator_config = {
                threadId: receipt.threadId,
                harnessId: r.harnessId,
                model: r.model,
                thinking: r.thinking,
              };
            }
          }
          if (
            downgradedThinking &&
            r.kind !== "panelist" &&
            s.moderator_config &&
            s.moderator_config.harnessId === r.harnessId
          ) {
            s.moderator_config.thinking = "";
          }
          if (
            r.panelistId &&
            (!s.panelist_threads[r.panelistId] ||
              downgradedThinking ||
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
        const rawProgress = view.progress?.at(-1)?.text?.trim() || "";
        const progressMsg =
          !rawProgress
            ? "Thread " + view.status
            : /^\s*[\[{]/.test(rawProgress)
              ? translate(
                  r.locale ?? "en",
                  "Generating structured output…",
                  "正在生成结构化输出…",
                )
              : rawProgress;
        await this.activity(tid, rid, progressMsg);
        return;
      }
      let output = view.result?.text;
      let totalTurns: number | undefined = view.totalTurns;
      if (!output?.trim()) {
        const messages = await this.bridge.readThread(r.threadId, "messages"),
          turn = messages.turns?.[0];
        if (typeof messages.totalTurns === "number")
          totalTurns = messages.totalTurns;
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
      if (!output?.trim()) {
        const elapsedMs = Math.max(0, Date.now() - Date.parse(r.startedAt));
        const emptyColdStart =
          !r.continuing &&
          !r.cancelRequested &&
          (totalTurns === 0 ||
            view.turn === null ||
            (elapsedMs < 15_000 &&
              view.result?.availability === "unavailable" &&
              !view.result?.message));
        const retries = r.emptyRetries ?? 0;
        if (emptyColdStart && retries < 2) {
          const nextRetry = retries + 1;
          const delayMs = this.emptyRetryDelayMs;
          await this.edit(tid, rid, (c, run, s) => {
            if (!live(run) || run.cancelRequested) return;
            const deadThreadId = run.threadId;
            if (deadThreadId && s.council_thread_id === deadThreadId) {
              s.council_thread_id = null;
              if (s.moderator_config?.threadId === deadThreadId)
                s.moderator_config.threadId = null;
            }
            if (
              deadThreadId &&
              run.panelistId &&
              s.panelist_threads[run.panelistId]?.threadId === deadThreadId
            ) {
              s.panelist_threads[run.panelistId].threadId = null;
            }
            update(c, run, {
              status: "queued",
              threadId: null,
              turnId: undefined,
              previousTurnId: undefined,
              continuing: false,
              emptyRetries: nextRetry,
              nextAttemptAt: Date.now() + delayMs,
              progressText: translate(
                run.locale ?? "en",
                `Empty response from ${run.harnessId}; retrying (${nextRetry}/2)…`,
                `${run.harnessId} 返回空结果，正在自动重试 (${nextRetry}/2)…`,
              ),
            });
          });
          this.scheduleDeferredTick(delayMs + 25);
          return;
        }
        throw Error(
          view.result?.message || "Thread finished without a final response",
        );
      }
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
  private async end(
    tid: string,
    rid: string,
    status: "cancelled" | "failed",
    error: string,
  ) {
    const ended = await this.edit(tid, rid, (c, r) => {
      if (!live(r)) return null;
      update(c, r, {
        status,
        error: error.slice(0, 1024),
        finishedAt: now(),
        nextAttemptAt: undefined,
      });
      if (r.subAgendaId)
        c.patch("sub_agenda", r.subAgendaId, { current_activity: r.error });
      return { harnessId: r.harnessId, kind: r.kind };
    });
    if (ended && status === "failed") {
      await this.options.health?.recordFailure(ended.harnessId, error);
    }
    if (ended && !this.disposed) {
      await this.advanceCouncil(tid);
    }
  }
  private async ingest(tid: string, rid: string, text: string) {
    const completed = await this.edit(tid, rid, (c, r, s) => {
      if (!live(r) || r.cancelRequested) return null;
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
        this.applyModeratorPlan(c, s, tid, text);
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
      update(c, r, {
        status: "completed",
        finishedAt: now(),
        nextAttemptAt: undefined,
        progressText: undefined,
      });
      if (r.kind === "panelist") progress(c, r.subAgendaId!);
      return { harnessId: r.harnessId, locale: r.locale ?? "en" };
    });
    if (completed) {
      await this.options.health?.recordSuccess(completed.harnessId);
      if (!this.disposed) {
        await this.advanceCouncil(tid);
      }
    }
  }
  private applyModeratorPlan(
    c: Council,
    s: State,
    tid: string,
    text: string,
  ) {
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
          .filter(
            (x): x is string => typeof x === "string" && x.trim().length > 0,
          )
          .map((x) => x.trim().slice(0, 48))
          .slice(0, 5);
        if (tags.length) patch.domain_tags = tags;
      }
      if (Object.keys(patch).length) c.patch("topic", tid, patch);
    }
    s.auto_assign_roles = false;
    if (c.tree.protocol_id === "brainstorming" && parsedPlan) {
      const selected = normalizeBrainstormBranches(parsedPlan.selected_branches);
      const current = readBrainstormConfig(c.tree.metadata) ?? {
        branch_mode: "auto" as const,
        branches: [],
      };
      const effectiveSelected =
        selected.length > 0
          ? selected
          : current.branch_mode === "custom"
            ? current.branches
            : [];
      s.brainstorm = {
        ...current,
        ...(effectiveSelected.length
          ? { selected_branches: effectiveSelected }
          : {}),
      };
    }
    const preparedAgendas = prepareAgendasForCreate(plan.data, c, {
      dropUnknownDeps: true,
      sanitizeInvalid: true,
    });
    for (const [index, agenda] of preparedAgendas.entries()) {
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
  }
  async advanceCouncil(tid: string): Promise<void> {
    if (this.disposed) return;
    if (this.advancing.has(tid)) {
      this.pendingAdvance.add(tid);
      return;
    }
    this.advancing.add(tid);
    try {
      do {
        this.pendingAdvance.delete(tid);
        await this.advanceCouncilStep(tid);
      } while (!this.disposed && this.pendingAdvance.has(tid));
    } catch {
      // Keep durable topic state intact even if an automatic transition cannot fire.
    } finally {
      this.advancing.delete(tid);
      this.pendingAdvance.delete(tid);
    }
  }
  private async advanceCouncilStep(tid: string): Promise<void> {
    const t = await this.store.serial(() => this.store.load(tid));
    const s = state(t);
    const mode = effectiveAutoMode(s);
    if (
      this.disposed ||
      mode === "off" ||
      t.status === "archived" ||
      t.status === "completed" ||
      !path.isAbsolute(s.project_cwd) ||
      t.panelists.length === 0 ||
      t.agendas.length === 0
    )
      return;
    if (s.runs.some((r) => live(r) && r.kind === "plan")) return;

    const locale: Locale =
      [...s.runs].reverse().find((r) => r.locale)?.locale ?? "en";
    const protocol = protocols.find((p) => p.id === t.protocol_id);
    const panelistPhases = (protocol?.default_phases ?? ["opening"]).filter(
      (phase): phase is "opening" | "critique" | "rebuttal" =>
        phase !== "synthesis_request",
    );
    const firstPhase = panelistPhases[0] ?? "opening";
    const orderedAgendas = sortedByOrder(t.agendas);
    const allSubs = orderedAgendas.flatMap((a) => sortedByOrder(a.sub_agendas));
    const subById = new Map(allSubs.map((sub) => [sub.id, sub]));
    const depsDone = (sub: (typeof allSubs)[number]) =>
      sub.depends_on.every((dep) => subById.get(dep)?.status === "completed");

    if (mode === "opening_only") {
      if (hasDiscussions(t)) return;
      const firstAgenda = orderedAgendas.find((a) => a.sub_agendas.length > 0);
      const firstReady = firstAgenda
        ? sortedByOrder(firstAgenda.sub_agendas).filter(
            (sub) => sub.status === "pending" && depsDone(sub),
          )
        : [];
      const targets = firstReady.length
        ? firstReady
        : allSubs.filter((sub) => sub.status === "pending" && depsDone(sub)).slice(0, 1);
      if (!targets.length) return;
      await this.store.transaction(tid, (c) => {
        const st = state(c.tree);
        st.auto_dispatch = false;
        st.auto_mode = "off";
        c.emit("topic.updated", c.tree.id);
      });
      for (const sub of targets) {
        try {
          await this.dispatchRound(tid, sub.id, {
            round_type: firstPhase,
            locale,
          });
        } catch {
          // Leave other ready roots unaffected.
        }
      }
      return;
    }

    // Full-council state machine:
    // 1. Advance in-progress sub-agendas whose current round has settled.
    for (const sub of allSubs) {
      if (sub.status === "completed" || sub.dispatches.length === 0) continue;
      if (s.runs.some((r) => live(r) && r.subAgendaId === sub.id)) continue;
      if (
        hasBlockedFailure(
          s.runs,
          (r) => r.kind === "synthesis" && r.subAgendaId === sub.id,
        )
      )
        continue;

      const lastDispatch = sub.dispatches.at(-1)!;
      const roundRuns = s.runs.filter(
        (r) => r.kind === "panelist" && r.dispatchId === lastDispatch.id,
      );
      if (roundRuns.some((r) => live(r))) continue;

      const completedPanelists = new Set<string>(
        sub.contributions
          .filter((c) => c.dispatch_id === lastDispatch.id)
          .map((c) => c.panelist_id),
      );
      for (const r of roundRuns) {
        if (r.status === "completed" && r.panelistId)
          completedPanelists.add(r.panelistId);
      }
      if (completedPanelists.size === 0) {
        // Every seat failed in this round; pause and let the alert banner guide recovery.
        continue;
      }

      const nextPhase = panelistPhases[sub.dispatches.length];
      if (nextPhase) {
        const failedInRound = new Set<string>();
        for (const r of roundRuns) {
          if (
            (r.status === "failed" || r.status === "cancelled") &&
            r.panelistId &&
            !completedPanelists.has(r.panelistId)
          ) {
            failedInRound.add(r.panelistId);
          }
        }
        const healthyTargets = t.panelists
          .map((p) => p.id)
          .filter((pid) => !failedInRound.has(pid));
        const targetPanelists = healthyTargets.length
          ? healthyTargets
          : t.panelists.map((p) => p.id);
        const targetContributions = sub.contributions
          .filter((c) => c.dispatch_id === lastDispatch.id)
          .map((c) => c.id);
        try {
          await this.dispatchRound(tid, sub.id, {
            round_type: nextPhase,
            target_panelist_ids: targetPanelists,
            target_contribution_ids: targetContributions,
            locale,
          });
        } catch {
          // Ignore races with manual dispatch.
        }
      } else {
        try {
          await this.moderate("synthesis", tid, {
            subAgendaId: sub.id,
            allowFailedSlots: true,
            locale,
          });
        } catch {
          // Ignore races if synthesis is already active.
        }
      }
    }

    // 2. Dispatch newly unblocked pending sub-agendas (agenda-ordered wave with deadlock fallback).
    const agendaConcluded = (a: (typeof orderedAgendas)[number]) =>
      Boolean(a.conclusion_summary.trim() || a.report_id);
    const agendaDone = (a: (typeof orderedAgendas)[number]) =>
      a.sub_agendas.every((sub) => sub.status === "completed") &&
      (a.sub_agendas.length === 0 || agendaConcluded(a));
    const activeAgenda = orderedAgendas.find((a) => !agendaDone(a));
    let readySubs: typeof allSubs = [];
    if (activeAgenda) {
      readySubs = sortedByOrder(activeAgenda.sub_agendas).filter(
        (sub) =>
          sub.status === "pending" &&
          sub.dispatches.length === 0 &&
          depsDone(sub) &&
          !s.runs.some((r) => live(r) && r.subAgendaId === sub.id),
      );
      const activeAgendaHasWork =
        readySubs.length > 0 ||
        activeAgenda.sub_agendas.some(
          (sub) =>
            sub.status !== "completed" &&
            (sub.dispatches.length > 0 ||
              s.runs.some((r) => live(r) && r.subAgendaId === sub.id)),
        ) ||
        (activeAgenda.sub_agendas.length > 0 &&
          activeAgenda.sub_agendas.every((sub) => sub.status === "completed"));
      if (!activeAgendaHasWork) {
        readySubs = allSubs.filter(
          (sub) =>
            sub.status === "pending" &&
            sub.dispatches.length === 0 &&
            depsDone(sub) &&
            !s.runs.some((r) => live(r) && r.subAgendaId === sub.id),
        );
      }
    }
    for (const sub of readySubs) {
      try {
        await this.dispatchRound(tid, sub.id, {
          round_type: firstPhase,
          locale,
        });
      } catch {
        // Leave other ready sub-agendas unaffected.
      }
    }

    // 3. Conclude any agenda whose sub-agendas are all completed but lacks conclusion/report.
    for (const agenda of orderedAgendas) {
      if (agenda.sub_agendas.length === 0 || agendaConcluded(agenda))
        continue;
      if (!agenda.sub_agendas.every((sub) => sub.status === "completed"))
        continue;
      if (
        s.runs.some(
          (r) =>
            live(r) &&
            r.kind === "agenda_conclusion" &&
            r.agendaId === agenda.id,
        ) ||
        hasBlockedFailure(
          s.runs,
          (r) => r.kind === "agenda_conclusion" && r.agendaId === agenda.id,
        )
      )
        continue;
      try {
        await this.moderate("agenda_conclusion", tid, {
          agendaId: agenda.id,
          publishReport: true,
          locale,
        });
      } catch {
        // Ignore races if agenda conclusion is already active.
      }
    }

    // 4. Generate final report once all agendas are concluded.
    if (orderedAgendas.every((a) => agendaDone(a))) {
      const reportActiveOrBlocked =
        s.runs.some(
          (r) => live(r) && r.kind === "report" && !r.agendaId,
        ) ||
        hasBlockedFailure(
          s.runs,
          (r) => r.kind === "report" && !r.agendaId,
        );
      if (!reportActiveOrBlocked) {
        try {
          await this.moderate("report", tid, {
            completeTopic: true,
            locale,
          });
        } catch {
          // Ignore races if final report is already active.
        }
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
          nextAttemptAt: undefined,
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
  async waiveRun(tid: string, rid: string) {
    const waived = await this.edit(tid, rid, (c, r, s) => {
      if (c.tree.status === "archived")
        throw Error("Cannot waive a run in an archived council");
      if (
        !["cancelled", "failed"].includes(r.status) ||
        s.runs.some((x) => x.retryOf === rid)
      )
        throw Error("Waive the latest failed or cancelled attempt");
      update(c, r, { waived: true });
      return r;
    });
    await this.advanceCouncil(tid);
    return waived;
  }
  async retry(tid: string, rid: string, override?: RetryOverride) {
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
        waived,
        emptyRetries,
        nextAttemptAt,
        downgradedThinking,
        ...previous
      } = r;
      let nextHarnessId = previous.harnessId;
      let nextModel = previous.model;
      let nextThinking = previous.thinking;
      let nextAttribution = previous.attribution;
      if (r.kind === "panelist" && r.panelistId) {
        const seat = c.tree.panelists.find((p) => p.id === r.panelistId);
        const currentCfg = s.panelist_threads[r.panelistId];
        const resolved = config.parse({
          harnessId:
            override?.harnessId ??
            currentCfg?.harnessId ??
            seat?.provider ??
            previous.harnessId,
          model:
            override && "model" in override
              ? override.model
              : currentCfg
                ? currentCfg.model
                : previous.model,
          thinking:
            override && "thinking" in override
              ? (override.thinking ?? "")
              : currentCfg
                ? currentCfg.thinking
                : previous.thinking,
          threadId: null,
        });
        nextHarnessId = resolved.harnessId;
        nextModel = resolved.model;
        nextThinking = resolved.thinking;
        if (override) {
          s.panelist_threads[r.panelistId] = resolved;
        }
        if (seat) {
          const modelDisplay =
            override && "model" in override
              ? typeof resolved.model === "string"
                ? resolved.model
                : (resolved.model?.id ?? "")
              : seat.model ||
                (typeof resolved.model === "string"
                  ? resolved.model
                  : (resolved.model?.id ?? ""));
          nextAttribution = {
            panelist_name: seat.name,
            role: seat.role,
            provider: override?.harnessId ?? (seat.provider || resolved.harnessId),
            model: modelDisplay,
            reasoning_effort:
              override && "thinking" in override
                ? resolved.thinking || "Auto"
                : seat.reasoning_effort,
            subscription: seat.subscription,
          };
        }
      } else {
        const currentCfg = s.moderator_config;
        const resolved = config.parse({
          harnessId:
            override?.harnessId ??
            currentCfg?.harnessId ??
            c.tree.moderator.provider ??
            previous.harnessId,
          model:
            override && "model" in override
              ? override.model
              : currentCfg
                ? currentCfg.model
                : previous.model,
          thinking:
            override && "thinking" in override
              ? (override.thinking ?? "")
              : currentCfg
                ? currentCfg.thinking
                : previous.thinking,
          threadId: currentCfg?.threadId ?? null,
        });
        nextHarnessId = resolved.harnessId;
        nextModel = resolved.model;
        nextThinking = resolved.thinking;
        if (override) {
          s.moderator_config = { ...resolved, threadId: null };
        }
      }
      const next: Run = {
        ...previous,
        harnessId: nextHarnessId,
        model: nextModel,
        thinking: nextThinking,
        ...(nextAttribution ? { attribution: nextAttribution } : {}),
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
    clearTimeout(this.deferTimer);
    this.deferTimer = undefined;
    clearTimeout(this.recoverTimer);
    this.recoverTimer = undefined;
    this.bridge.dispose();
    await this.cycle;
    await this.recovery;
    await Promise.allSettled(this.inFlight.values());
    await this.store.drain();
  }
}
