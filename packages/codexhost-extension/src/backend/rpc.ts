import { resolveLocale } from "../shared/i18n.ts";
import {
  BRAINSTORM_BRANCH_IDS,
  detectBrainstormBranches,
  normalizeBrainstormBranches,
  type BrainstormBranchId,
} from "../shared/brainstorming.ts";
import { splitPrompt, type CouncilProtocolId } from "../shared/command.ts";
import {
  markdownReport,
  publicationHtml,
  REPORT_RENDERER_VERSION,
} from "./domain/rendering.ts";
import { sameAssignment } from "../shared/agents.ts";
import { recommendPanel } from "./smart-panel.ts";
import path from "node:path";
import { z } from "zod";
import { jsonBytes } from "./json-bytes.ts";
import { Store, resolveDataDir, archivePath } from "./storage.ts";
import { CodexHostBridge, modelRef } from "./codexhost-bridge.ts";
import { Orchestrator, type AutoMode } from "./orchestrator.ts";
import {
  HarnessHealthTracker,
  parseExcludedHarnesses,
} from "./harness-health.ts";
import {
  Council,
  dedupePanelistIds,
  hydrate,
  input,
  prepareAgendasForCreate,
  topicSummary,
} from "./domain/council.ts";
import {
  id,
  json,
  now,
  reportHead,
  uid,
  type ChairInterjection,
  type Kind,
  type Json,
} from "./domain/models.ts";
import { capabilities } from "./domain/protocols.ts";
import {
  snapshot,
  archiveZip,
  exportStandaloneHtml,
  exportMarkdownBundle,
  restoreArchive,
  inspectArchiveZip,
} from "./domain/archives.ts";

const handlers = [
  "capabilities",
  "codexhost/status",
  "codexhost/projects",
  "codexhost/threads",
  "codexhost/thread-titles",
  "codexhost/agents",
  "codexhost/harnesses",
  "codexhost/harness-inspect",
  "topics/list",
  "topics/listPage",
  "topics/create",
  "topics/get",
  "topics/body",
  "topics/bodies",
  "topics/update",
  "topics/delete",
  "agendas/create",
  "agendas/update",
  "sub-agendas/create",
  "sub-agendas/update",
  "dispatches/create",
  "contributions/create",
  "contributions/update",
  "reports/publish",
  "reports/get",
  "archives/create",
  "archives/list",
  "archives/download-chunk",
  "exports/download-chunk",
  "archives/import-begin",
  "archives/import-chunk",
  "archives/import-commit",
  "events/since",
  "council/dispatch-round",
  "council/synthesize-sub-agenda",
  "council/conclude-agenda",
  "council/generate-report",
  "council/plan-topic",
  "council/recommend-panel",
  "council/convene",
  "council/mobile-convene",
  "council/interject",
  "council/set-auto-dispatch",
  "council/cancel-run",
  "council/retry-run",
  "council/waive-run",
  "council/runs",
  "transfers/release",
] as const;
export const methods = [...handlers, "operations/get"].map(
  (m) => "althing/" + m,
);
const configs = z
  .object({
    harnessId: z.string().min(1),
    model: z.union([z.string(), modelRef]).nullable().optional(),
    thinking: z.string().optional(),
    threadId: z.string().nullable().optional(),
  })
  .strict();
const autoModeSchema = z.enum(["off", "opening_only", "full_council"]);
const protocolEnum = z.enum([
  "council-standard",
  "adversarial-debate",
  "rapid-panel",
  "brainstorming",
]);
const brainstormBranchEnum = z.enum([
  "scamper",
  "six-hats",
  "reverse-premortem",
  "analogical-cross",
  "crazy-moonshots",
  "rapid-validation",
] as [BrainstormBranchId, ...BrainstormBranchId[]]);
const brainstormConfigSchema = z
  .object({
    branch_mode: z.enum(["auto", "custom"]).default("auto"),
    branches: z.array(brainstormBranchEnum).max(BRAINSTORM_BRANCH_IDS.length).default([]),
    selected_branches: z
      .array(brainstormBranchEnum)
      .max(BRAINSTORM_BRANCH_IDS.length)
      .optional(),
  })
  .strict();
const hostConfig = z
  .object({
    project_cwd: z.string().optional(),
    project_label: z.string().optional(),
    panelist_threads: z.record(id, configs).optional(),
    moderator_config: configs.nullable().optional(),
    moderator_display: z
      .object({ role: z.string(), reasoning_effort: z.string() })
      .nullable()
      .optional(),
    auto_dispatch: z.boolean().optional(),
    auto_mode: autoModeSchema.optional(),
    auto_assign_roles: z.boolean().optional(),
    brainstorm: brainstormConfigSchema.nullable().optional(),
  })
  .strict();
