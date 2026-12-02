import {
  fields,
  id,
  models,
  now,
  reportHead,
  uid,
  type Kind,
  type Topic,
  type Agenda,
  type SubAgenda,
  type Dispatch,
  type Contribution,
  type Report,
  type Archive,
  type Card,
} from "./models.ts";
import { protocols } from "./protocols.ts";
import { htmlToMarkdown, renderReport } from "./rendering.ts";

type Pins = {
  _progress: number | null;
  _activity: string | null;
  _status: boolean;
};
export type StoredSub = Omit<SubAgenda, "dispatches"> &
  Pins & { dispatches: Omit<Dispatch, "contributions">[] };
type StoredAgenda = Omit<Agenda, "sub_agendas"> &
  Pins & { sub_agendas: StoredSub[] };
export type StoredTopic = Omit<
  Topic,
  "agendas" | keyof import("./models.ts").Counts
> &
  Pins & { agendas: StoredAgenda[] };
type Rows = {
  topic: StoredTopic;
  agenda: StoredAgenda;
  sub_agenda: StoredSub;
  dispatch: Omit<Dispatch, "contributions">;
  contribution: Contribution;
  report: Report;
};
type Row = Rows[Kind];
type ProgressRow = StoredTopic | StoredAgenda | StoredSub;
type Input = Record<string, unknown>;
export const input = (v: unknown): Input => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error("Expected an object");
  return v as Input;
};
export const active = (status: string) =>
  ["dispatching", "in_progress", "critiquing"].includes(status);
