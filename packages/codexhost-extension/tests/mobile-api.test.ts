import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { Ajv2020 } from "ajv/dist/2020.js";
import formats from "ajv-formats";
import { engine } from "../src/backend/rpc.ts";
import { Store } from "../src/backend/storage.ts";
import { htmlToMarkdown } from "../src/backend/domain/rendering.ts";
import {
  archiveZip,
  inspectArchiveZip,
  restoreArchive,
} from "../src/backend/domain/archives.ts";
import { hydrate } from "../src/backend/domain/council.ts";
import {
  detectMentionedAgents,
  recommendPanel,
} from "../src/backend/smart-panel.ts";
import type { Agent } from "../src/shared/agents.ts";
import type { Card, Report, Topic } from "../src/backend/domain/models.ts";
import type { MobileRunStatus } from "../src/backend/orchestrator.ts";
import topicSchema from "../../protocol/topic.schema.json" with { type: "json" };
import capSchema from "../../protocol/capabilities.schema.json" with { type: "json" };
import { fixture, until, temp } from "./helpers.ts";
import { mockHost } from "./mock-host.ts";

function fakeAgent(id: string, opts: Partial<Agent> = {}): Agent {
  return {
    id,
    label: id[0].toUpperCase() + id.slice(1),
    section: "delegation",
    configuredForDelegation: true,
    status: "ready",
    statusMessage: "",
    defaultModel: { id: id + "-model" },
    defaultThinking: "high",
    defaultThinkingLabel: "High",
    models: [],
    thinkingOptions: [{ id: "high", label: "High" }],
    ...opts,
  };
}