function metadata(value: unknown, existing?: Json) {
  const data = z.record(json).parse(value),
    previous = existing ? input(existing) : {};
  if (data.codexhost !== undefined) {
    const host = hostConfig.parse(data.codexhost);
    if (existing) {
      const keepThread = (next: z.infer<typeof configs>, old: unknown) => {
        const prior = configs.safeParse(old);
        if (prior.success && sameAssignment(prior.data, next))
          return { ...prior.data, threadId: prior.data.threadId ?? null };
        return { ...next, threadId: null };
      };
      if (host.panelist_threads) {
        const previousSeats = input(previous.panelist_threads ?? {});
        host.panelist_threads = Object.fromEntries(
          Object.entries(host.panelist_threads).map(([id, next]) => [
            id,
            keepThread(next, previousSeats[id]),
          ]),
        );
      }
      if (host.moderator_config)
        host.moderator_config = keepThread(
          host.moderator_config,
          previous.moderator_config,
        );
    }
    data.codexhost = json.parse({
      ...previous,
      ...host,
      runs: previous.runs ?? [],
    });
  } else if (existing) data.codexhost = existing;
  return data;
}
const index = z.number().int().nonnegative().default(0);
const groups: Record<string, { kind: Kind; key: string; parent: string }> = {
  agendas: { kind: "agenda", key: "agendaId", parent: "topicId" },
  "sub-agendas": { kind: "sub_agenda", key: "subAgendaId", parent: "agendaId" },
  dispatches: { kind: "dispatch", key: "dispatchId", parent: "subAgendaId" },
  contributions: {
    kind: "contribution",
    key: "contributionId",
    parent: "subAgendaId",
  },
  reports: { kind: "report", key: "reportId", parent: "topicId" },
};
export async function engine(
  dataDir: string,
  settings: Record<string, unknown>,
) {
  const store = await Store.open(resolveDataDir({ dataDir }, settings)),
    bridge = new CodexHostBridge({ dataDir }, settings),
    health = await HarnessHealthTracker.open(store.root);
  const council = new Orchestrator(store, bridge, 2500, { health });
  await council.resume();
  function resolveAutoMode(
    requestedMode?: AutoMode | null,
    requestedAutoDispatch?: boolean | null,
  ): AutoMode {
    if (
      requestedMode === "off" ||
      requestedMode === "opening_only" ||
      requestedMode === "full_council"
    )
      return requestedMode;
    if (requestedAutoDispatch === false) return "off";
    const settingMode = settings.autoCouncilMode;
    if (
      settingMode === "off" ||
      settingMode === "opening_only" ||
      settingMode === "full_council"
    ) {
      if (requestedAutoDispatch === true && settingMode === "off")
        return "full_council";
      return settingMode;
    }
    if (requestedAutoDispatch === true) return "full_council";
    return settings.autoStartCouncil === false ? "off" : "full_council";
  }
  function resolveExcluded(extra?: unknown): Set<string> {
    const merged = parseExcludedHarnesses(settings.excludedHarnesses);
    for (const item of parseExcludedHarnesses(extra)) merged.add(item);
    return merged;
  }
  async function invoke(method: string, params: unknown): Promise<unknown> {
    const p = input(params ?? {}),
      tid = () => id.parse(p.topicId),
      chunk = () => index.parse(p.chunkIndex);
    const locale = resolveLocale(p.locale ?? settings.language);
    switch (method) {
      case "capabilities":
        return capabilities(methods);
      case "codexhost/status":
        return bridge.getStatus();
      case "codexhost/projects":
        return bridge.workspaces(
          z
            .object({
              query: z.string().optional(),
              limit: z.number().int().positive().optional(),
              offset: index.optional(),
              refresh: z.boolean().optional(),
            })
            .strict()
            .parse(p),
        );
      case "codexhost/threads":
        return bridge.listThreads(
          z
            .object({
              limit: z.number().int().positive().max(100).optional(),
              cwd: z.string().optional(),
            })
            .strict()
            .parse(p),
        );
      case "codexhost/thread-titles": {
        const { threadIds } = z
          .object({
            threadIds: z.array(z.string().trim().min(1).max(160)).max(30),
          })
          .strict()
          .parse(p);
        const unique = [...new Set(threadIds)];
        const titles: Record<string, string> = {};
        const queue = unique.values();
        async function worker() {
          for (const threadId of queue) {
            try {
              const snap = await bridge.readThread(threadId);
              if (typeof snap.title === "string" && snap.title.trim()) {
                titles[threadId] = snap.title.trim().slice(0, 140);
              }
            } catch {
              // Ignore missing or unreadable thread titles.
            }
          }
        }
        await Promise.all(
          Array.from({ length: Math.min(4, unique.length) }, worker),
        );
        return { titles };
      }
      case "codexhost/agents": {
        const { cwd, refresh } = z
          .object({
            cwd: z.string().optional(),
            refresh: z.boolean().optional(),
          })
          .strict()
          .parse(p);
        const res = await bridge.listAgents(cwd, refresh);
        return { agents: health.annotate(res.agents) };
      }
      case "codexhost/harnesses":
        return bridge.listHarnesses();
      case "codexhost/harness-inspect":
        return bridge.inspectHarness(
          z.string().min(1).parse(p.harnessId),
          z.string().optional().parse(p.cwd),
          z.boolean().optional().parse(p.refresh),
        );
      case "topics/list": {
        const req = z
          .object({
            status: z.string().nullish(),
            q: z.string().nullish(),
            tag: z.string().nullish(),
            projectCwd: z.string().nullish(),
            limit: z.number().int().positive().max(500).nullish(),
            offset: index.nullish(),
          })
          .strict()
          .parse(p);
        return store.list({
          status: req.status ?? undefined,
          q: req.q ?? undefined,
          tag: req.tag ?? undefined,
          projectCwd: req.projectCwd ?? undefined,
          limit: req.limit ?? undefined,
          offset: req.offset ?? undefined,
        });
      }
      case "topics/listPage": {
        const req = z
          .object({
            status: z.string().nullish(),
            q: z.string().nullish(),
            tag: z.string().nullish(),
            projectCwd: z.string().nullish(),
            limit: z.number().int().positive().max(500).nullish(),
            offset: index.nullish(),
          })
          .strict()
          .parse(p);
        return store.listPage({
          status: req.status ?? undefined,
          q: req.q ?? undefined,
          tag: req.tag ?? undefined,
          projectCwd: req.projectCwd ?? undefined,
          limit: req.limit ?? undefined,
          offset: req.offset ?? undefined,
        });
      }
      case "topics/create":
        return store.transaction(null, (c) => {
          const data = { ...input(p.data ?? p) };
          data.protocol_id ??= settings.defaultProtocol ?? "council-standard";
          const taken = new Set<string>();
          if (typeof data.id === "string" && id.safeParse(data.id).success) {
            if (c.isIdTaken(data.id)) data.id = c.mintId(data.id, taken);
            else taken.add(data.id);
          }
          if (Array.isArray(data.agendas)) {
            data.agendas = prepareAgendasForCreate(data.agendas, c, { taken });
          }
          if (data.metadata) data.metadata = metadata(data.metadata);
          if (Array.isArray(data.panelists)) {
            const hostObj =
              data.metadata &&
              typeof data.metadata === "object" &&
              !Array.isArray(data.metadata) &&
              (data.metadata as Record<string, unknown>).codexhost &&
              typeof (data.metadata as Record<string, unknown>).codexhost ===
                "object"
                ? ((data.metadata as Record<string, unknown>)
                    .codexhost as Record<string, unknown>)
                : undefined;
            const threads =
              hostObj?.panelist_threads &&
              typeof hostObj.panelist_threads === "object" &&
              !Array.isArray(hostObj.panelist_threads)
                ? (hostObj.panelist_threads as Record<string, unknown>)
                : undefined;
            const deduped = dedupePanelistIds(data.panelists, threads);
            data.panelists = deduped.panelists;
            if (hostObj && deduped.panelistThreads) {
              hostObj.panelist_threads = deduped.panelistThreads;
            }
          }
          c.create("topic", data);
          return hydrate(c.tree);
        });
      case "topics/get":
        return store.serial(async () => {
          const summaryOnly = z.boolean().optional().parse(p.summaryOnly);
          const includeDispatchContributions = z
            .boolean()
            .optional()
            .parse(p.includeDispatchContributions);
          const tree = await store.load(tid());
          return summaryOnly
            ? topicSummary(tree)
            : hydrate(tree, false, includeDispatchContributions !== false);
        });
      case "topics/body": {
        const kind = z.enum(["contribution", "dispatch"]).parse(p.kind);
        const resourceId = id.parse(p.resourceId);
        return store.serial(async () => {
          const council = new Council(await store.load(tid()));
          const row = council.get(kind, resourceId);
          if (row.topic_id !== council.tree.id)
            throw Error("Unknown resource in this topic");
          return {
            text: "full_content" in row ? row.full_content : row.prompt_full,
          };
        });
      }
      case "topics/bodies": {
        const req = z
          .object({
            topicId: id,
            items: z
              .array(
                z
                  .object({
                    kind: z.enum(["contribution", "dispatch"]),
                    resourceId: id,
                  })
                  .strict(),
              )
              .max(200),
          })
          .strict()
          .parse(p);
        return store.serial(async () => {
          const council = new Council(await store.load(req.topicId));
          const texts: Record<string, string> = {};
          for (const item of req.items) {
            const row = council.get(item.kind, item.resourceId);
            if (row.topic_id !== council.tree.id)
              throw Error("Unknown resource in this topic");
            texts[item.resourceId] =
              "full_content" in row ? row.full_content : row.prompt_full;
          }
          return { texts };
        });
      }
      case "topics/update":
        return store.transaction(tid(), (c) => {
          const data = { ...input(p.patch ?? p.data) };
          if (data.metadata !== undefined)
            data.metadata = {
              ...c.tree.metadata,
              ...metadata(data.metadata, c.tree.metadata.codexhost),
            };
          if (
            c.tree.status === "archived" &&
            (data.panelists || data.moderator)
          )
            throw Error("Archived council roles are read-only");
          c.patch("topic", tid(), data);
          return hydrate(c.tree);
        });
      case "topics/delete":
        return store.remove(tid());
      case "reports/get":
        return store.serial(async () => {
          const topicId = tid();
          const r = await store.report(topicId, id.parse(p.reportId));
          const isCurrentRenderer = r.html_content?.includes(
            `<meta name="althing-renderer" content="${REPORT_RENDERER_VERSION}">`,
          );
          if (
            r.format === "markdown" &&
            r.markdown_content &&
            !r.source_html &&
            !isCurrentRenderer
          ) {
            const topic = await store.load(topicId);
            return {
              ...r,
              html_content: markdownReport(r, topic.title, locale),
            };
          }
          if (!p.locale) return r;
          return { ...r, html_content: publicationHtml(r, locale) };
        });
      case "archives/create":
        return store.transaction(tid(), (c, files) =>
          snapshot(
            store,
            c,
            files,
            z.record(json).parse(p.metadata ?? {}),
            locale,
          ),
        );
      case "archives/list":
        return store.serial(async () => (await store.load(tid())).archives);
      case "archives/download-chunk":
        return store.chunk(
          archivePath(tid(), id.parse(p.archiveId)),
          chunk(),
          id.parse(p.archiveId) + ".zip",
          "application/zip",
        );
      case "exports/download-chunk": {
        if (p.downloadId)
          return store.download(id.parse(p.downloadId), chunk());
        if (chunk() !== 0) throw Error("Use the downloadId from chunk zero");
        const format = z
          .enum(["standalone-html", "markdown-bundle", "archive-zip"])
          .parse(p.format);
        const t = await store.serial(async () =>
          hydrate(await store.full(await store.load(tid())), true),
        );
        const bytes =
          format === "standalone-html"
            ? exportStandaloneHtml(t, locale)
            : format === "markdown-bundle"
              ? exportMarkdownBundle(t)
              : archiveZip(t, locale);
        const key = await store.cacheDownload(
          bytes,
          t.id + (format === "standalone-html" ? ".html" : ".zip"),
          format === "standalone-html" ? "text/html" : "application/zip",
        );
        return store.download(key, 0);
      }
      case "archives/import-begin":
        return store.begin(z.number().int().parse(p.totalBytes));
      case "archives/import-chunk":
        return store.upload(
          id.parse(p.uploadId),
          chunk(),
          z.string().parse(p.base64),
        );
      case "archives/import-commit": {
        const key = id.parse(p.uploadId),
          receipt = await store.serial(() => store.receipt(key));
        if (receipt) return receipt;
        const tree = inspectArchiveZip(await store.uploaded(key), true);
        return { topicId: await restoreArchive(store, tree, key, locale) };
      }
      case "transfers/release":
        return store.serial(() => store.release(id.parse(p.transferId)));
      case "events/since": {
        const req = z
          .object({
            cursor: index.nullish(),
            topicId: id.nullish(),
            includeRuns: z.boolean().nullish(),
            locale: z.string().nullish(),
          })
          .strict()
          .parse(p);
        const topicId = req.topicId ?? undefined;
        const page = await store.since(req.cursor ?? 0, topicId);
        if (req.includeRuns === false) return page;
        const runs = await council.mobileRunsSince(topicId, {
          includeRuns: req.includeRuns ?? undefined,
          locale,
        });
        return { ...page, runs };
      }
      case "council/dispatch-round":
        return council.dispatchRound(tid(), id.parse(p.subAgendaId), { ...p, locale });
      case "council/synthesize-sub-agenda":
        return council.moderate("synthesis", tid(), { ...p, locale });
      case "council/conclude-agenda":
        return council.moderate("agenda_conclusion", tid(), { ...p, locale });
      case "council/generate-report":
        return council.moderate("report", tid(), { ...p, locale });
      case "council/plan-topic":
        return council.moderate("plan", tid(), { ...p, locale });
      case "council/recommend-panel": {
        const req = z
          .object({
            prompt: z.string().optional(),
            cwd: z.string().optional(),
            protocol: protocolEnum.optional(),
            expertCount: z.number().int().min(1).max(6).optional(),
            excludedHarnesses: z
              .union([z.string(), z.array(z.string())])
              .optional(),
            locale: z.string().optional(),
          })
          .strict()
          .parse(p);
        let workspace = req.cwd?.trim() || "";
        let workspaceLabel = "";
        if (!workspace || !path.isAbsolute(workspace)) {
          try {
            const found = await bridge.workspaces({ limit: 20 });
            const first = found.projects[0] as
              | { cwd?: string; name?: string }
              | undefined;
            if (first?.cwd && path.isAbsolute(first.cwd)) {
              workspace = first.cwd;
              workspaceLabel = String(first.name || "");
            }
          } catch {
            // Allow graceful offline preview without crashing.
          }
        }
        if (workspace && !workspaceLabel) {
          workspaceLabel =
            workspace.split(/[\\/]/).filter(Boolean).pop() || workspace;
        }
        const agents = await bridge
          .listAgents(workspace || undefined)
          .then((r) => health.annotate(r.agents))
          .catch(() => []);
        const defaultProtocol = (
          protocolEnum.safeParse(settings.defaultProtocol).success
            ? settings.defaultProtocol
            : "council-standard"
        ) as CouncilProtocolId;
        return recommendPanel({
          prompt: req.prompt,
          agents,
          workspace,
          workspaceLabel,
          protocol: req.protocol,
          defaultProtocol,
          expertCount: req.expertCount,
          excludedHarnesses: resolveExcluded(req.excludedHarnesses),
          unhealthyHarnesses: health.unhealthyMap(),
          locale,
        });
      }
      case "council/convene": {
        const req = z
          .object({
            prompt: z.string().optional(),
            title: z.string().optional(),
            subtitle: z.string().optional(),
            description: z.string().optional(),
            domain_tags: z.array(z.string()).optional(),
            cwd: z.string().optional(),
            protocol: protocolEnum.optional(),
            brainstormBranches: z
              .array(brainstormBranchEnum)
              .max(BRAINSTORM_BRANCH_IDS.length)
              .optional(),
            brainstormBranchMode: z.enum(["auto", "custom"]).optional(),
            expertCount: z.number().int().min(1).max(6).optional(),
            autoDispatch: z.boolean().optional(),
            autoMode: autoModeSchema.optional(),
            excludedHarnesses: z
              .union([z.string(), z.array(z.string())])
              .optional(),
            planWithAi: z.boolean().optional(),
            planningPrompt: z.string().optional(),
            locale: z.string().optional(),
            panelists: z.array(z.record(z.unknown())).optional(),
            moderator: z.record(z.unknown()).optional(),
            host: z.record(z.unknown()).optional(),
            agendas: z.array(z.record(z.unknown())).optional(),
          })
          .strict()
          .parse(p);
        const promptText = (req.prompt ?? "").trim();
        const split = splitPrompt(promptText);
        const title = (req.title?.trim() || split.title).trim();
        if (!title) throw Error("Council title or prompt is required.");
        const description =
          req.description !== undefined ? req.description : split.description;

        let workspace = req.cwd?.trim() || "";
        let workspaceLabel = "";
        const projects = await bridge
          .workspaces({ limit: 50 })
          .then((r) => r.projects as { cwd?: string; name?: string }[])
          .catch(() => []);
        if (workspace && path.isAbsolute(workspace)) {
          workspaceLabel =
            projects.find((item) => item.cwd === workspace)?.name ||
            workspace.split(/[\\/]/).filter(Boolean).pop() ||
            workspace;
        } else {
          const first = projects.find(
            (item) => typeof item.cwd === "string" && path.isAbsolute(item.cwd),
          );
          if (first?.cwd) {
            workspace = first.cwd;
            workspaceLabel =
              first.name ||
              workspace.split(/[\\/]/).filter(Boolean).pop() ||
              workspace;
          }
        }

        const customPanel = !!(req.panelists && req.panelists.length > 0);
        const manualAgendas = !!(req.agendas && req.agendas.length > 0);
        const shouldPlan = req.planWithAi !== false && !manualAgendas;

        if (shouldPlan && !path.isAbsolute(workspace)) {
          throw Error(
            "NO_WORKSPACE: Choose a project workspace to convene a council.",
          );
        }

        const defaultProtocol = (
          protocolEnum.safeParse(settings.defaultProtocol).success
            ? settings.defaultProtocol
            : "council-standard"
        ) as CouncilProtocolId;

        let recommendation = null;
        if (!customPanel) {
          const { agents } = await bridge.listAgents(workspace || undefined);
          recommendation = recommendPanel({
            prompt: promptText || title,
            agents: health.annotate(agents),
            workspace,
            workspaceLabel,
            protocol: req.protocol,
            defaultProtocol,
            expertCount: req.expertCount,
            excludedHarnesses: resolveExcluded(req.excludedHarnesses),
            unhealthyHarnesses: health.unhealthyMap(),
            locale,
          });
          if (!recommendation.readyCount) {
            throw Error(
              "NO_READY_AGENTS: No ready CodexHost agents are available.",
            );
          }
        }

        const protocol =
          req.protocol ?? recommendation?.protocol ?? defaultProtocol;
        const autoMode: AutoMode = shouldPlan
          ? resolveAutoMode(
              req.autoMode ??
                (protocol === "brainstorming" && req.autoDispatch !== false
                  ? "full_council"
                  : undefined),
              req.autoDispatch,
            )
          : "off";
        const shouldAutoDispatch = autoMode !== "off";
        const shouldRefineRoles = shouldPlan && !customPanel;
        const explicitBranches = normalizeBrainstormBranches(
          req.brainstormBranches,
        );
        const detectedBranches =
          protocol === "brainstorming"
            ? detectBrainstormBranches(promptText || title)
            : [];
        const brainstormMeta =
          protocol === "brainstorming"
            ? req.brainstormBranchMode === "custom" || explicitBranches.length > 0
              ? {
                  branch_mode: "custom" as const,
                  branches: explicitBranches,
                }
              : detectedBranches.length > 0
                ? {
                    branch_mode: "custom" as const,
                    branches: detectedBranches,
                  }
                : {
                    branch_mode: "auto" as const,
                    branches: [],
                  }
            : undefined;

        const hostMeta = {
          project_cwd: workspace,
          project_label: workspaceLabel,
          ...(customPanel ? (req.host ?? {}) : (recommendation?.host ?? {})),
          auto_dispatch: shouldAutoDispatch,
          auto_mode: autoMode,
          auto_assign_roles: shouldRefineRoles,
          ...(brainstormMeta ? { brainstorm: brainstormMeta } : {}),
        };

        const rawPanelists = customPanel
          ? (req.panelists ?? [])
          : (recommendation?.panelists ?? []);
        const dedupedPanel = dedupePanelistIds(
          rawPanelists,
          (hostMeta as Record<string, unknown>).panelist_threads &&
            typeof (hostMeta as Record<string, unknown>).panelist_threads ===
              "object" &&
            !Array.isArray(
              (hostMeta as Record<string, unknown>).panelist_threads,
            )
            ? ((hostMeta as Record<string, unknown>)
                .panelist_threads as Record<string, unknown>)
            : undefined,
        );
        if (dedupedPanel.panelistThreads) {
          (hostMeta as Record<string, unknown>).panelist_threads =
            dedupedPanel.panelistThreads;
        }

        const created = await store.transaction(null, (c) => {
          const preparedAgendas = manualAgendas
            ? prepareAgendasForCreate(req.agendas!, c)
            : [];
          c.create("topic", {
            title,
            subtitle: req.subtitle ?? "",
            description,
            domain_tags: req.domain_tags ?? [],
            protocol_id: protocol,
            status: shouldPlan ? "in_progress" : "draft",
            panelists: dedupedPanel.panelists,
            moderator: customPanel
              ? (req.moderator ?? {})
              : (recommendation?.moderator ?? {}),
            metadata: metadata({ codexhost: hostMeta }),
            agendas: preparedAgendas,
          });
          return hydrate(c.tree);
        });

        let planRun = null;
        if (shouldPlan) {
          planRun = await council.moderate("plan", created.id, {
            locale,
            ...(req.planningPrompt?.trim()
              ? { prompt: req.planningPrompt.trim() }
              : {}),
          });
        }
        const latest = await store.serial(async () =>
          hydrate(await store.load(created.id)),
        );
        return { topic: latest, planRun, recommendation };
      }
      case "council/mobile-convene": {
        const req = z
          .object({
            prompt: z.string().trim().min(1),
            projectCwd: z.string().nullish(),
            protocolId: protocolEnum.nullish(),
            brainstormBranches: z
              .array(brainstormBranchEnum)
              .max(BRAINSTORM_BRANCH_IDS.length)
              .nullish(),
            brainstormBranchMode: z.enum(["auto", "custom"]).nullish(),
            autoRecommendPanel: z.boolean().nullish(),
            autoStart: z.boolean().nullish(),
            autoMode: autoModeSchema.nullish(),
            expertCount: z.number().int().min(1).max(6).nullish(),
            locale: z.string().nullish(),
          })
          .strict()
          .parse(p);
        const promptText = req.prompt.trim();
        const split = splitPrompt(promptText);
        const title = split.title.trim();
        if (!title) throw Error("Council prompt is required.");
        const description = split.description;

        let workspace = req.projectCwd?.trim() || "";
        let workspaceLabel = "";
        const projects = await bridge
          .workspaces({ limit: 50 })
          .then((r) => r.projects as { cwd?: string; name?: string }[])
          .catch(() => []);
        if (workspace && path.isAbsolute(workspace)) {
          workspaceLabel =
            projects.find((item) => item.cwd === workspace)?.name ||
            workspace.split(/[\\/]/).filter(Boolean).pop() ||
            workspace;
        } else {
          const first = projects.find(
            (item) => typeof item.cwd === "string" && path.isAbsolute(item.cwd),
          );
          if (first?.cwd) {
            workspace = first.cwd;
            workspaceLabel =
              first.name ||
              workspace.split(/[\\/]/).filter(Boolean).pop() ||
              workspace;
          }
        }

        const autoRecommend = req.autoRecommendPanel !== false;
        const autoStart = req.autoStart !== false;
        if (autoStart && !path.isAbsolute(workspace)) {
          throw Error(
            "NO_WORKSPACE: Choose a project workspace to convene a council.",
          );
        }

        const defaultProtocol = (
          protocolEnum.safeParse(settings.defaultProtocol).success
            ? settings.defaultProtocol
            : "council-standard"
        ) as CouncilProtocolId;

        let recommendation = null;
        if (autoRecommend) {
          const { agents } = await bridge.listAgents(workspace || undefined);
          recommendation = recommendPanel({
            prompt: promptText,
            agents: health.annotate(agents),
            workspace,
            workspaceLabel,
            protocol: req.protocolId ?? undefined,
            defaultProtocol,
            expertCount: req.expertCount ?? undefined,
            excludedHarnesses: resolveExcluded(),
            unhealthyHarnesses: health.unhealthyMap(),
            locale,
          });
          if (!recommendation.readyCount) {
            throw Error(
              "NO_READY_AGENTS: No ready CodexHost agents are available.",
            );
          }
        }

        const protocol =
          req.protocolId ?? recommendation?.protocol ?? defaultProtocol;
        const autoMode: AutoMode =
          autoStart && autoRecommend
            ? resolveAutoMode(
                req.autoMode ??
                  (protocol === "brainstorming" ? "full_council" : undefined),
                true,
              )
            : "off";
        const explicitMobileBranches = normalizeBrainstormBranches(
          req.brainstormBranches,
        );
        const detectedMobileBranches =
          protocol === "brainstorming"
            ? detectBrainstormBranches(promptText)
            : [];
        const mobileBrainstorm =
          protocol === "brainstorming"
            ? req.brainstormBranchMode === "custom" ||
              explicitMobileBranches.length > 0
              ? {
                  branch_mode: "custom" as const,
                  branches: explicitMobileBranches,
                }
              : detectedMobileBranches.length > 0
                ? {
                    branch_mode: "custom" as const,
                    branches: detectedMobileBranches,
                  }
                : { branch_mode: "auto" as const, branches: [] }
            : undefined;
        const hostMeta = {
          project_cwd: workspace,
          project_label: workspaceLabel,
          ...(recommendation?.host ?? {}),
          auto_dispatch: autoMode !== "off",
          auto_mode: autoMode,
          auto_assign_roles: autoStart && autoRecommend,
          ...(mobileBrainstorm ? { brainstorm: mobileBrainstorm } : {}),
        };

        const created = await store.transaction(null, (c) => {
          c.create("topic", {
            title,
            subtitle: "",
            description,
            domain_tags: [],
            protocol_id: protocol,
            status: autoStart ? "in_progress" : "draft",
            panelists: recommendation?.panelists ?? [],
            moderator: recommendation?.moderator ?? {},
            metadata: metadata({ codexhost: hostMeta }),
            agendas: [],
          });
          return hydrate(c.tree);
        });

        let planRun = null;
        if (autoStart) {
          planRun = await council.moderate("plan", created.id, { locale });
        }
        const latest = await store.serial(async () =>
          hydrate(await store.load(created.id)),
        );
        return {
          topicId: latest.id,
          status: latest.status,
          panelists: latest.panelists,
          topic: latest,
          planRun: planRun ?? null,
          recommendation: recommendation ?? null,
        };
      }
      case "council/interject": {
        const req = z
          .object({
            topicId: id,
            agendaId: id.nullish(),
            subAgendaId: id.nullish(),
            message: z.string().trim().min(1).max(4000),
          })
          .strict()
          .parse(p);
        const { value: interjection, seq } = await store.transactionWithSeq(
          req.topicId,
          (c) => {
            if (c.tree.status === "archived")
              throw Error("Cannot interject in an archived council");
            let agendaId: string | null = null;
            let subAgendaId: string | null = null;
            if (req.agendaId) {
              agendaId = c.get("agenda", req.agendaId).id;
            }
            if (req.subAgendaId) {
              const sub = c.get("sub_agenda", req.subAgendaId);
              if (agendaId && sub.agenda_id !== agendaId)
                throw Error(
                  "Sub-agenda does not belong to the specified agenda",
                );
              agendaId = sub.agenda_id;
              subAgendaId = sub.id;
            }
            const existing = input(c.tree.metadata.codexhost ?? {});
            const prev = Array.isArray(existing.interjections)
              ? existing.interjections
              : [];
            const record: ChairInterjection = {
              id: uid(),
              agendaId,
              subAgendaId,
              message: req.message,
              createdAt: now(),
            };
            c.tree.metadata.codexhost = json.parse({
              ...existing,
              interjections: [...prev, record],
            });
            c.tree.updated_at = record.createdAt;
            c.emit("chair.interjected", record.id);
            return record;
          },
        );
        return { ok: true, seq, interjection };
      }
      case "council/set-auto-dispatch": {
        const topicId = tid();
        const enabled = z.boolean().parse(p.enabled);
        const requestedMode = autoModeSchema.optional().parse(p.mode);
        const nextMode: AutoMode = !enabled
          ? "off"
          : (requestedMode ?? "full_council");
        const nextEnabled = nextMode !== "off";
        const result = await store.transaction(topicId, (c) => {
          const existing = input(c.tree.metadata.codexhost ?? {});
          c.tree.metadata.codexhost = json.parse({
            ...existing,
            auto_dispatch: nextEnabled,
            auto_mode: nextMode,
          });
          c.emit("topic.updated", c.tree.id);
          return { auto_dispatch: nextEnabled, auto_mode: nextMode };
        });
        if (nextEnabled) {
          await council.advanceCouncil(topicId);
        }
        return result;
      }
      case "council/cancel-run":
        return council.cancel(tid(), id.parse(p.runId));
      case "council/retry-run": {
        const override = p.overrideConfig
          ? z
              .object({
                harnessId: z.string().min(1).optional(),
                model: z.union([z.string(), modelRef]).nullable().optional(),
                thinking: z.string().optional(),
              })
              .strict()
              .parse(p.overrideConfig)
          : undefined;
        return council.retry(tid(), id.parse(p.runId), override);
      }
      case "council/waive-run":
        return council.waiveRun(tid(), id.parse(p.runId));
      case "council/runs": {
        const req = z
          .object({
            topicId: id,
            activeOnly: z.boolean().nullish(),
            locale: z.string().nullish(),
          })
          .strict()
          .parse(p);
        return council.enrichedRuns(req.topicId, {
          activeOnly: req.activeOnly ?? undefined,
          locale,
        });
      }
    }
    const [group, action] = method.split("/"),
      spec = groups[group];
    if (!spec || !["create", "publish", "update"].includes(action))
      throw Error("Unknown RPC method");
    return store.transaction(tid(), (c) => {
      c.reportLocale = locale;
      let createPayload = p.data;
      if (action !== "update" && p.data && typeof p.data === "object" && !Array.isArray(p.data)) {
        const raw = { ...(p.data as Record<string, unknown>) };
        if (spec.kind === "agenda") {
          createPayload = prepareAgendasForCreate([raw], c)[0];
        } else if (
          typeof raw.id === "string" &&
          id.safeParse(raw.id).success &&
          c.isIdTaken(raw.id)
        ) {
          raw.id = c.mintId(raw.id);
          createPayload = raw;
        }
      }
      const r =
        action === "update"
          ? c.patch(spec.kind, id.parse(p[spec.key]), p.patch ?? p.data)
          : c.create(spec.kind, createPayload, id.parse(p[spec.parent]));
      if (spec.kind === "report") return reportHead(c.get("report", r.id));
      if (spec.kind === "contribution" || spec.kind === "dispatch") return r;
      const tree = hydrate(c.tree);
      return spec.kind === "agenda"
        ? tree.agendas.find((a) => a.id === r.id)
        : tree.agendas.flatMap((a) => a.sub_agendas).find((s) => s.id === r.id);
    });
  }
  return {
    dispose: () => council.dispose(),
    async call(method: string, params: unknown) {
      const value = await invoke(method, params),
        bytes = jsonBytes(value);
      if (bytes.length > 1500 * 1024) {
        const downloadId = await store.cacheDownload(
          bytes,
          "response.json",
          "application/json",
        );
        return { downloadId, encoding: "json", totalBytes: bytes.length };
      }
      return value;
    },
  };
}