export function meanPercent(sum: number, n: number) {
  const floor = Math.floor(sum / n);
  return (sum % n) * 2 === n ? floor + (floor % 2) : Math.round(sum / n);
}
function settle(row: ProgressRow) {
  row.completed_at = ["completed", "archived"].includes(row.status)
    ? row.completed_at || now()
    : null;
}
function progress(row: ProgressRow, supplied: Input, kind: Kind) {
  if (kind !== "sub_agenda") {
    if ("progress_pct" in supplied)
      row._progress = supplied.progress_pct as number | null;
    if ("current_activity" in supplied)
      row._activity = row.current_activity || null;
    if (kind === "agenda" && "status" in supplied)
      row._status = row.status !== "pending";
    row.progress_pct = row._progress ?? row.progress_pct;
  }
  if (
    row.progress_pct == null ||
    ("status" in supplied &&
      !("progress_pct" in supplied) &&
      row._progress == null)
  ) {
    if (["completed", "archived"].includes(row.status)) row.progress_pct = 100;
    else if (
      ["pending", "draft"].includes(row.status) ||
      row.progress_pct == null
    )
      row.progress_pct = 0;
  }
  row.current_activity ||= "";
  settle(row);
}
function publicProgress<T extends ProgressRow>(row: T) {
  const { _progress, _activity, _status, ...rest } = row;
  return {
    ...rest,
    ...("synthesis_summary" in row
      ? {}
      : {
          pinned_fields: [
            ...(_progress === null ? [] : ["progress_pct"]),
            ...(_activity ? ["current_activity"] : []),
            ...(_status ? ["status"] : []),
          ],
        }),
  };
}
export function validateDependencies(t: StoredTopic) {
  const subs = t.agendas.flatMap((a) => a.sub_agendas);
  const degrees = new Map(subs.map((s) => [s.id, new Set(s.depends_on).size]));
  const dependents = new Map<string, string[]>();
  for (const s of subs)
    for (const dep of new Set(s.depends_on)) {
      if (!degrees.has(dep))
        throw Error("Dependencies must belong to the topic");
      if (!dependents.has(dep)) dependents.set(dep, []);
      dependents.get(dep)!.push(s.id);
    }
  const ready = subs.filter((s) => !degrees.get(s.id)).map((s) => s.id);
  for (let i = 0; i < ready.length; i++)
    for (const next of dependents.get(ready[i]) ?? []) {
      const n = degrees.get(next)! - 1;
      degrees.set(next, n);
      if (!n) ready.push(next);
    }
  if (ready.length !== subs.length)
    throw Error("Sub-agenda dependencies contain a cycle");
}
export class Council {
  reportLocale = "en";
  tree!: StoredTopic;
  readonly events: { type: string; resource_id: string }[] = [];
  readonly insertedIds: string[] = [];
  private readonly rows = new Map<string, { kind: Kind; row: Row }>();
  private readonly globalIds: ReadonlySet<string>;
  constructor(tree?: StoredTopic, globalIds?: ReadonlySet<string>) {
    this.globalIds = globalIds ?? new Set();
    if (!tree) return;
    this.tree = tree;
    this.index("topic", tree);
    for (const a of tree.agendas) {
      this.index("agenda", a);
      for (const s of a.sub_agendas) {
        this.index("sub_agenda", s);
        for (const d of s.dispatches) this.index("dispatch", d);
        for (const c of s.contributions) this.index("contribution", c);
      }
    }
    for (const r of tree.reports) this.index("report", r);
  }
  isIdTaken(key: string): boolean {
    return this.rows.has(key) || this.globalIds.has(key);
  }
  mintId(preferred?: unknown, extraTaken?: Set<string>): string {
    const raw = typeof preferred === "string" ? preferred.trim() : "";
    const taken = (key: string) =>
      this.isIdTaken(key) || Boolean(extraTaken?.has(key));
    if (raw && id.safeParse(raw).success && !taken(raw)) {
      extraTaken?.add(raw);
      return raw;
    }
    const slug = raw
      .replace(/[^a-zA-Z0-9_.-]+/g, "-")
      .replace(/^[^a-zA-Z0-9]+/, "")
      .replace(/[-_.]+$/, "")
      .slice(0, 60);
    let candidate = slug ? `${slug}-${uid().slice(0, 8)}` : uid();
    while (taken(candidate) || !id.safeParse(candidate).success) {
      candidate = uid();
    }
    extraTaken?.add(candidate);
    return candidate;
  }
  private index<K extends Kind>(kind: K, row: Rows[K]) {
    if (this.rows.has(row.id)) throw Error("Resource ID already exists");
    this.rows.set(row.id, { kind, row });
  }
  get<K extends Kind>(kind: K, id: unknown): Rows[K] {
    const found = typeof id === "string" && this.rows.get(id);
    if (!found || found.kind !== kind)
      throw Error("Unknown " + kind + " in this topic");
    return found.row as Rows[K];
  }
  emit(type: string, resource_id: string) {
    this.events.push({ type, resource_id });
  }
  references<K extends Kind>(kind: K, row: Rows[K]) {
    if (
      kind === "topic" &&
      !protocols.some((p) => p.id === this.tree.protocol_id)
    )
      throw Error("Unknown discussion protocol");
    if (kind === "topic" || kind === "agenda") {
      const rid =
        "final_report_id" in row
          ? row.final_report_id
          : (row as StoredAgenda).report_id;
      if (
        rid &&
        this.get("report", rid).agenda_id !== (kind === "topic" ? null : row.id)
      )
        throw Error("Report belongs to a different council or agenda");
    }
    if (kind === "report" && (row as Report).agenda_id)
      this.get("agenda", (row as Report).agenda_id);
    if (
      "target_panelist_ids" in row &&
      row.target_panelist_ids.some(
        (id) => !this.tree.panelists.some((p) => p.id === id),
      )
    )
      throw Error("Unknown target panelist");
    if ("panelist_id" in row) {
      const panel = this.tree.panelists,
        p = panel.find((p) => p.id === row.panelist_id);
      if (panel.length && !p) throw Error("Unknown panelist");
      if (p) {
        row.panelist_name ||= p.name;
        for (const key of [
          "model",
          "provider",
          "subscription",
          "reasoning_effort",
          "role",
        ] as const)
          row[key] ||= p[key];
      }
      for (const id of row.target_contribution_ids) {
        if (id === row.id) throw Error("Invalid self response target");
        this.get("contribution", id);
      }
      if (row.dispatch_id) {
        const d = this.get("dispatch", row.dispatch_id);
        if (
          d.sub_agenda_id !== row.sub_agenda_id ||
          d.round_number !== row.round_number
        )
          throw Error("Dispatch does not match sub-agenda and round");
      }
    }
  }
  create<K extends Kind>(
    kind: K,
    value: unknown,
    parentId?: string,
    finish = true,
  ): Rows[K] {
    const raw = input(value),
      parsed = models[kind].parse(raw),
      stamp = now();
    // Fields common to stored rows are added after validating only the author's input.
    const row = {
      ...parsed,
      created_at: stamp,
      updated_at: stamp,
    } as unknown as Rows[K];
    if (kind === "topic") {
      if (this.tree) throw Error("Topic already exists");
      this.tree = Object.assign(row as StoredTopic, {
        agendas: [],
        reports: [],
        archives: [],
      });
    } else {
      Object.assign(row, { topic_id: this.tree.id });
      if (kind === "agenda" || kind === "report") this.get("topic", parentId);
      if (kind === "agenda" || kind === "sub_agenda") {
        const ordered = row as StoredAgenda | StoredSub;
        const parent =
          kind === "agenda" ? this.tree : this.get("agenda", parentId);
        const siblings =
          "agendas" in parent ? parent.agendas : parent.sub_agendas;
        ordered.order_index ??=
          siblings.reduce(
            (max, s) => Math.max(max, s.order_index ?? 0),
            siblings.length ? -Infinity : 0,
          ) + 1;
        ordered.code ||=
          ("code" in parent ? parent.code + "." : "A") + ordered.order_index;
        if (kind === "agenda")
          this.tree.agendas.push(
            Object.assign(ordered, { sub_agendas: [] }) as StoredAgenda,
          );
        else
          (parent as StoredAgenda).sub_agendas.push(
            Object.assign(ordered, {
              agenda_id: parent.id,
              contributions: [],
              dispatches: [],
            }) as StoredSub,
          );
      } else if (kind === "dispatch" || kind === "contribution") {
        const s = this.get("sub_agenda", parentId);
        Object.assign(row, { agenda_id: s.agenda_id, sub_agenda_id: s.id });
        if (kind === "dispatch") s.dispatches.push(row as Rows["dispatch"]);
        else s.contributions.push(row as Contribution);
      }
    }
    if (["topic", "agenda", "sub_agenda"].includes(kind)) {
      Object.assign(row, { _progress: null, _activity: null, _status: false });
      progress(row as ProgressRow, raw, kind);
    }
    this.index(kind, row);
    this.insertedIds.push(row.id);
    this.references(kind, row);
    if (kind === "report") {
      const r = row as Report & { set_as_primary?: boolean };
      r.report_type ??= r.agenda_id ? "agenda" : "final";
      r.format = r.html_content ? "html" : "markdown";
      if (r.html_content) {
        r.source_html = r.html_content;
        if (!r.markdown_content?.trim()) {
          const derived = htmlToMarkdown(r.html_content);
          if (derived) r.markdown_content = derived;
        }
      }
      r.html_content = renderReport(r, this.tree.title, this.reportLocale);
      if (r.set_as_primary && r.report_type !== "custom") {
        const owner = r.agenda_id ? this.get("agenda", r.agenda_id) : this.tree;
        if ("report_id" in owner) owner.report_id = r.id;
        else owner.final_report_id = r.id;
        owner.updated_at = stamp;
      }
      delete r.set_as_primary;
      this.tree.reports.push(r);
    }
    this.emit(
      kind +
        "." +
        (kind === "report"
          ? "published"
          : ["dispatch", "contribution"].includes(kind)
            ? "created"
            : "updated"),
      row.id,
    );
    // Keep the original field presence for nested pins and generated IDs.
    if (kind === "topic")
      for (const a of (raw.agendas ?? []) as Input[])
        this.create("agenda", a, row.id, false);
    if (kind === "agenda")
      for (const s of (raw.sub_agendas ?? []) as Input[])
        this.create("sub_agenda", s, row.id, false);
    if (finish) {
      validateDependencies(this.tree);
      this.rollup();
    }
    return row;
  }
  patch<K extends Kind>(kind: K, key: string, value: unknown): Rows[K] {
    const row = this.get(kind, key),
      patch = { ...input(value) },
      shape = fields[kind];
    for (const field of Object.keys(patch)) {
      if (
        !Object.hasOwn(shape, field) ||
        ["id", "agendas", "sub_agendas"].includes(field) ||
        (kind === "contribution" &&
          !["summary", "key_points", "stance_tags"].includes(field))
      )
        throw Error("Unsupported patch field: " + field);
    }
    if (["topic", "agenda"].includes(kind) && patch.progress_pct === "")
      patch.progress_pct = null;
    if (
      kind === "agenda" &&
      "status" in patch &&
      (patch.status == null || patch.status === "")
    )
      patch.status = "pending";
    const base = Object.fromEntries(
      Object.keys(shape)
        .filter(
          (k) =>
            k !== "agendas" && k !== "sub_agendas" && Object.hasOwn(row, k),
        )
        .map((k) => [k, Reflect.get(row, k)]),
    );
    const validated = models[kind].parse({ ...base, ...patch });
    for (const k of Object.keys(patch))
      Reflect.set(row, k, Reflect.get(validated, k));
    this.references(kind, row);
    if (kind === "topic" && "panelists" in patch) {
      const ids = new Set(this.tree.panelists.map((p) => p.id));
      for (const { row: r } of this.rows.values()) {
        if (
          ("target_panelist_ids" in r &&
            r.target_panelist_ids.some((id) => !ids.has(id))) ||
          ("panelist_id" in r && !ids.has(r.panelist_id))
        )
          throw Error(
            "Keep panelists referenced by previously published discussion",
          );
      }
    }
    if ("_progress" in row) progress(row, patch, kind);
    if ("depends_on" in patch) validateDependencies(this.tree);
    row.updated_at = now();
    this.rollup();
    this.emit(kind + ".updated", key);
    return row;
  }
  rollup() {
    const t = this.tree,
      activities: string[] = [];
    for (const a of t.agendas) {
      const before = [
        a.progress_pct,
        a.current_activity,
        a.status,
        a.completed_at,
      ];
      const children = a.sub_agendas,
        activity = children
          .filter((s) => active(s.status))
          .map((s) => s.current_activity || s.title);
      if (children.length) {
        if (a._progress === null)
          a.progress_pct = meanPercent(
            children.reduce((sum, s) => sum + s.progress_pct, 0),
            children.length,
          );
        if (!a._status)
          a.status = children.every((s) => s.status === "completed")
            ? "completed"
            : children.some((s) => s.status !== "pending")
              ? "in_progress"
              : "pending";
      }
      a.current_activity = a._activity || activity.join(" · ");
      settle(a);
      if (active(a.status) || activity.length)
        activities.push(
          a.title + (a.current_activity ? " / " + a.current_activity : ""),
        );
      if (
        before.some(
          (v, i) =>
            v !==
            [a.progress_pct, a.current_activity, a.status, a.completed_at][i],
        )
      ) {
        a.updated_at = now();
        this.emit("agenda.updated", a.id);
      }
    }
    const prev = t.progress_pct,
      activity = t.current_activity;
    if (t._progress === null && t.agendas.length)
      t.progress_pct = meanPercent(
        t.agendas.reduce((n, a) => n + a.progress_pct, 0),
        t.agendas.length,
      );
    t.current_activity = t._activity || activities.join(" · ");
    t.updated_at = now();
    if (t.progress_pct !== prev || activity !== t.current_activity)
      this.emit("topic.updated", t.id);
  }
}
function counts(t: StoredTopic) {
  const subs = t.agendas.flatMap((a) => a.sub_agendas);
  return {
    agenda_count: t.agendas.length,
    completed_agendas: t.agendas.filter((a) => a.status === "completed").length,
    sub_agenda_count: subs.length,
    completed_sub_agendas: subs.filter((s) => s.status === "completed").length,
    contribution_count: subs.reduce((n, s) => n + s.contributions.length, 0),
    report_count: t.reports.length,
    archive_count: t.archives.length,
    active_agendas: t.agendas
      .filter((a) => active(a.status))
      .map((a) => a.title),
  };
}
const ordered = <T extends { order_index: number | null }>(rows: T[]) =>
  [...rows].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