test("P0-1: reports persist clean Markdown, expose has_markdown/has_html hints, and preserve archive schema compliance", async (t) => {
  const host = await mockHost(t);
  const b = await engine(host.dataDir, {});
  t.after(() => b.dispose());

  await b.call("topics/create", { data: fixture });

  // 1. Pure Markdown report -> has_markdown: true, has_html: true
  const mdHead = (await b.call("reports/publish", {
    topicId: "study",
    data: {
      title: "Agenda Markdown Report",
      agenda_id: "a",
      markdown_content: "## Findings\n\n| Metric | Value |\n| --- | --- |\n| Latency | 12ms |",
    },
  })) as Report;
  assert.equal(mdHead.has_markdown, true);
  assert.equal(mdHead.has_html, true);

  // 2. Semantic HTML-only report (no script/svg) -> automatically derives clean GFM Markdown
  const semanticHtml = `
    <article>
      <h1>Executive Summary</h1>
      <p>The council evaluated <strong>three cache layers</strong> and reached consensus.</p>
      <ul>
        <li>Keep local <code>SQLite</code> metadata hot</li>
        <li>Stream remote payloads via <a href="https://example.org/spec">RPC spec</a></li>
      </ul>
      <table>
        <thead><tr><th>Option</th><th>P99</th></tr></thead>
        <tbody><tr><td>Edge</td><td>8ms</td></tr><tr><td>Origin</td><td>45ms</td></tr></tbody>
      </table>
    </article>
  `;
  const derived = htmlToMarkdown(semanticHtml);
  assert.ok(derived);
  assert.match(derived!, /# Executive Summary/);
  assert.match(derived!, /\*\*three cache layers\*\*/);
  assert.match(derived!, /\| Option \| P99 \|/);
  assert.match(derived!, /\| Edge \| 8ms \|/);

  const htmlHead = (await b.call("reports/publish", {
    topicId: "study",
    data: {
      title: "Semantic HTML Report",
      report_type: "custom",
      html_content: semanticHtml,
      set_as_primary: false,
    },
  })) as Report;
  assert.equal(htmlHead.has_markdown, true);
  assert.equal(htmlHead.has_html, true);
  const fullHtmlReport = (await b.call("reports/get", {
    topicId: "study",
    reportId: htmlHead.id,
  })) as Report;
  assert.equal(fullHtmlReport.format, "html");
  assert.match(fullHtmlReport.markdown_content ?? "", /\| Option \| P99 \|/);
  assert.match(fullHtmlReport.html_content ?? "", /sandbox=/);

  // 3. Interactive SVG/script HTML report (no markdown_content) -> has_markdown: false, has_html: true
  const interactiveHead = (await b.call("reports/publish", {
    topicId: "study",
    data: {
      title: "Interactive Chart",
      report_type: "custom",
      html_content:
        "<html><body><svg></svg><script>window.chart=1</script></body></html>",
      set_as_primary: false,
    },
  })) as Report;
  assert.equal(interactiveHead.has_markdown, false);
  assert.equal(interactiveHead.has_html, true);

  // 4. Verify topics/get summaryOnly preserves has_markdown & has_html across disk reads
  const summary = (await b.call("topics/get", {
    topicId: "study",
    summaryOnly: true,
  })) as Topic;
  assert.deepEqual(
    summary.reports.map((r) => ({
      title: r.title,
      has_markdown: r.has_markdown,
      has_html: r.has_html,
    })),
    [
      { title: "Agenda Markdown Report", has_markdown: true, has_html: true },
      { title: "Semantic HTML Report", has_markdown: true, has_html: true },
      { title: "Interactive Chart", has_markdown: false, has_html: true },
    ],
  );

  // 5. Generated report unwraps outer ```markdown fence
  const genRun = (await b.call("council/generate-report", {
    topicId: "study",
    completeTopic: true,
  })) as { id: string };
  const activeRun = await until(
    () => b.call("council/runs", { topicId: "study" }) as Promise<MobileRunStatus[]>,
    (rs) => !!rs.find((r) => r.runId === genRun.id)?.threadId,
  );
  host.finish(
    activeRun.find((r) => r.runId === genRun.id)!.threadId!,
    "```markdown\n# Final Council Report\n\nClean native Markdown.\n\n| Item | Status |\n| --- | --- |\n| Cache | Approved |\n```",
  );
  const doneRuns = await until(
    () => b.call("council/runs", { topicId: "study" }) as Promise<MobileRunStatus[]>,
    (rs) => rs.find((r) => r.runId === genRun.id)?.status === "completed",
  );
  const finalReport = (await b.call("reports/get", {
    topicId: "study",
    reportId: doneRuns.find((r) => r.runId === genRun.id)!.reportId!,
  })) as Report;
  assert.equal(
    finalReport.markdown_content,
    "# Final Council Report\n\nClean native Markdown.\n\n| Item | Status |\n| --- | --- |\n| Cache | Approved |",
  );

  // 6. Archive export + restore still validates strictly against protocol/topic.schema.json
  const store = await Store.open(host.dataDir);
  const tree = hydrate(await store.full(await store.load("study")), true);
  const ajv = new Ajv2020({ strict: false });
  formats.default(ajv);
  const validate = ajv.compile(topicSchema);
  assert.ok(validate(tree), JSON.stringify(validate.errors));
  const restoredId = await restoreArchive(
    store,
    inspectArchiveZip(archiveZip(tree)),
  );
  const restoredTopic = hydrate(await store.load(restoredId));
  assert.equal(restoredTopic.reports.length, 4);
  assert.equal(restoredTopic.reports[2].has_markdown, false);
  assert.equal(restoredTopic.reports[3].has_markdown, true);
});

test("P0-2: CardV2 exposes panelist_bindings, has_final_report, latest_report_title, pagination, and legacy index upgrade", async (t) => {
  const dir = await temp(t);
  const b = await engine(dir, {});
  t.after(() => b.dispose());

  for (let i = 1; i <= 5; i++) {
    await b.call("topics/create", {
      data: {
        id: `topic-${i}`,
        title: `Council ${i}`,
        domain_tags: i % 2 === 0 ? ["even"] : ["odd"],
        panelists: [
          {
            id: "seat-1",
            name: "Codex Seat",
            provider: "codex",
            model: "gpt-5",
            role: "Architect",
          },
          {
            id: "seat-2",
            name: "Claude Seat",
            provider: "claude-code",
            model: "claude-opus",
            role: "Critic",
          },
        ],
        metadata: {
          codexhost: {
            project_cwd: "/projects/alpha",
            project_label: "Alpha",
            panelist_threads: {
              "seat-1": { harnessId: "codex", threadId: `thr-${i}-a` },
              "seat-2": { harnessId: "claude-code", threadId: null },
            },
          },
        },
        agendas: [{ id: `ag-${i}`, title: "Main" }],
      },
    });
  }

  // Publish an agenda report on topic-5 and a final report on topic-4
  await b.call("reports/publish", {
    topicId: "topic-5",
    data: { title: "Agenda 5 Draft", agenda_id: "ag-5", markdown_content: "# A5" },
  });
  await b.call("reports/publish", {
    topicId: "topic-4",
    data: { title: "Final Verdict 4", markdown_content: "# Final 4" },
  });

  // Full list still returns Card[]
  const all = (await b.call("topics/list", {})) as Card[];
  assert.equal(all.length, 5);
  const c5 = all.find((c) => c.id === "topic-5")!;
  const c4 = all.find((c) => c.id === "topic-4")!;
  const c1 = all.find((c) => c.id === "topic-1")!;

  assert.deepEqual(c5.panelist_bindings, {
    "seat-1": { harnessId: "codex", threadId: "thr-5-a" },
    "seat-2": { harnessId: "claude-code", threadId: null },
  });
  assert.equal(c5.has_final_report, false);
  assert.equal(c5.latest_report_title, "Agenda 5 Draft");

  assert.equal(c4.has_final_report, true);
  assert.equal(c4.latest_report_title, "Final Verdict 4");

  assert.equal(c1.has_final_report, false);
  assert.equal(c1.latest_report_title, null);

  // topics/list optional limit/offset still returns Card[]
  const sliced = (await b.call("topics/list", { limit: 2, offset: 1 })) as Card[];
  assert.deepEqual(
    sliced.map((c) => c.id),
    [all[1].id, all[2].id],
  );

  // topics/listPage returns { items, total, hasMore } and handles null optionals
  const page1 = (await b.call("topics/listPage", {
    limit: 2,
    offset: 0,
    status: null,
    tag: null,
  })) as { items: Card[]; total: number; hasMore: boolean };
  assert.equal(page1.total, 5);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.items.length, 2);

  const page3 = (await b.call("topics/listPage", {
    limit: 2,
    offset: 4,
  })) as { items: Card[]; total: number; hasMore: boolean };
  assert.equal(page3.total, 5);
  assert.equal(page3.hasMore, false);
  assert.equal(page3.items.length, 1);

  // Simulate legacy v1.3.0 index.json missing CardV2 fields -> auto-upgraded on read
  const indexPath = path.join(dir, "index.json");
  const rawIdx = JSON.parse(await readFile(indexPath, "utf8"));
  for (const card of rawIdx.cards) {
    delete card.panelist_bindings;
    delete card.has_final_report;
    delete card.latest_report_title;
  }
  await writeFile(indexPath, JSON.stringify(rawIdx));

  const upgraded = (await b.call("topics/listPage", { limit: 5, offset: 0 })) as {
    items: Card[];
    total: number;
    hasMore: boolean;
  };
  const u4 = upgraded.items.find((c) => c.id === "topic-4")!;
  assert.equal(u4.has_final_report, true);
  assert.equal(u4.latest_report_title, "Final Verdict 4");
  assert.deepEqual(u4.panelist_bindings?.["seat-1"], {
    harnessId: "codex",
    threadId: "thr-4-a",
  });
});