// Match the reader’s character count without allocating an array of every code point.
function characters(text: string) {
  let count = text.length;
  const pairs = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
  while (pairs.test(text)) count--;
  return count;
}
function fullReport({ has_markdown, has_html, ...rest }: Report): Report {
  return rest;
}
export function hydrate(
  t: StoredTopic,
  reportContent = false,
  embedDispatchContributions = true,
): Topic {
  return {
    ...publicProgress(t),
    ...counts(t),
    reports: reportContent
      ? t.reports.map(fullReport)
      : t.reports.map(reportHead),
    agendas: ordered(t.agendas).map((a) => ({
      ...publicProgress(a),
      sub_agendas: ordered(a.sub_agendas).map((s) => {
        const replies = embedDispatchContributions
          ? Map.groupBy(s.contributions, (c) => c.dispatch_id)
          : null;
        return {
          ...publicProgress(s),
          dispatches: s.dispatches.map((d) => ({
            ...d,
            contributions: replies ? (replies.get(d.id) ?? []) : [],
          })),
        };
      }),
    })),
  };
}
export function topicSummary(t: StoredTopic) {
  return {
    ...publicProgress(t),
    ...counts(t),
    reports: t.reports.map(reportHead),
    agendas: ordered(t.agendas).map((a) => ({
      ...publicProgress(a),
      sub_agendas: ordered(a.sub_agendas).map((s) => {
        const replyIds = new Map<string, string[]>();
        for (const c of s.contributions) {
          if (!c.dispatch_id) continue;
          const list = replyIds.get(c.dispatch_id);
          if (list) list.push(c.id);
          else replyIds.set(c.dispatch_id, [c.id]);
        }
        return {
          ...publicProgress(s),
          contributions: s.contributions.map((c) => ({
            ...c,
            full_content: "",
            full_content_length: characters(c.full_content),
          })),
          dispatches: s.dispatches.map((d) => ({
            ...d,
            prompt_full: "",
            prompt_full_length: characters(d.prompt_full),
            contribution_ids: replyIds.get(d.id) ?? [],
          })),
        };
      }),
    })),
  };
}
export function toCard(t: StoredTopic): Card {
  const host = input(t.metadata.codexhost ?? {});
  const {
    id,
    title,
    subtitle,
    status,
    protocol_id,
    progress_pct,
    domain_tags,
    updated_at,
    created_at,
    panelists,
    final_report_id,
  } = t;
  const rawThreads =
    host.panelist_threads &&
    typeof host.panelist_threads === "object" &&
    !Array.isArray(host.panelist_threads)
      ? (host.panelist_threads as Record<string, unknown>)
      : {};
  const panelist_bindings: Record<
    string,
    { harnessId: string; threadId: string | null }
  > = {};
  for (const p of panelists) {
    const entry = rawThreads[p.id];
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>;
      const harnessId =
        typeof rec.harnessId === "string" && rec.harnessId.trim()
          ? rec.harnessId.trim()
          : p.provider;
      if (harnessId) {
        panelist_bindings[p.id] = {
          harnessId,
          threadId:
            typeof rec.threadId === "string" && rec.threadId.trim()
              ? rec.threadId
              : null,
        };
      }
    } else if (p.provider) {
      panelist_bindings[p.id] = { harnessId: p.provider, threadId: null };
    }
  }
  for (const [pid, entry] of Object.entries(rawThreads)) {
    if (Object.hasOwn(panelist_bindings, pid)) continue;
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>;
      if (typeof rec.harnessId === "string" && rec.harnessId.trim()) {
        panelist_bindings[pid] = {
          harnessId: rec.harnessId.trim(),
          threadId:
            typeof rec.threadId === "string" && rec.threadId.trim()
              ? rec.threadId
              : null,
        };
      }
    }
  }
  const has_final_report = Boolean(
    final_report_id || t.reports.some((r) => r.report_type === "final"),
  );
  const latest_report_title = t.reports.length ? t.reports.at(-1)!.title : null;
  const rawRuns = Array.isArray(host.runs)
    ? (host.runs as Record<string, unknown>[])
    : [];
  const modCfg =
    host.moderator_config &&
    typeof host.moderator_config === "object" &&
    !Array.isArray(host.moderator_config)
      ? (host.moderator_config as Record<string, unknown>)
      : null;
  const explicitCouncilThread =
    typeof host.council_thread_id === "string" && host.council_thread_id.trim()
      ? host.council_thread_id.trim()
      : typeof modCfg?.threadId === "string" && modCfg.threadId.trim()
        ? modCfg.threadId.trim()
        : null;
  const moderatorRunThread =
    rawRuns.find(
      (r) =>
        r?.kind === "plan" &&
        typeof r.threadId === "string" &&
        r.threadId.trim(),
    )?.threadId ??
    rawRuns.find(
      (r) =>
        r?.kind !== "panelist" &&
        typeof r?.threadId === "string" &&
        r.threadId.trim(),
    )?.threadId ??
    null;
  const council_thread_id =
    explicitCouncilThread ||
    (typeof moderatorRunThread === "string" && moderatorRunThread.trim()
      ? moderatorRunThread.trim()
      : null);

  const subByThread = new Map<
    string,
    {
      threadId: string;
      label: string;
      harnessId: string;
      kind: "panelist" | "moderator";
      status: string;
    }
  >();
  for (const r of rawRuns) {
    const tid = typeof r?.threadId === "string" ? r.threadId.trim() : "";
    if (!tid || tid === council_thread_id) continue;
    const isPanelist = r?.kind === "panelist";
    const pid = typeof r?.panelistId === "string" ? r.panelistId : "";
    const seat = pid ? panelists.find((p) => p.id === pid) : undefined;
    const attr =
      r?.attribution &&
      typeof r.attribution === "object" &&
      !Array.isArray(r.attribution)
        ? (r.attribution as Record<string, unknown>)
        : null;
    const baseName = String(attr?.panelist_name || seat?.name || pid || "Expert");
    const role = String(attr?.role || seat?.role || "").trim();
    const label = isPanelist
      ? role && !baseName.includes(role)
        ? `${baseName} · ${role}`
        : baseName
      : String(
          (t.moderator.name || "Moderator") +
            (typeof r?.kind === "string" ? " · " + r.kind : ""),
        );
    subByThread.set(tid, {
      threadId: tid,
      label: label.slice(0, 120),
      harnessId: String(r?.harnessId || seat?.provider || ""),
      kind: isPanelist ? "panelist" : "moderator",
      status: String(r?.status || "completed"),
    });
  }
  for (const [pid, binding] of Object.entries(panelist_bindings)) {
    const tid = binding.threadId?.trim();
    if (!tid || tid === council_thread_id || subByThread.has(tid)) continue;
    const seat = panelists.find((p) => p.id === pid);
    const baseName = seat?.name || pid;
    const label = seat?.role ? `${baseName} · ${seat.role}` : baseName;
    subByThread.set(tid, {
      threadId: tid,
      label: label.slice(0, 120),
      harnessId: binding.harnessId,
      kind: "panelist",
      status: "completed",
    });
  }
  const sub_threads = [...subByThread.values()].slice(0, 24);
  return {
    id,
    title,
    subtitle,
    status,
    protocol_id,
    progress_pct,
    domain_tags,
    updated_at,
    created_at,
    panelists,
    final_report_id,
    ...counts(t),
    description: t.description.slice(0, 2048),
    current_activity: t.current_activity.slice(0, 512),
    projectCwd: String(host.project_cwd ?? ""),
    projectLabel: String(host.project_label ?? ""),
    latest_archive: t.archives.at(-1) ?? null,
    activeRunCount: rawRuns.filter(
      (r) => r?.status === "queued" || r?.status === "running",
    ).length,
    panelist_bindings,
    has_final_report,
    latest_report_title,
    council_thread_id,
    sub_threads,
  };
}

export function prepareAgendasForCreate(
  agendas: unknown[],
  council: Council,
  options: {
    taken?: Set<string>;
    dropUnknownDeps?: boolean;
    sanitizeInvalid?: boolean;
  } = {},
): unknown[] {
  const taken = options.taken ?? new Set<string>();
  const existingSubs = new Set(
    council.tree
      ? council.tree.agendas.flatMap((a) => a.sub_agendas.map((s) => s.id))
      : [],
  );
  const subIdMap = new Map<string, string>();
  const pickId = (preferred: unknown): string | undefined => {
    if (preferred === undefined || preferred === null) return undefined;
    const raw = typeof preferred === "string" ? preferred.trim() : "";
    const valid = Boolean(raw && id.safeParse(raw).success);
    if (!valid) {
      return options.sanitizeInvalid ? council.mintId(raw, taken) : undefined;
    }
    if (!council.isIdTaken(raw) && !taken.has(raw)) {
      taken.add(raw);
      return raw;
    }
    return council.mintId(raw, taken);
  };

  type PassEntry = {
    raw: unknown;
    agendaId?: string;
    subs?: { raw: unknown; subId?: string }[];
  };
  const pass1: PassEntry[] = agendas.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { raw: item };
    }
    const rec = item as Record<string, unknown>;
    const agendaId = pickId(rec.id);
    if (!Array.isArray(rec.sub_agendas)) {
      return { raw: item, agendaId };
    }
    const subs = rec.sub_agendas.map((sub) => {
      if (!sub || typeof sub !== "object" || Array.isArray(sub)) {
        return { raw: sub };
      }
      const srec = sub as Record<string, unknown>;
      const rawSubId = typeof srec.id === "string" ? srec.id.trim() : "";
      const subId = pickId(srec.id);
      if (rawSubId && subId && !subIdMap.has(rawSubId)) {
        subIdMap.set(rawSubId, subId);
      }
      return { raw: sub, subId };
    });
    return { raw: item, agendaId, subs };
  });

  return pass1.map((entry) => {
    if (!entry.raw || typeof entry.raw !== "object" || Array.isArray(entry.raw))
      return entry.raw;
    const rec: Record<string, unknown> = {
      ...(entry.raw as Record<string, unknown>),
    };
    if (entry.agendaId !== undefined) rec.id = entry.agendaId;
    if (entry.subs) {
      rec.sub_agendas = entry.subs.map((subEntry) => {
        if (
          !subEntry.raw ||
          typeof subEntry.raw !== "object" ||
          Array.isArray(subEntry.raw)
        )
          return subEntry.raw;
        const srec: Record<string, unknown> = {
          ...(subEntry.raw as Record<string, unknown>),
        };
        if (subEntry.subId !== undefined) srec.id = subEntry.subId;
        if (Array.isArray(srec.depends_on)) {
          const seenDeps = new Set<string>();
          const remapped: unknown[] = [];
          for (const dep of srec.depends_on) {
            if (typeof dep !== "string") {
              if (!options.dropUnknownDeps) remapped.push(dep);
              continue;
            }
            const trimmed = dep.trim();
            if (!trimmed) continue;
            const resolved =
              subIdMap.get(trimmed) ??
              (existingSubs.has(trimmed)
                ? trimmed
                : options.dropUnknownDeps
                  ? ""
                  : trimmed);
            if (!resolved) continue;
            if (options.dropUnknownDeps && resolved === subEntry.subId)
              continue;
            if (seenDeps.has(resolved)) continue;
            seenDeps.add(resolved);
            remapped.push(resolved);
          }
          srec.depends_on = remapped;
        }
        return srec;
      });
    }
    return rec;
  });
}