test("P1-1 & P1-2: live MobileRunStatus in council/runs & events/since, plus batch topics/bodies with isolation", async (t) => {
  const host = await mockHost(t);
  const b = await engine(host.dataDir, {});
  t.after(() => b.dispose());

  await b.call("topics/create", { data: fixture });
  await b.call("topics/create", { data: { id: "other", title: "Other" } });

  // Dispatch critique round on sub-agenda s (A1.1)
  const round = (await b.call("council/dispatch-round", {
    topicId: "study",
    subAgendaId: "s",
    round_type: "critique",
    locale: "zh-CN",
  })) as { dispatch: { id: string }; runs: { id: string }[] };

  const liveRuns = await until(
    () =>
      b.call("council/runs", {
        topicId: "study",
        activeOnly: true,
        locale: "zh-CN",
      }) as Promise<MobileRunStatus[]>,
    (rs) => rs.length === 2 && rs.every((r) => !!r.threadId),
  );
  for (const r of liveRuns) {
    assert.equal(typeof r.runId, "string");
    assert.ok(r.panelistId === "p1" || r.panelistId === "p2");
    assert.ok(r.panelistName === "One" || r.panelistName === "Two");
    assert.equal(r.roundNumber, 1);
    assert.equal(r.status, "running");
    assert.equal(typeof r.elapsedMs, "number");
    assert.ok(Number.isFinite(r.elapsedMs) && r.elapsedMs >= 0);
    assert.ok(r.stepSummary && r.stepSummary.length > 0);
  }

  // events/since returns MobileRunStatus[] for both scoped and unscoped queries
  const sinceScoped = (await b.call("events/since", {
    cursor: 0,
    topicId: "study",
    locale: "zh-CN",
  })) as {
    cursor: number;
    events: unknown[];
    activeRunCount: number;
    runs: MobileRunStatus[];
  };
  assert.equal(sinceScoped.activeRunCount, 2);
  assert.equal(sinceScoped.runs.length, 2);
  assert.equal(sinceScoped.runs[0].panelistName, "One");

  const sinceUnscoped = (await b.call("events/since", { cursor: 0 })) as {
    runs: MobileRunStatus[];
  };
  assert.equal(sinceUnscoped.runs.length, 2);

  const sinceOptOut = (await b.call("events/since", {
    cursor: 0,
    includeRuns: false,
  })) as Record<string, unknown>;
  assert.equal("runs" in sinceOptOut, false);

  // Finish both runs -> contributions persisted -> fetch all in one topics/bodies call
  host.finish(liveRuns[0].threadId!, "First expert full body.\n\n- Point A");
  host.finish(liveRuns[1].threadId!, "Second expert full body.\n\n- Point B");
  const done = await until(
    () => b.call("council/runs", { topicId: "study" }) as Promise<MobileRunStatus[]>,
    (rs) => rs.every((r) => r.status === "completed" && !!r.contributionId),
  );
  assert.equal(
    (
      (await b.call("council/runs", {
        topicId: "study",
        activeOnly: true,
      })) as MobileRunStatus[]
    ).length,
    0,
  );

  const [c1, c2] = done.map((r) => r.contributionId!);
  const batch = (await b.call("topics/bodies", {
    topicId: "study",
    items: [
      { kind: "contribution", resourceId: c1 },
      { kind: "contribution", resourceId: c2 },
      { kind: "dispatch", resourceId: round.dispatch.id },
    ],
  })) as { texts: Record<string, string> };
  assert.equal(batch.texts[c1], "First expert full body.\n\n- Point A");
  assert.equal(batch.texts[c2], "Second expert full body.\n\n- Point B");
  assert.ok(batch.texts[round.dispatch.id].length > 0);

  // Empty batch allowed
  assert.deepEqual(await b.call("topics/bodies", { topicId: "study", items: [] }), {
    texts: {},
  });

  // Cross-topic isolation enforced
  await assert.rejects(
    b.call("topics/bodies", {
      topicId: "other",
      items: [{ kind: "contribution", resourceId: c1 }],
    }),
    /Unknown contribution/,
  );
});

test("P2-1 & P2-2: voice harness detection, council/mobile-convene, and council/interject steering + monotonic seq", async (t) => {
  // Voice harness detection in smart-panel.ts
  const agents = [
    fakeAgent("antigravity", { label: "Antigravity" }),
    fakeAgent("codex", { label: "Codex" }),
    fakeAgent("claude-code", { label: "Claude Code" }),
    fakeAgent("grok", { label: "Grok" }),
    fakeAgent("cursor", { label: "Cursor" }),
  ];
  const mentioned = detectMentionedAgents(
    "拉 Codex、Claude 和 Grok 开个议事厅，评审一下新缓存方案",
    agents,
  );
  assert.deepEqual(
    mentioned.map((a) => a.id),
    ["codex", "claude-code", "grok"],
  );
  const rec = recommendPanel({
    prompt: "拉 Codex、Claude 和 Grok 开个议事厅，评审一下新缓存方案",
    agents,
    locale: "zh-CN",
  });
  assert.equal(rec.seatCount, 3);
  assert.deepEqual(
    rec.panelists.map((p) => p.provider),
    ["codex", "claude-code", "grok"],
  );

  // End-to-end council/mobile-convene + council/interject
  const host = await mockHost(t);
  const b = await engine(host.dataDir, {});
  t.after(() => b.dispose());

  // 1. Draft mode (autoRecommendPanel: false, autoStart: false)
  const draft = (await b.call("council/mobile-convene", {
    prompt: "Draft mobile council",
    projectCwd: null,
    protocolId: "rapid-panel",
    autoRecommendPanel: false,
    autoStart: false,
  })) as { topicId: string; status: string; panelists: unknown[] };
  assert.equal(draft.status, "draft");
  assert.deepEqual(draft.panelists, []);

  // 2. Auto-start mode (voice prompt -> auto recommend + AI plan + auto Round 1)
  const live = (await b.call("council/mobile-convene", {
    prompt: "评审一下新缓存方案，关注 iOS 弱网与内存占用",
    protocolId: "council-standard",
    autoRecommendPanel: true,
    autoStart: true,
    locale: "zh-CN",
  })) as { topicId: string; status: string; panelists: { id: string }[] };
  assert.equal(live.status, "in_progress");
  assert.equal(live.panelists.length, 2);

  await until(() => host.threads.size === 1, Boolean, 5000);
  const planThread = [...host.threads.keys()][0];

  // Chair interjects mid-council (topic-wide)
  const inter1 = (await b.call("council/interject", {
    topicId: live.topicId,
    agendaId: null,
    message: "请重点评估离线重启后的冷启动恢复耗时",
  })) as { ok: true; seq: number };
  assert.equal(inter1.ok, true);
  assert.ok(inter1.seq > 0);

  // Finish planning with 2 agendas
  host.finish(
    planThread,
    JSON.stringify({
      agendas: [
        {
          id: "ag-cache",
          title: "缓存架构",
          sub_agendas: [{ id: "sub-cache", title: "淘汰策略" }],
        },
        {
          id: "ag-security",
          title: "安全边界",
          sub_agendas: [{ id: "sub-sec", title: "鉴权" }],
        },
      ],
    }),
  );

  // Wait for auto-dispatched Round 1 on sub-cache (1 plan + 2 panelists = 3 threads)
  await until(() => host.threads.size === 3, Boolean, 8000);
  const openingTasks = host
    .routes("delegate/start")
    .slice(1)
    .map((r) => String(r.body.task));
  assert.ok(
    openingTasks.every((task) =>
      task.includes("请重点评估离线重启后的冷启动恢复耗时"),
    ),
    "Round 1 panelist prompts must incorporate chair interjection",
  );

  // Agenda-scoped interjection only targets ag-security, not ag-cache
  const inter2 = (await b.call("council/interject", {
    topicId: live.topicId,
    agendaId: "ag-security",
    message: "仅校验 Bearer Token 过期刷新路径",
  })) as { ok: true; seq: number };
  assert.equal(inter2.ok, true);
  assert.ok(inter2.seq > inter1.seq);

  const ev = (await b.call("events/since", {
    cursor: inter1.seq - 1,
    topicId: live.topicId,
  })) as { events: { id: number; type: string }[] };
  assert.ok(
    ev.events.some((e) => e.id === inter1.seq && e.type === "chair.interjected"),
  );
  assert.ok(
    ev.events.some((e) => e.id === inter2.seq && e.type === "chair.interjected"),
  );

  // Finish Round 1 threads on sub-cache so panelist[0] is free for sub-sec
  const round1Runs = await until(
    () =>
      b.call("council/runs", { topicId: live.topicId }) as Promise<
        MobileRunStatus[]
      >,
    (rs) =>
      rs.filter((r) => r.subAgendaId === "sub-cache" && !!r.threadId).length ===
      2,
  );
  for (const r of round1Runs) {
    if (r.subAgendaId === "sub-cache" && r.threadId) {
      host.finish(r.threadId, "Cache eviction analysis complete.\n\n- LRU fits.");
    }
  }
  await until(
    () =>
      b.call("council/runs", { topicId: live.topicId }) as Promise<
        MobileRunStatus[]
      >,
    (rs) =>
      rs
        .filter((r) => r.subAgendaId === "sub-cache")
        .every((r) => r.status === "completed"),
  );

  // Dispatching sub-sec reuses p0's persistent seat thread via thread/send (watch: false)
  // and sees BOTH topic-wide and ag-security interjections.
  const beforeSend = host.routes("thread/send").length;
  await b.call("council/dispatch-round", {
    topicId: live.topicId,
    subAgendaId: "sub-sec",
    target_panelist_ids: [live.panelists[0].id],
    locale: "zh-CN",
  });
  const secSend = await until(
    () =>
      host
        .routes("thread/send")
        .slice(beforeSend)
        .find((c) => String(c.body.message).includes("Bearer Token 过期刷新路径"))
        ?.body,
    Boolean,
    8000,
  );
  assert.equal(secSend!.watch, false);
  const secTask = String(secSend!.message);
  assert.match(secTask, /冷启动恢复耗时/);
  assert.match(secTask, /Bearer Token 过期刷新路径/);

  // Moderator prompt also receives chair_interjections (reusing council_thread_id via thread/send or delegate/start).
  const beforeModStarts = host.routes("delegate/start").length;
  const beforeModSends = host.routes("thread/send").length;
  await b.call("council/generate-report", { topicId: live.topicId });
  const reportTask = await until(
    () => {
      const sendMatch = host
        .routes("thread/send")
        .slice(beforeModSends)
        .find((c) => String(c.body.message).includes("chair_interjections"));
      if (sendMatch) return String(sendMatch.body.message);
      const startMatch = host
        .routes("delegate/start")
        .slice(beforeModStarts)
        .find((c) => String(c.body.task).includes("chair_interjections"));
      if (startMatch) return String(startMatch.body.task);
      return "";
    },
    Boolean,
    8000,
  );
  assert.match(reportTask, /chair_interjections/);
  assert.match(reportTask, /冷启动恢复耗时/);

  // Interjections rejected on archived councils & invalid agenda IDs
  await assert.rejects(
    b.call("council/interject", {
      topicId: live.topicId,
      agendaId: "nonexistent",
      message: "Bad agenda",
    }),
    /Unknown agenda/,
  );
  await b.call("topics/update", {
    topicId: draft.topicId,
    patch: { status: "archived" },
  });
  await assert.rejects(
    b.call("council/interject", {
      topicId: draft.topicId,
      message: "Too late",
    }),
    /archived/i,
  );

  // Stop live backend before opening a second Store instance on the same dataDir for archive restore verification.
  await b.dispose();

  // Archive restore remaps interjection agendaId cleanly
  const store = await Store.open(host.dataDir);
  const restoredLiveId = await restoreArchive(
    store,
    inspectArchiveZip(
      archiveZip(hydrate(await store.full(await store.load(live.topicId)), true)),
    ),
  );
  const restoredLive = await store.load(restoredLiveId);
  const restoredHost = restoredLive.metadata.codexhost as {
    interjections: { agendaId: string | null; message: string }[];
  };
  assert.equal(restoredHost.interjections.length, 2);
  assert.equal(restoredHost.interjections[0].agendaId, null);
  assert.equal(
    restoredHost.interjections[1].agendaId,
    restoredLive.agendas[1].id,
  );
});