export function dedupePanelistIds(
  panelists: unknown[],
  panelistThreads?: Record<string, unknown>,
): { panelists: unknown[]; panelistThreads?: Record<string, unknown> } {
  const seen = new Set<string>();
  const nextThreads = panelistThreads ? { ...panelistThreads } : undefined;
  const out = panelists.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const rec = { ...(item as Record<string, unknown>) };
    const rawId = typeof rec.id === "string" ? rec.id.trim() : "";
    if (!rawId || !id.safeParse(rawId).success || seen.has(rawId)) {
      const slug = rawId
        .replace(/[^a-zA-Z0-9_.-]+/g, "-")
        .replace(/^[^a-zA-Z0-9]+/, "")
        .replace(/[-_.]+$/, "")
        .slice(0, 60);
      let nextId = slug ? `${slug}-${uid().slice(0, 8)}` : uid();
      while (seen.has(nextId)) nextId = uid();
      seen.add(nextId);
      if (nextThreads && rawId && Object.hasOwn(nextThreads, rawId) && !Object.hasOwn(nextThreads, nextId)) {
        nextThreads[nextId] = nextThreads[rawId];
      }
      rec.id = nextId;
    } else {
      seen.add(rawId);
    }
    return rec;
  });
  return { panelists: out, panelistThreads: nextThreads };
}