test("Section 3: capabilities schema, methods discovery, and zero localhost URLs in mobile payloads", async (t) => {
  const host = await mockHost(t);
  const b = await engine(host.dataDir, {});
  t.after(() => b.dispose());

  const cap = (await b.call("capabilities", {})) as Record<string, unknown>;
  assert.ok(new Ajv2020({ strict: false }).validate(capSchema, cap));
  assert.equal(cap.public_base_url, "");
  assert.ok(Array.isArray(cap.methods));
  for (const method of [
    "althing/topics/listPage",
    "althing/topics/bodies",
    "althing/council/mobile-convene",
    "althing/council/interject",
  ]) {
    assert.ok((cap.methods as string[]).includes(method));
    assert.ok(
      Object.hasOwn(cap.endpoints as Record<string, unknown>, method),
    );
  }

  await b.call("topics/create", { data: fixture });
  const r = (await b.call("reports/publish", {
    topicId: "study",
    data: { title: "Mobile Check", markdown_content: "# OK" },
  })) as Report;

  const payloads = [
    cap,
    await b.call("topics/list", {}),
    await b.call("topics/listPage", { limit: 10, offset: 0 }),
    await b.call("topics/get", { topicId: "study", summaryOnly: true }),
    await b.call("reports/get", { topicId: "study", reportId: r.id }),
    await b.call("events/since", { cursor: 0, topicId: "study" }),
    await b.call("council/runs", { topicId: "study" }),
  ];
  for (const payload of payloads) {
    const serialized = JSON.stringify(payload);
    assert.doesNotMatch(serialized, /https?:\/\/(?:127\.0\.0\.1|localhost)/i);
  }
});

test("v1.8.0: capabilities advertises brainstorming protocol & workflow, and mobile-convene launches facilitator-led brainstorming with branches", async (t) => {
  const host = await mockHost(t);
  const b = await engine(host.dataDir, {});
  try {
    const cap = (await b.call("capabilities", {})) as {
      features: Record<string, boolean>;
      protocols: { id: string; schema_hints?: Record<string, unknown> }[];
    };
    assert.ok(new Ajv2020({ strict: false }).validate(capSchema, cap));
    assert.equal(cap.features.brainstorming_workflow, true);
    const stormProto = cap.protocols.find((p) => p.id === "brainstorming");
    assert.ok(stormProto);
    assert.equal(stormProto.schema_hints?.facilitator_led, true);
    assert.deepEqual(stormProto.schema_hints?.stages, [
      "framing",
      "ideation",
      "convergence",
      "blueprint",
    ]);

    const res = (await b.call("council/mobile-convene", {
      prompt: "Brainstorm next-gen mobile collaboration tools",
      protocolId: "brainstorming",
      brainstormBranchMode: "custom",
      brainstormBranches: ["scamper", "rapid-validation"],
      locale: "en",
    })) as { topic: Topic; topicId: string };
    assert.equal(res.topic.protocol_id, "brainstorming");
    const hostMeta = res.topic.metadata.codexhost as {
      auto_mode?: string;
      brainstorm?: { branch_mode: string; branches: string[] };
    };
    assert.equal(hostMeta.auto_mode, "full_council");
    assert.deepEqual(hostMeta.brainstorm, {
      branch_mode: "custom",
      branches: ["scamper", "rapid-validation"],
    });
  } finally {
    await b.dispose();
  }
});
