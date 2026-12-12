import test from "node:test";
import assert from "node:assert/strict";
import { writeFile, chmod, rename, symlink, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { CodexHostBridge } from "../src/backend/codexhost-bridge.ts";
import { Orchestrator } from "../src/backend/orchestrator.ts";
import { Store } from "../src/backend/storage.ts";
import { HarnessHealthTracker } from "../src/backend/harness-health.ts";
import { recommendPanel } from "../src/backend/smart-panel.ts";
import type { Agent } from "../src/shared/agents.ts";
import { contribution, dispatch, fixture, until } from "./helpers.ts";
import { mockHost } from "./mock-host.ts";
import type { TestContext } from "node:test";

const answer =
  "Evidence supports the first result.\n\n- First observation\n- Second observation\n- Third observation\n\nStance tags: empirical, uncertain\n";
async function setup(t: TestContext, sequential = false) {
  const host = await mockHost(t);
  const store = await Store.open(host.dataDir);
  await store.transaction(null, (c) => {
    c.create("topic", fixture);
    if (sequential)
      c.patch("sub_agenda", "s", { execution_mode: "sequential" });
  });
  const make = () => new Orchestrator(store, new CodexHostBridge(host), 35);
  const o = make();
  await o.resume();
  return {
    host,
    store,
    o,
    make,
    async finishRun(id: string, output: string) {
      const runs = await until(
        () => o.runs("study"),
        (rs) => rs.some((r) => r.id === id && r.threadId && r.turnId),
      );
      host.finish(runs.find((r) => r.id === id)!.threadId!, output);
      const terminal = await until(
        () => o.runs("study"),
        (rs) =>
          rs.some(
            (r) => r.id === id && ["failed", "completed"].includes(r.status),
          ),
      );
      return terminal.find((r) => r.id === id)!;
    },
    wait: (id: string, status: string) =>
      until(
        () => o.runs("study"),
        (runs) => runs.find((r) => r.id === id)?.status === status,
      ),
  };
}
test("Host credentials, rotation and wire contracts including catalog-aware model refs", async (t) => {
  const h = await mockHost(t),
    b = new CodexHostBridge(h);
  assert.ok((await b.getStatus()).connected);
  await h.rotate();
  assert.equal((await b.getHostInfo()).id, "host");
  assert.equal(h.unauthorized, 1);
  await b.listProjects({ query: "Study" });
  await b.listHarnesses();
  await b.inspectHarness("other", "/p", true);
  await b.listThreads({ limit: 4 });
  for (const model of [
    "model~fast",
    "model~ultrafast",
    "literal~fast",
    { id: "direct", serviceTier: "ultrafast" as const },
  ]) {
    await b.delegateStart({
      harness: "codex",
      cwd: "/p",
      task: "Review",
      model,
      thinking: "high",
      taskName: "T",
      refs: ["https://example.org"],
    });
  }
  const starts = h.routes("delegate/start");
  assert.deepEqual(
    starts.map((s) => s.body.model),
    [
      { id: "model", serviceTier: "priority" },
      { id: "model", serviceTier: "ultrafast" },
      { id: "literal~fast" },
      { id: "direct", serviceTier: "ultrafast" },
    ],
  );
  assert.ok(
    starts.every(
      (s) =>
        s.body.watch &&
        s.body.thinkingOptionId === "high" &&
        !Object.hasOwn(s.body, "thinking"),
    ),
  );
  const tid = [...h.threads.keys()][0];
  await b.readThread(tid, "messages", 1, 2);
  await b.sendThread(tid, "Continue");
  await b.cancelThread(tid);
  assert.equal(h.routes("thread/read")[0].body.to, 2);
  const file = JSON.parse(await readFile(h.credPath, "utf8"));
  for (const patch of [
    { endpoint: "http://example.org" },
    { pid: -1 },
    { schemaVersion: 2 },
    { token: "short" },
  ]) {
    await writeFile(h.credPath, JSON.stringify({ ...file, ...patch }));
    assert.equal((await new CodexHostBridge(h).getStatus()).connected, false);
  }
  await h.rotate();
  await chmod(h.credPath, 0o644);
  assert.equal((await new CodexHostBridge(h).getStatus()).connected, false);
  const override = new CodexHostBridge(h, {
    externalEndpoint: h.endpoint,
    clientToken: h.token,
  });
  assert.ok((await override.getStatus()).connected);
  await chmod(h.credPath, 0o600);
  await rename(h.credPath, h.credPath + ".target");
  await symlink(h.credPath + ".target", h.credPath);
  assert.equal((await new CodexHostBridge(h).getStatus()).connected, false);
  b.dispose();
  override.dispose();
});
test("parallel opening, persisted progress, message fallback, thread continuation, synthesis and reports", async (t) => {
  const { host, store, o, wait } = await setup(t);
  try {
    const { runs, dispatch } = await o.dispatchRound("study", "s", {});
    await until(
      () => host.threads.size,
      (n) => n === 2,
    );
    await until(
      () => o.runs("study"),
      (rs) => rs.every((r) => !!r.threadId && !!r.progressText),
    );
    let live = await o.runs("study");
    assert.equal(
      (await store.load("study")).agendas[0].sub_agendas[0].current_activity,
      "Reviewing evidence",
    );
    host.finish(live[0].threadId!, answer, true);
    host.finish(live[1].threadId!, answer);
    await wait(runs[1].id, "completed");
    await wait(runs[0].id, "completed");
    const sub = (await store.load("study")).agendas[0].sub_agendas[0];
    assert.equal(sub.progress_pct, 67);
    assert.equal(sub.contributions.length, 2);
    assert.ok(
      sub.contributions.every(
        (c) =>
          c.dispatch_id === dispatch.id &&
          c.duration_ms! >= 0 &&
          c.full_content === answer &&
          c.key_points.length === 3,
      ),
    );
    assert.deepEqual(sub.contributions[0].stance_tags, [
      "empirical",
      "uncertain",
    ]);
    for (const round of ["critique", "rebuttal"]) {
      const d = await o.dispatchRound("study", "s", {
        round_type: round,
        target_panelist_ids: ["p1"],
        target_contribution_ids: [sub.contributions[1].id],
      });
      const calls = await until(
        () => host.routes("thread/send"),
        (rs) => rs.length === (round === "critique" ? 1 : 2),
      );
      assert.match(
        String(calls.at(-1)!.body.message),
        new RegExp(sub.contributions[1].id),
      );
      assert.equal(calls.at(-1)!.body.threadId, live[0].threadId);
      host.finish(live[0].threadId!, answer);
      await wait(d.runs[0].id, "completed");
      const con = (
        await store.load("study")
      ).agendas[0].sub_agendas[0].contributions.at(-1)!;
      assert.equal(con.kind, round);
      assert.deepEqual(con.target_contribution_ids, [sub.contributions[1].id]);
    }
    for (const [kind, params, body] of [
      ["synthesis", { subAgendaId: "s" }, "Supported consensus."],
      [
        "agenda_conclusion",
        { agendaId: "a", publishReport: true },
        JSON.stringify({
          conclusion_summary: "Adequate evidence",
          conclusion_key_points: ["A"],
          open_disagreements: ["B"],
        }),
      ],
      ["report", { completeTopic: true }, answer],
      [
        "plan",
        {},
        JSON.stringify({
          agendas: [
            { title: "Follow-up", sub_agendas: [{ title: "New analysis" }] },
          ],
        }),
      ],
    ] as const) {
      const r = await o.moderate(kind, "study", params);
      const x = await until(
        () => o.runs("study"),
        (rs) => {
          const run = rs.find((v) => v.id === r.id);
          return Boolean(run?.threadId && run?.turnId);
        },
      );
      host.finish(x.find((v) => v.id === r.id)!.threadId!, body);
      await wait(r.id, "completed");
    }
    const tree = await store.load("study");
    assert.equal(
      tree.agendas[0].sub_agendas[0].synthesis_summary,
      "Supported consensus.",
    );
    assert.equal(tree.agendas[0].sub_agendas[0].status, "completed");
    assert.deepEqual(tree.agendas[0].open_disagreements, ["B"]);
    assert.ok(tree.agendas[0].report_id);
    assert.ok(tree.final_report_id);
    assert.equal(tree.status, "completed");
    assert.equal(tree.reports.length, 2);
    assert.equal(tree.agendas[1].title, "Follow-up");
    assert.equal(tree.key_takeaways.length, 3);
  } finally {
    await o.dispose();
  }
});
test("long councils fit the Host request limit without losing public IDs or stored evidence", async (t) => {
  const { host, store, o, finishRun } = await setup(t);
  t.after(() => o.dispose());
  // Quotation marks expand twice in the nested JSON sent over HTTP.
  const question = '问题"'.repeat(120_000);
  const evidence = '数据"'.repeat(120_000);
  await store.transaction("study", (c) => {
    c.create("dispatch", { ...dispatch, prompt_full: question }, "s");
    c.create("contribution", { ...contribution, full_content: evidence }, "s");
  });
  const synthesis = await o.moderate("synthesis", "study", { subAgendaId: "s" });
  assert.equal((await finishRun(synthesis.id, "Shared conclusion")).status, "completed");
  const start = host.routes("delegate/start")[0].body;
  const fitsHost = (body: object) => {
    const bytes = Buffer.byteLength(JSON.stringify(body));
    assert.ok(bytes <= 2 * 1024 * 1024, `Host would reject ${bytes} bytes`);
  };
  fitsHost(start);
  assert.ok(String(start.task).includes(JSON.stringify(evidence)));
  await store.transaction("study", (c) => {
    c.create("contribution", {
      ...contribution,
      id: "c2",
      summary: "Minority view",
      full_content: evidence,
    }, "s");
  });
  const report = await o.moderate("report", "study", { prompt: "Compare sources" });
  assert.equal((await finishRun(report.id, "Report")).status, "completed");
  const sent = host.routes("thread/send")[0].body;
  fitsHost(sent);
  const message = String(sent.message);
  assert.match(message, /Compare sources/);
  assert.match(message, /Disclose this limitation/);
  assert.match(message, /Shared conclusion/);
  assert.match(message, /"id":"c2"/);
  assert.match(message, /Minority view/);
  assert.ok(!message.includes(JSON.stringify(evidence)));
  const sub = (await store.load("study")).agendas[0].sub_agendas[0];
  assert.equal(sub.contributions[1].full_content, evidence);
  assert.equal(sub.dispatches[0].prompt_full, question);
});
test("sequential order, failure, cancellation and retry preserve a single outstanding slot", async (t) => {
  const { host, store, o, wait } = await setup(t, true);
  try {
    const { runs } = await o.dispatchRound("study", "s", {});
    await until(
      () => host.threads.size,
      (n) => n === 1,
    );
    await delay(100);
    assert.equal(host.threads.size, 1);
    const first = [...host.threads.values()][0];
    first.status = "failed";
    await wait(runs[0].id, "failed");
    assert.match((await o.runs("study"))[0].error!, /Harness exited/);
    await until(
      () => host.threads.size,
      (n) => n === 2,
    );
    await o.cancel("study", runs[1].id);
    await wait(runs[1].id, "cancelled");
    assert.equal(host.routes("thread/cancel").length, 1);
    const before = (await store.load("study")).agendas[0].sub_agendas[0];
    assert.equal(before.contributions.length, 0);
    assert.equal(before.progress_pct, 0);
    await assert.rejects(
      o.moderate("synthesis", "study", { subAgendaId: "s" }),
      /Outstanding/,
    );
    const r = await o.retry("study", runs[0].id);
    await assert.rejects(o.retry("study", runs[0].id));
    const live = await until(
      () => o.runs("study"),
      (rs) => {
        const run = rs.find((x) => x.id === r.id);
        return Boolean(run?.threadId && run?.turnId);
      },
    );
    host.finish(live.find((x) => x.id === r.id)!.threadId!, answer);
    await wait(r.id, "completed");
    const after = (await store.load("study")).agendas[0].sub_agendas[0];
    assert.equal(after.contributions.length, 1);
    assert.equal(after.progress_pct, 33);
  } finally {
    await o.dispose();
  }
});
test("restart resumes polling durable thread IDs, ingests once and dispose stops polling", async (t) => {
  const { host, store, o, make } = await setup(t);
  const r = (
    await o.dispatchRound("study", "s", { target_panelist_ids: ["p1"] })
  ).runs[0];
  const live = await until(
    () => o.runs("study"),
    (rs) => !!rs[0].threadId,
  );
  await o.dispose();
  const reads = host.reads;
  await delay(125);
  assert.equal(host.reads, reads);
  host.finish(live[0].threadId!, answer);
  const resumed = make();
  try {
    await resumed.resume();
    await until(
      () => resumed.runs("study"),
      (rs) => rs[0].id === r.id && rs[0].status === "completed",
    );
    assert.equal(host.routes("delegate/start").length, 1);
    assert.equal(
      (await store.load("study")).agendas[0].sub_agendas[0].contributions
        .length,
      1,
    );
    await delay(180);
    const idle = host.reads;
    await delay(100);
    assert.equal(host.reads, idle);
  } finally {
    await resumed.dispose();
  }
});
test("cached credentials recover when a restarted Host moves to another port", async (t) => {
  const first = await mockHost(t),
    bridge = new CodexHostBridge(first);
  assert.ok((await bridge.getStatus()).connected);
  const second = await mockHost(t);
  await writeFile(first.credPath, await readFile(second.credPath));
  await first.stop();
  try {
    assert.equal((await bridge.getHostInfo()).id, "host");
    assert.equal(second.routes("host/info").length, 1);
  } finally {
    bridge.dispose();
  }
});
test("a continued Thread cannot republish the previous turn or a user message", async (t) => {
  const { host, store, o, wait } = await setup(t);
  try {
    const opening = (
      await o.dispatchRound("study", "s", { target_panelist_ids: ["p1"] })
    ).runs[0];
    const first = await until(
      () => o.runs("study"),
      (rs) => !!rs[0].threadId,
    );
    const thread = host.threads.get(first[0].threadId!)!;
    const oldTurn = thread.turnId;
    host.finish(thread.threadId, answer);
    await wait(opening.id, "completed");
    const critique = (
      await o.dispatchRound("study", "s", {
        round_type: "critique",
        target_panelist_ids: ["p1"],
      })
    ).runs[0];
    await until(
      () => host.routes("thread/send").length,
      (n) => n === 1,
    );
    const newTurn = thread.turnId;
    Object.assign(thread, {
      turnId: oldTurn,
      status: "completed",
      output: answer,
    });
    await delay(125);
    assert.equal((await o.runs("study")).at(-1)!.status, "running");
    Object.assign(thread, {
      turnId: newTurn,
      status: "completed",
      output: "",
      final: "",
    });
    await wait(critique.id, "failed");
    assert.match(
      (await o.runs("study")).at(-1)!.error!,
      /without a final response/,
    );
    assert.equal(
      (await store.load("study")).agendas[0].sub_agendas[0].contributions
        .length,
      1,
    );
  } finally {
    await o.dispose();
  }
});

test("workspace inventory merges project roots, default and recent local paths before filtering", async (t) => {
  const h = await mockHost(t),
    b = new CodexHostBridge(h);
  h.options.defaultWorkspace = "/projects/study/";
  h.options.threadCwds = [
    "/projects/study",
    "/projects/recent",
    "",
    "C:\\Data\\Lab",
    "c:\\data\\lab",
  ];
  try {
    const all = await b.workspaces();
    assert.deepEqual(
      all.projects.map((p) => p.name),
      ["Study", "recent", "Lab"],
    );
    assert.ok(h.routes("thread/list").some((r) => r.body.limit === 100));
    h.options.emptyProjects = true;
    const merged = await b.workspaces();
    assert.equal(merged.total, 3);
    assert.equal(merged.projects[0].cwd, "/projects/study/");
    assert.deepEqual(
      (await b.workspaces({ query: "recent" })).projects.map((p) => p.cwd),
      ["/projects/recent"],
    );
  } finally {
    b.dispose();
  }
});

test("agenda conclusions normalize fenced object arrays and publish distinct report sections", async (t) => {
  const { o, host, store, finishRun } = await setup(t);
  t.after(() => o.dispose());
  const run = await o.moderate("agenda_conclusion", "study", {
    agendaId: "a",
    publishReport: true,
  });
  const payload = {
    conclusion_summary: "延长开放时间。",
    conclusion_key_points: [
      {
        dispatch_id: "round-1",
        claim: "晚间需求明确。",
        evidence: ["观察记录"],
      },
      42,
    ],
    open_disagreements: [
      {
        topic: "周末排班",
        positions: [
          { name: "甲", view: "轮值" },
          { name: "乙", view: "固定班次" },
        ],
      },
    ],
  };
  const done = await finishRun(
    run.id,
    '说明 {"example":true}\n```json\n' +
      JSON.stringify(payload) +
      "\n```\n以上为议程结论。",
  );
  assert.equal(done.status, "completed", done.error);
  const prompt = String(host.routes("delegate/start")[0].body.task);
  assert.match(prompt, /only one JSON object/);
  assert.match(prompt, /open_disagreements \(string\[\]\)/);
  const agenda = (await store.load("study")).agendas[0];
  assert.equal(agenda.conclusion_summary, payload.conclusion_summary);
  assert.match(agenda.conclusion_key_points[0], /晚间需求明确。.*观察记录/);
  assert.equal(agenda.conclusion_key_points[1], "42");
  assert.match(
    agenda.open_disagreements[0],
    /周末排班.*甲.*轮值.*乙.*固定班次/,
  );
  const body = (await store.report("study", done.reportId!)).markdown_content!;
  assert.ok(body.includes("## 结论摘要\n\n" + agenda.conclusion_summary));
  assert.ok(
    body.includes(
      "## 关键结论\n\n- " + agenda.conclusion_key_points.join("\n- "),
    ),
  );
  assert.ok(body.includes("## 未决分歧\n\n- " + agenda.open_disagreements[0]));
});

test("agenda conclusions tolerate omitted arrays and Markdown-only responses", async (t) => {
  const { o, store, finishRun } = await setup(t);
  t.after(() => o.dispose());
  for (const [reply, summary, points, disagreements] of [
    [
      '下面是结果： {"conclusion_summary":"保留时段 {A}。","conclusion_key_points":["记录到访量"]} 完毕。',
      "保留时段 {A}。",
      ["记录到访量"],
      [],
    ],
    [
      '{"conclusion_summary":"继续观察。","open_disagreements":null}',
      "继续观察。",
      [],
      [],
    ],
    [
      "# 本轮结论\n\n延长周末时段。\n\n## 关键结论\n- 统计晚间到访量。\n\n## 未决分歧\n- 是否需要提前开馆？",
      "延长周末时段。",
      ["统计晚间到访量。"],
      ["是否需要提前开馆？"],
    ],
  ] as const) {
    const run = await o.moderate("agenda_conclusion", "study", {
      agendaId: "a",
      publishReport: true,
    });
    const done = await finishRun(run.id, reply);
    assert.equal(done.status, "completed", done.error);
    const a = (await store.load("study")).agendas[0];
    assert.equal(a.conclusion_summary, summary);
    assert.deepEqual(a.conclusion_key_points, points);
    assert.deepEqual(a.open_disagreements, disagreements);
    assert.equal(a.report_id, done.reportId);
  }
});

test("final report selects executive prose and substantive findings after metadata and TOC links", async (t) => {
  const { o, store, finishRun } = await setup(t);
  t.after(() => o.dispose());
  const meta = "2026 年 11 月 23 日 · `rapid-panel` · 主题 ID `study`";
  const links = "- [A1 主议程结论](#a1-conclusion)\n- [附录](#appendix)";
  const findings = [
    "2026 年 11 月 23 日的观察确认了晚间需求。",
    "延长服务时段，详见[记录](#evidence)。",
  ];
  const summary = "调查支持延长周末开放时间。";
  for (const hasSummary of [true, false]) {
    const report = [
      "# 年度报告\n" + meta.replace("主题 ID", "话题 ID"),
      '<a id="start"></a>',
      links,
      "---",
      "[返回目录](#toc)",
      "| 班次 | 人数 |\n| --- | --- |\n| 晚 | 20 |",
      ...(hasSummary
        ? ["## 背景", "开放时间已经调整过一次。", "## 执行摘要"]
        : []),
      summary,
      "## 主要发现",
      ...findings.map((s) => "- " + s),
      "***",
      '```json\n{"summary":"附录中的示例，不是报告摘要。"}\n```',
    ].join("\n\n");
    const run = await o.moderate("report", "study", { completeTopic: true });
    const done = await finishRun(run.id, report);
    assert.equal(done.status, "completed", done.error);
    const topic = await store.load("study");
    assert.equal(topic.executive_summary, summary);
    assert.deepEqual(topic.key_takeaways, findings);
    assert.equal(
      (await store.report("study", done.reportId!)).markdown_content,
      report,
    );
  }
});

test("structured panelist output retains verbatim response and readable findings and tags", async (t) => {
  const { o, store, finishRun } = await setup(t);
  t.after(() => o.dispose());
  const { runs } = await o.dispatchRound("study", "s", {
    target_panelist_ids: ["p1"],
  });
  const output =
    "结果如下：\n" +
    JSON.stringify({
      summary: "继续评估。",
      key_points: [{ claim: "样本较小" }, { location: "北区", count: 7 }, 0],
      stance_tags: [{ title: "条件支持" }, "需复核"],
    }) +
    "\n已完成。";
  const done = await finishRun(runs[0].id, output);
  assert.equal(done.status, "completed", done.error);
  const c = (await store.load("study")).agendas[0].sub_agendas[0]
    .contributions[0];
  assert.equal(c.full_content, output);
  assert.equal(c.summary, "继续评估。");
  assert.equal(c.key_points[0], "样本较小");
  assert.match(c.key_points[1], /location: 北区.*count: 7/);
  assert.equal(c.key_points[2], "0");
  assert.deepEqual(c.stance_tags, ["条件支持", "需复核"]);
  for (const marker of ["**Stance tags:**", "**立场标签**："]) {
    const { runs } = await o.dispatchRound("study", "s", {
      target_panelist_ids: ["p1"],
    });
    const done = await finishRun(
      runs[0].id,
      '话题 ID `study`\n<a id="anchor"></a>\n\n观察结果。\n\n' +
        marker +
        " 复核，观察",
    );
    assert.equal(done.status, "completed");
    const last = (
      await store.load("study")
    ).agendas[0].sub_agendas[0].contributions.at(-1)!;
    assert.equal(last.summary, "观察结果。");
    assert.deepEqual(last.stance_tags, ["复核", "观察"]);
  }
});

test("plan reads a complete JSON object between commentary, respecting quoted braces and escapes", async (t) => {
  const { o, host, store, finishRun } = await setup(t);
  t.after(() => o.dispose());
  const title = '检查 "} {" 标记';
  const plan = { agendas: [{ title, sub_agendas: [{ title: "第二阶段" }] }] };
  const run = await o.moderate("plan", "study", {});
  const done = await finishRun(
    run.id,
    "格式 {示例}。\n" + JSON.stringify(plan) + "\n说明 {结束}。",
  );
  assert.equal(done.status, "completed", done.error);
  assert.equal((await store.load("study")).agendas.at(-1)!.title, title);
  assert.match(
    String(host.routes("delegate/start")[0].body.task),
    /only one JSON object/,
  );
  const invalid = await o.moderate("plan", "study", {});
  const before = (await store.load("study")).agendas;
  const failed = await finishRun(
    invalid.id,
    '{"agendas":[{"title":"First"},{"title":0}]}',
  );
  assert.equal(failed.status, "failed");
  assert.match(failed.error!, /agendas\[1\].title/);
  assert.deepEqual((await store.load("study")).agendas, before);
});

test("published agenda conclusions use English headings by default and the requested locale", async (t) => {
  const { o, store, finishRun } = await setup(t);
  t.after(() => o.dispose());
  for (const [locale, headings] of [
    [undefined, ["Summary", "Key Findings", "Open Disagreements"]],
    ["ko", ["요약", "핵심 결론", "미해결 쟁점"]],
  ] as const) {
    const run = await o.moderate("agenda_conclusion", "study", {
      agendaId: "a",
      publishReport: true,
      locale,
    });
    const done = await finishRun(
      run.id,
      JSON.stringify({ conclusion_summary: "Extend the trial by one week." }),
    );
    assert.equal(done.status, "completed", done.error);
    const report = await store.report("study", done.reportId!);
    for (const heading of headings)
      assert.ok(report.markdown_content?.includes("## " + heading), heading);
    assert.ok(
      report.html_content?.includes('<html lang="' + (locale || "en") + '">'),
    );
  }
});

test("council links child expert and secondary moderator runs under council_thread_id via parentThreadId without watch loops", async (t) => {
  const { o, host, store, finishRun } = await setup(t);
  t.after(() => o.dispose());

  // 1. First moderator run (plan) establishes council_thread_id as root (no parentThreadId).
  const plan = await o.moderate("plan", "study", {});
  const planDone = await finishRun(
    plan.id,
    JSON.stringify({
      agendas: [
        {
          id: "ag-tree",
          title: "Hierarchy",
          sub_agendas: [
            { id: "sub-tree", title: "Sub-thread check" },
            { id: "sub-tree-2", title: "Cross-sub-agenda reuse check" },
          ],
        },
      ],
    }),
  );
  assert.equal(planDone.status, "completed");
  const planStart = host.routes("delegate/start")[0].body;
  assert.equal(planStart.parentThreadId, undefined);
  assert.equal(planStart.watch, true);
  assert.equal(planStart.taskName, fixture.title);
  const mainThreadId = planDone.threadId!;

  // 2. First sub-agenda opening delegates 1 persistent child thread per expert seat (parentThreadId = mainThreadId, watch = false).
  const { runs } = await o.dispatchRound("study", "sub-tree", {});
  const started = await until(
    () => o.runs("study"),
    (rs) =>
      runs.every((run) => {
        const x = rs.find((v) => v.id === run.id);
        return Boolean(x?.threadId && x?.turnId);
      }),
  );
  const childStarts = host.routes("delegate/start").slice(1);
  assert.equal(childStarts.length, 2);
  for (const call of childStarts) {
    assert.equal(call.body.parentThreadId, mainThreadId);
    assert.equal(call.body.watch, false);
    assert.ok(String(call.body.taskName).includes("·"));
  }

  // 3. Card exposes council_thread_id and deduplicated sub_threads excluding mainThreadId.
  const [card] = await store.list();
  assert.equal(card.council_thread_id, mainThreadId);
  assert.equal(card.sub_threads?.length, 2);
  assert.ok(
    card.sub_threads!.every(
      (st) => st.threadId !== mainThreadId && st.kind === "panelist",
    ),
  );
  for (const run of runs) {
    const tid = started.find((x) => x.id === run.id)!.threadId!;
    host.finish(tid, answer);
  }
  await until(
    () => o.runs("study"),
    (rs) =>
      runs.every((run) => rs.find((x) => x.id === run.id)?.status === "completed"),
  );

  // 4. Second sub-agenda opening REUSES those exact 2 persistent seat threads via thread/send (watch: false) — ZERO new threads!
  const beforeSub2Starts = host.routes("delegate/start").length;
  const sub2 = await o.dispatchRound("study", "sub-tree-2", {});
  const startedSub2 = await until(
    () => o.runs("study"),
    (rs) =>
      sub2.runs.every((run) => {
        const x = rs.find((v) => v.id === run.id);
        return Boolean(x?.threadId && x?.turnId);
      }),
  );
  assert.equal(host.routes("delegate/start").length, beforeSub2Starts);
  const sub2Sends = host.routes("thread/send");
  assert.equal(sub2Sends.length, 2);
  assert.ok(sub2Sends.every((s) => s.body.watch === false));
  for (const run of sub2.runs) {
    const tid = startedSub2.find((x) => x.id === run.id)!.threadId!;
    host.finish(tid, answer);
  }
  await until(
    () => o.runs("study"),
    (rs) =>
      sub2.runs.every((run) => rs.find((x) => x.id === run.id)?.status === "completed"),
  );

  // 5. Subsequent moderator run (report) REUSES mainThreadId via thread/send (watch: false) instead of spawning extra threads!
  const beforeModStarts = host.routes("delegate/start").length;
  const rep = await o.moderate("report", "study", {});
  const repDone = await finishRun(rep.id, "# Final Report\n\nSummary.");
  assert.equal(repDone.threadId, mainThreadId);
  assert.equal(host.routes("delegate/start").length, beforeModStarts);
  const repSend = host.routes("thread/send").at(-1)!.body;
  assert.equal(repSend.threadId, mainThreadId);
  assert.equal(repSend.watch, false);
  // Entire council with 2 sub-agendas + plan + report uses ONLY 1 main + 2 expert threads = 3 threads total!
  assert.equal(host.threads.size, 3);
});

test("P0-2: HTTP 400 unsupported thought_level automatically downgrades to Auto and clears seat thinking", async (t) => {
  const { host, store, o, wait } = await setup(t);
  t.after(() => o.dispose());

  await store.transaction("study", (c) => {
    const meta = c.tree.metadata.codexhost as Record<string, unknown>;
    meta.panelist_threads = {
      p1: {
        harnessId: "codebuddy",
        model: { id: "kimi-k3.1-pro" },
        thinking: "xhigh",
        threadId: null,
      },
    };
    c.emit("topic.updated", "study");
  });

  host.options.onDelegateStart = (body) => {
    if (body.harness === "codebuddy" && body.thinkingOptionId === "xhigh") {
      return {
        status: 400,
        body: {
          error: {
            message: "CodeBuddy: Unavailable CodeBuddy thought_level selection",
          },
        },
      };
    }
  };

  const { runs } = await o.dispatchRound("study", "s", {
    target_panelist_ids: ["p1"],
  });
  const live = await until(
    () => o.runs("study"),
    (rs) => !!rs.find((r) => r.id === runs[0].id)?.threadId,
  );
  const run = live.find((r) => r.id === runs[0].id)!;
  assert.equal(run.thinking, "");
  assert.equal(run.downgradedThinking, true);

  const starts = host.routes("delegate/start");
  assert.equal(starts.length, 2);
  assert.equal(starts[0].body.thinkingOptionId, "xhigh");
  assert.equal(starts[1].body.thinkingOptionId, undefined);
  assert.match(String(starts[1].body.requestId), /-nothink$/);

  host.finish(run.threadId!, answer);
  await wait(run.id, "completed");
  const updated = await store.load("study");
  const savedSeat = (
    updated.metadata.codexhost as {
      panelist_threads: Record<string, { thinking: string }>;
    }
  ).panelist_threads.p1;
  assert.equal(savedSeat.thinking, "");
});

test("P0-3: retry reloads updated panelist_threads and synthesis supports allowFailedSlots & waiveRun", async (t) => {
  const { host, store, o, wait } = await setup(t);
  t.after(() => o.dispose());

  const { runs } = await o.dispatchRound("study", "s", {});
  const started = await until(
    () => o.runs("study"),
    (rs) => runs.every((run) => Boolean(rs.find((x) => x.id === run.id)?.threadId)),
  );
  const r1 = started.find((x) => x.panelistId === "p1")!;
  const r2 = started.find((x) => x.panelistId === "p2")!;

  // Fail p1, complete p2.
  host.threads.get(r1.threadId!)!.status = "failed";
  host.finish(r2.threadId!, answer);
  await wait(r1.id, "failed");
  await wait(r2.id, "completed");

  // Default synthesis still blocks unresolved failed slots.
  await assert.rejects(
    o.moderate("synthesis", "study", { subAgendaId: "s" }),
    /Outstanding/,
  );

  // Part 1: allowFailedSlots: true succeeds and forwards failed_slots to moderator.
  const syn = await o.moderate("synthesis", "study", {
    subAgendaId: "s",
    allowFailedSlots: true,
  });
  const synStarted = await until(
    () => o.runs("study"),
    (rs) => Boolean(rs.find((x) => x.id === syn.id)?.threadId),
  );
  const synReq = host.routes("delegate/start").at(-1)!.body;
  assert.match(String(synReq.task), /"failed_slots"/);
  assert.match(String(synReq.task), /"p1"/);
  host.finish(
    synStarted.find((x) => x.id === syn.id)!.threadId!,
    "Synthesis with 1 failed seat noted.",
  );
  await wait(syn.id, "completed");

  // Part 2: Update p1 harness/model/thinking in panelist_threads and retry -> new run uses updated config!
  await store.transaction("study", (c) => {
    const meta = c.tree.metadata.codexhost as Record<string, unknown>;
    meta.panelist_threads = {
      ...(meta.panelist_threads as Record<string, unknown>),
      p1: {
        harnessId: "other",
        model: { id: "model" },
        thinking: "",
        threadId: null,
      },
    };
    c.patch("topic", "study", {
      panelists: c.tree.panelists.map((p) =>
        p.id === "p1" ? { ...p, provider: "other", reasoning_effort: "Auto" } : p,
      ),
    });
  });
  const beforeStarts = host.routes("delegate/start").length;
  const retried = await o.retry("study", r1.id);
  assert.equal(retried.harnessId, "other");
  assert.equal(retried.thinking, "");
  await until(() => host.routes("delegate/start").length > beforeStarts, Boolean, 5000);
  const retryStart = host.routes("delegate/start").at(-1)!.body;
  assert.equal(retryStart.harness, "other");
  assert.equal(retryStart.thinkingOptionId, undefined);
  const retryLive = await until(
    () => o.runs("study"),
    (rs) => Boolean(rs.find((x) => x.id === retried.id)?.threadId),
  );
  host.finish(retryLive.find((x) => x.id === retried.id)!.threadId!, answer);
  await wait(retried.id, "completed");

  // Part 3: waiveRun unblocks standard synthesis on s2 without allowFailedSlots.
  const round2 = await o.dispatchRound("study", "s2", {});
  const started2 = await until(
    () => o.runs("study"),
    (rs) =>
      round2.runs.every((run) => {
        const x = rs.find((v) => v.id === run.id);
        return Boolean(x?.threadId && x?.turnId);
      }),
  );
  const s2p1 = started2.find((x) => x.id === round2.runs[0].id)!;
  const s2p2 = started2.find((x) => x.id === round2.runs[1].id)!;
  host.threads.get(s2p1.threadId!)!.status = "failed";
  host.finish(s2p2.threadId!, answer);
  await wait(s2p1.id, "failed");
  await wait(s2p2.id, "completed");
  await assert.rejects(
    o.moderate("synthesis", "study", { subAgendaId: "s2" }),
    /Outstanding/,
  );
  const waived = await o.waiveRun("study", s2p1.id);
  assert.equal(waived.waived, true);
  const syn2 = await o.moderate("synthesis", "study", { subAgendaId: "s2" });
  const syn2Live = await until(
    () => o.runs("study"),
    (rs) => {
      const x = rs.find((v) => v.id === syn2.id);
      return Boolean(x?.threadId && x?.turnId);
    },
  );
  host.finish(
    syn2Live.find((x) => x.id === syn2.id)!.threadId!,
    "Waived seat synthesis complete.",
  );
  await wait(syn2.id, "completed");
});

test("P0-1: full_council mode auto-advances plan -> parallel roots -> critique -> synthesis -> agenda_conclusion -> final report", async (t) => {
  const host = await mockHost(t);
  const store = await Store.open(host.dataDir);
  await store.transaction(null, (c) => {
    c.create("topic", {
      ...fixture,
      id: "auto-council",
      protocol_id: "council-standard",
      status: "in_progress",
      agendas: [],
      metadata: {
        codexhost: {
          project_cwd: "/projects/study",
          project_label: "Study",
          auto_dispatch: true,
          auto_mode: "full_council",
          panelist_threads: {
            p1: { harnessId: "codex", model: { id: "model" }, thinking: "" },
            p2: { harnessId: "other", model: { id: "model" }, thinking: "" },
          },
          moderator_config: {
            harnessId: "codex",
            model: { id: "model" },
            thinking: "",
          },
        },
      },
    });
  });

  const o = new Orchestrator(store, new CodexHostBridge(host), 30);
  t.after(() => o.dispose());
  await o.resume();

  // Auto-respond to every delegated thread based on latest turn prompt (thread/send or delegate/start) — zero manual intervention!
  const responded = new Set<string>();
  const responder = setInterval(() => {
    for (const [tid, thread] of host.threads) {
      if (thread.status !== "running") continue;
      const key = `${tid}:${thread.turnId}`;
      if (responded.has(key)) continue;
      const latestSend = host
        .routes("thread/send")
        .findLast((c) => c.body.threadId === tid);
      const startCall = host
        .routes("delegate/start")
        .find((_, idx) => `thr-${idx + 1}` === tid);
      const task = String(
        latestSend ? latestSend.body.message : (startCall?.body.task ?? ""),
      );
      responded.add(key);
      if (task.includes("Its agendas field is a non-empty array")) {
        host.finish(
          tid,
          JSON.stringify({
            agendas: [
              {
                id: "ag-1",
                title: "Agenda One",
                sub_agendas: [
                  { id: "sa-1-1", title: "Root A", depends_on: [] },
                  { id: "sa-1-2", title: "Root B", depends_on: [] },
                ],
              },
              {
                id: "ag-2",
                title: "Agenda Two",
                sub_agendas: [
                  {
                    id: "sa-2-1",
                    title: "Dependent C",
                    depends_on: ["sa-1-1", "sa-1-2"],
                  },
                ],
              },
            ],
          }),
        );
      } else if (task.includes("Use conclusion_summary")) {
        host.finish(
          tid,
          JSON.stringify({
            conclusion_summary: "Agenda concluded cleanly.",
            conclusion_key_points: ["Point 1"],
            open_disagreements: [],
          }),
        );
      } else if (task.includes("Write a standalone GitHub-Flavored Markdown report")) {
        host.finish(
          tid,
          "# Final Council Report\n\n## Executive Summary\n\nAll agendas converged.\n\n## Key Findings\n\n- Consensus achieved across all 3 sub-agendas.",
        );
      } else if (task.includes("Synthesize the evidence, consensus")) {
        host.finish(tid, "Sub-agenda synthesis consensus reached.");
      } else {
        host.finish(tid, answer);
      }
    }
  }, 20);
  t.after(() => clearInterval(responder));

  await o.moderate("plan", "auto-council", { locale: "en" });

  const doneTopic = await until(
    () => store.load("auto-council"),
    (topic) => topic.status === "completed",
    12_000,
  );

  assert.equal(doneTopic.status, "completed");
  assert.ok(doneTopic.final_report_id);
  assert.equal(doneTopic.agendas.length, 2);
  assert.ok(doneTopic.agendas.every((a) => a.status === "completed" && !!a.report_id));
  const subs = doneTopic.agendas.flatMap((a) => a.sub_agendas);
  assert.equal(subs.length, 3);
  for (const sub of subs) {
    assert.equal(sub.status, "completed", `${sub.id} should be completed`);
    assert.deepEqual(
      sub.dispatches.map((d) => d.round_type),
      ["opening", "critique"],
      `${sub.id} should auto-run opening -> critique`,
    );
    assert.equal(sub.contributions.length, 4);
    assert.ok(sub.synthesis_summary);
  }
  assert.equal(doneTopic.reports.length, 3); // 2 agenda reports + 1 final report
  // v1.7.1: Entire 2-agenda / 3-sub-agenda / 2-round / 3-synthesis / 2-conclusion / 1-report council
  // runs inside ONLY 1 main council thread + 2 persistent expert child threads = 3 threads total!
  assert.equal(host.threads.size, 3);
});

test("v1.7.1: stale or deleted reused seat thread falls back transparently to a fresh child thread", async (t) => {
  const { o, host, finishRun } = await setup(t);
  t.after(() => o.dispose());
  const plan = await o.moderate("plan", "study", {});
  const planDone = await finishRun(
    plan.id,
    JSON.stringify({
      agendas: [
        {
          id: "ag-fb",
          title: "Fallback",
          sub_agendas: [
            { id: "sa-fb-1", title: "One" },
            { id: "sa-fb-2", title: "Two" },
          ],
        },
      ],
    }),
  );
  const mainId = planDone.threadId!;
  const r1 = (
    await o.dispatchRound("study", "sa-fb-1", { target_panelist_ids: ["p1"] })
  ).runs[0];
  const r1Done = await finishRun(r1.id, answer);
  const oldP1Thread = r1Done.threadId!;
  // Simulate the old seat thread disappearing on Host (404 on thread/read).
  host.threads.delete(oldP1Thread);

  const r2 = (
    await o.dispatchRound("study", "sa-fb-2", { target_panelist_ids: ["p1"] })
  ).runs[0];
  const r2Done = await finishRun(r2.id, answer);
  assert.equal(r2Done.status, "completed");
  assert.ok(r2Done.threadId && r2Done.threadId !== oldP1Thread);
  const fallbackStart = host.routes("delegate/start").at(-1)!.body;
  assert.equal(fallbackStart.parentThreadId, mainId);
  assert.equal(fallbackStart.watch, false);
});

test("v1.7.2: AI plan automatically remaps colliding agenda/sub-agenda IDs across topics, preserves depends_on, and omits failed_slots from plan prompt", async (t) => {
  const host = await mockHost(t);
  const store = await Store.open(host.dataDir);
  // 1. Existing older topic already owns agenda-1, sub-1-1, sub-1-2, agenda-2, sub-2-1!
  await store.transaction(null, (c) =>
    c.create("topic", {
      ...fixture,
      id: "older-topic",
      agendas: [
        {
          id: "agenda-1",
          title: "Old Agenda 1",
          sub_agendas: [
            { id: "sub-1-1", title: "Old Sub 1.1" },
            { id: "sub-1-2", title: "Old Sub 1.2" },
          ],
        },
        {
          id: "agenda-2",
          title: "Old Agenda 2",
          sub_agendas: [{ id: "sub-2-1", title: "Old Sub 2.1" }],
        },
      ],
    }),
  );
  // 2. New topic starts planning and moderator emits the EXACT same colliding IDs + an intra-plan duplicate + an invalid ID!
  await store.transaction(null, (c) =>
    c.create("topic", {
      ...fixture,
      id: "new-topic",
      agendas: [],
      metadata: {
        codexhost: {
          project_cwd: "/projects/study",
          project_label: "Study",
          auto_dispatch: false,
          auto_mode: "off",
          runs: [
            {
              id: "prev-failed-plan",
              kind: "plan",
              topicId: "new-topic",
              harnessId: "codex",
              model: { id: "model" },
              thinking: "",
              threadId: null,
              status: "failed",
              error: "Old failure",
              startedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        },
      },
    }),
  );

  const o = new Orchestrator(store, new CodexHostBridge(host), 30);
  try {
    await o.resume();

    const planRun = await o.moderate("plan", "new-topic", { locale: "zh-CN" });
    const live = await until(
      () => o.runs("new-topic"),
      (rs) => {
        const x = rs.find((r) => r.id === planRun.id);
        return Boolean(x?.threadId && x?.turnId);
      },
    );
    // Plan prompt must NOT include failed_slots or instruct recording failed moderator runs.
    const planTask = String(host.routes("delegate/start").at(-1)!.body.task);
    assert.ok(!planTask.includes('"failed_slots"'));
    assert.ok(!planTask.includes("failed or omitted slots"));

    host.finish(
      live.find((r) => r.id === planRun.id)!.threadId!,
      JSON.stringify({
        agendas: [
          {
            id: "agenda-1",
            title: "新议程一",
            objective: "目标一",
            sub_agendas: [
              { id: "sub-1-1", title: "子议题 1.1", depends_on: [] },
              { id: "sub-1-2", title: "子议题 1.2", depends_on: ["sub-1-1"] },
              { id: "sub-1-2", title: "重复ID子议题", depends_on: ["sub-1-1", "nonexistent-dep"] },
            ],
          },
          {
            id: "议程 二 (非法字符)",
            title: "新议程二",
            objective: "目标二",
            sub_agendas: [
              { id: "sub-2-1", title: "子议题 2.1", depends_on: ["sub-1-1", "sub-1-2"] },
            ],
          },
        ],
      }),
    );
    await until(
      () => o.runs("new-topic"),
      (rs) => rs.find((r) => r.id === planRun.id)?.status === "completed",
    );

    const loaded = await store.serial(() => store.load("new-topic"));
    assert.equal(loaded.agendas.length, 2);
    const [a1, a2] = loaded.agendas;
    assert.notEqual(a1.id, "agenda-1");
    assert.match(a1.id, /^agenda-1-[0-9a-f]{8}$/);
    assert.equal(a1.sub_agendas.length, 3);
    const [s11, s12, s12Dup] = a1.sub_agendas;
    const [s21] = a2.sub_agendas;
    assert.notEqual(s11.id, "sub-1-1");
    assert.notEqual(s12.id, "sub-1-2");
    assert.notEqual(s12Dup.id, s12.id);
    assert.notEqual(s21.id, "sub-2-1");
    // depends_on links were cleanly remapped to the newly minted IDs and unknown dep dropped!
    assert.deepEqual(s12.depends_on, [s11.id]);
    assert.deepEqual(s12Dup.depends_on, [s11.id]);
    assert.deepEqual(s21.depends_on, [s11.id, s12.id]);
  } finally {
    await o.dispose();
  }
});

test("v1.7.2: Orchestrator.resume() auto-recovers a stuck council whose plan failed with Resource ID already exists and launches Round 1", async (t) => {
  const host = await mockHost(t);
  const store = await Store.open(host.dataDir);
  // Older topic claims agenda-1 and sub-1-1.
  await store.transaction(null, (c) =>
    c.create("topic", {
      ...fixture,
      id: "prior-council",
      agendas: [
        {
          id: "agenda-1",
          title: "Prior Agenda",
          sub_agendas: [{ id: "sub-1-1", title: "Prior Sub" }],
        },
      ],
    }),
  );
  // Seed a completed moderator thread on mockHost containing the clean planned JSON with colliding IDs.
  const planTid = "thr-completed-plan";
  host.threads.set(planTid, {
    threadId: planTid,
    parentThreadId: null,
    title: "Stuck Council",
    turnId: "turn-1",
    status: "completed",
    output: JSON.stringify({
      agendas: [
        {
          id: "agenda-1",
          title: "Recovered Agenda",
          objective: "Clean plan without retry pollution",
          sub_agendas: [
            { id: "sub-1-1", title: "Recovered Root", depends_on: [] },
            { id: "sub-1-2", title: "Recovered Next", depends_on: ["sub-1-1"] },
          ],
        },
      ],
    }),
    final: "",
    progress: "",
  });
  await store.transaction(null, (c) =>
    c.create("topic", {
      ...fixture,
      id: "stuck-council",
      status: "in_progress",
      agendas: [],
      metadata: {
        codexhost: {
          project_cwd: "/projects/study",
          project_label: "Study",
          auto_dispatch: true,
          auto_mode: "full_council",
          council_thread_id: planTid,
          moderator_config: {
            harnessId: "codex",
            model: { id: "model" },
            thinking: "",
            threadId: planTid,
          },
          runs: [
            {
              id: "plan-run-1",
              kind: "plan",
              topicId: "stuck-council",
              harnessId: "codex",
              model: { id: "model" },
              thinking: "",
              threadId: planTid,
              turnId: "turn-1",
              status: "failed",
              error: "Resource ID already exists",
              startedAt: "2026-12-02T12:44:32.000Z",
              updatedAt: "2026-12-02T12:46:35.000Z",
              finishedAt: "2026-12-02T12:46:35.000Z",
            },
            {
              id: "plan-run-2",
              kind: "plan",
              topicId: "stuck-council",
              harnessId: "codex",
              model: { id: "model" },
              thinking: "",
              threadId: "thr-missing",
              retryOf: "plan-run-1",
              status: "failed",
              error: "Resource ID already exists",
              startedAt: "2026-12-02T13:54:48.000Z",
              updatedAt: "2026-12-02T13:57:46.000Z",
              finishedAt: "2026-12-02T13:57:46.000Z",
            },
          ],
        },
      },
    }),
  );

  const o = new Orchestrator(store, new CodexHostBridge(host), 30);
  try {
    await o.resume();

    // Recovery runs automatically on resume: agendas are created with unique remapped IDs,
    // plan-run-1 becomes completed, plan-run-2 is waived, and Round 1 dispatches on Recovered Root!
    const recovered = await until(
      () => store.serial(() => store.load("stuck-council")),
      (topic) =>
        topic.agendas.length === 1 &&
        topic.agendas[0].sub_agendas[0].dispatches.length === 1,
      5000,
    );
    const [rootSub, nextSub] = recovered.agendas[0].sub_agendas;
    assert.notEqual(recovered.agendas[0].id, "agenda-1");
    assert.notEqual(rootSub.id, "sub-1-1");
    assert.deepEqual(nextSub.depends_on, [rootSub.id]);
    const runs = await o.runs("stuck-council");
    assert.equal(runs.find((r) => r.id === "plan-run-1")?.status, "completed");
    assert.equal(runs.find((r) => r.id === "plan-run-1")?.error, undefined);
    assert.equal(runs.find((r) => r.id === "plan-run-2")?.waived, true);
    assert.equal(runs.filter((r) => r.kind === "panelist").length, 2);
  } finally {
    await o.dispose();
  }
});

test("P1-4: transient empty cold-start (totalTurns=0) auto-retries transparently and stagger spaces same-harness starts", async (t) => {
  const host = await mockHost(t);
  const store = await Store.open(host.dataDir);
  await store.transaction(null, (c) =>
    c.create("topic", {
      ...fixture,
      metadata: {
        codexhost: {
          project_cwd: "/projects/study",
          panelist_threads: {
            p1: { harnessId: "codex", model: { id: "model" }, thinking: "" },
            p2: { harnessId: "codex", model: { id: "model" }, thinking: "" },
          },
        },
      },
    }),
  );
  const o = new Orchestrator(store, new CodexHostBridge(host), 30, {
    emptyRetryDelayMs: 60,
    harnessStaggerMs: 90,
  });
  t.after(() => o.dispose());
  await o.resume();

  const startTimes: number[] = [];
  let p1Attempts = 0;
  host.options.onDelegateStart = (body) => {
    if (body.harness === "codex") startTimes.push(Date.now());
  };

  const { runs } = await o.dispatchRound("study", "s", {});
  // Wait for first thread (p1), simulate Antigravity 3s empty completion (totalTurns: 0, turn: null)
  const firstSeen = await until(
    () => o.runs("study"),
    (rs) => Boolean(rs.find((x) => x.id === runs[0].id)?.threadId),
  );
  const firstThreadId = firstSeen.find((x) => x.id === runs[0].id)!.threadId!;
  p1Attempts++;
  Object.assign(host.threads.get(firstThreadId)!, {
    status: "completed",
    output: "",
    final: "",
    totalTurns: 0,
    noTurn: true,
  });

  // Wait for transparent retry on a NEW threadId without failing the run!
  const retriedSeen = await until(
    () => o.runs("study"),
    (rs) => {
      const r = rs.find((x) => x.id === runs[0].id);
      return Boolean(r && r.threadId && r.threadId !== firstThreadId && r.emptyRetries === 1);
    },
    5000,
  );
  const r0 = retriedSeen.find((x) => x.id === runs[0].id)!;
  const r1All = await until(
    () => o.runs("study"),
    (rs) => Boolean(rs.find((x) => x.id === runs[1].id)?.threadId),
  );
  const r1 = r1All.find((x) => x.id === runs[1].id)!;
  assert.equal(p1Attempts, 1);
  assert.notEqual(r0.status, "failed");

  host.finish(r0.threadId!, answer);
  host.finish(r1.threadId!, answer);
  await until(
    () => o.runs("study"),
    (rs) => rs.every((x) => x.status === "completed"),
  );
  assert.equal((await store.load("study")).agendas[0].sub_agendas[0].contributions.length, 2);
  // Both p1 and p2 share harness "codex", so stagger should space their starts.
  assert.ok(startTimes.length >= 3);
  assert.ok(startTimes[1] - startTimes[0] >= 65, `expected stagger >= 65ms, got ${startTimes[1] - startTimes[0]}ms`);
});

test("P1-5: HarnessHealthTracker persists cooldown on nativeFailure and smart-panel demotes/excludes failing harnesses", async (t) => {
  const host = await mockHost(t);
  const tracker = await HarnessHealthTracker.open(host.dataDir);
  await tracker.recordFailure(
    "codebuddy",
    "External Turn failed (phase=execute, code=nativeFailure)",
  );

  // Reopen from disk to confirm persistence.
  const reopened = await HarnessHealthTracker.open(host.dataDir);
  const mk = (id: string): Agent => ({
    id,
    label: id,
    section: "delegation",
    configuredForDelegation: true,
    status: "ready",
    statusMessage: "",
    defaultModel: { id: id + "-m" },
    defaultThinking: "",
    defaultThinkingLabel: "Auto",
    models: [],
    thinkingOptions: [],
  });
  const agents = reopened.annotate([
    mk("codebuddy"),
    mk("codex"),
    mk("claude-code"),
    mk("antigravity"),
  ]);
  assert.equal(agents[0].unhealthy, true);
  assert.match(agents[0].healthWarning!, /nativeFailure/);

  const rec = recommendPanel({
    prompt: "Evaluate distributed sync engine across iOS, security, offline latency, and storage",
    agents,
    excludedHarnesses: ["antigravity"],
    locale: "en",
  });
  assert.ok(
    rec.panelists.every((p) => p.provider !== "codebuddy" && p.provider !== "antigravity"),
    `expected unhealthy codebuddy and excluded antigravity to be skipped, got ${rec.panelists.map((p) => p.provider).join(",")}`,
  );

  // A successful run clears cooldown.
  await reopened.recordSuccess("codebuddy");
  assert.equal(reopened.unhealthyMap().size, 0);
});

test("v1.8.0: Brainstorming full_council runs all 4 facilitator-led stages + branches, publishes 4 stage reports + final blueprint, and reuses 1+N threads", async (t) => {
  const host = await mockHost(t);
  const store = await Store.open(host.dataDir);
  await store.transaction(null, (c) =>
    c.create("topic", {
      ...fixture,
      id: "storm-study",
      title: "AI-Native Code Review Experience",
      protocol_id: "brainstorming",
      status: "in_progress",
      agendas: [],
      metadata: {
        codexhost: {
          project_cwd: "/projects/study",
          project_label: "Study",
          auto_dispatch: true,
          auto_mode: "full_council",
          brainstorm: {
            branch_mode: "auto",
            branches: [],
          },
          moderator_config: {
            harnessId: "codex",
            model: { id: "model" },
            thinking: "",
          },
          panelist_configs: {
            p1: { harnessId: "codex", model: { id: "model" }, thinking: "" },
            p2: { harnessId: "other", model: { id: "model" }, thinking: "" },
          },
        },
      },
    }),
  );

  const o = new Orchestrator(store, new CodexHostBridge(host), 25);
  try {
    await o.resume();
    await o.moderate("plan", "storm-study", { locale: "en" });

    // Auto-responder that watches active runs and feeds structured brainstorming outputs.
    const answered = new Set<string>();

    const done = await until(
      async () => {
        const runs = await o.runs("storm-study");
        for (const r of runs) {
          if (r.status !== "running" || !r.threadId || !r.turnId) continue;
          const key = `${r.id}:${r.turnId}`;
          if (answered.has(key)) continue;
          answered.add(key);

          if (r.kind === "plan") {
            host.finish(
              r.threadId,
              JSON.stringify({
                subtitle: "Diverge-to-blueprint workshop",
                domain_tags: ["Brainstorming", "DevTools"],
                selected_branches: ["scamper", "reverse-premortem"],
                agendas: [
                  {
                    id: "st1-framing",
                    title: "Stage 1 · Problem Framing & HMW Discovery",
                    objective: "Reframe brief into sharp HMW questions",
                    sub_agendas: [
                      {
                        id: "sa1-hmw",
                        title: "HMW Trigger Questions & Constraints",
                        prompt_framing: "Produce 5 concrete HMW prompts.",
                        depends_on: [],
                      },
                    ],
                  },
                  {
                    id: "st2-ideation",
                    title: "Stage 2 · Divergent Ideation & Mashup",
                    objective: "High-volume divergent concepts + SCAMPER",
                    sub_agendas: [
                      {
                        id: "sa2-core",
                        title: "Core Divergent Idea Pool",
                        prompt_framing: "Generate bold concepts.",
                        depends_on: ["sa1-hmw"],
                      },
                      {
                        id: "sa2-scamper",
                        title: "Branch · SCAMPER Transformation",
                        prompt_framing: "Apply all 7 SCAMPER lenses.",
                        depends_on: ["sa1-hmw"],
                      },
                    ],
                  },
                  {
                    id: "st3-convergence",
                    title: "Stage 3 · Clustering & Priority Matrix",
                    objective: "Affinity clusters + Impact x Effort matrix",
                    sub_agendas: [
                      {
                        id: "sa3-matrix",
                        title: "Impact x Effort & 2-3 Candidate Directions",
                        prompt_framing: "Rank clusters and propose 3 directions.",
                        depends_on: ["sa2-core", "sa2-scamper"],
                      },
                    ],
                  },
                  {
                    id: "st4-blueprint",
                    title: "Stage 4 · Stress-Testing & Action Blueprint",
                    objective: "Pre-Mortem & MVP validation roadmap",
                    sub_agendas: [
                      {
                        id: "sa4-premortem",
                        title: "Branch · Pre-Mortem & 48h Action Plan",
                        prompt_framing: "Stress-test top direction and design MVP.",
                        depends_on: ["sa3-matrix"],
                      },
                    ],
                  },
                ],
              }),
            );
          } else if (r.kind === "panelist") {
            host.finish(
              r.threadId,
              `Summary for ${r.subAgendaId} (${r.roundType}).\n\n- Idea Alpha: instant diff narrative\n- Idea Beta: interactive pre-merge sandbox\n\nStance tags: divergent, high-impact`,
            );
          } else if (r.kind === "synthesis") {
            host.finish(
              r.threadId,
              `Clustered synthesis for ${r.subAgendaId}: preserved wild sparks and mashups.`,
            );
          } else if (r.kind === "agenda_conclusion") {
            host.finish(
              r.threadId,
              JSON.stringify({
                conclusion_summary: `Stage conclusion summary for ${r.agendaId}`,
                conclusion_key_points: [
                  `Key finding from ${r.agendaId}`,
                  `Handoff input from ${r.agendaId}`,
                ],
                open_disagreements: [`Parking lot moonshot from ${r.agendaId}`],
                report_title: `Stage Report · ${r.agendaId}`,
                report_markdown: `# Stage Report (${r.agendaId})\n\nDetailed stage output.`,
              }),
            );
          } else if (r.kind === "report") {
            host.finish(
              r.threadId,
              "# Master Brainstorming Report\n\n## Executive Summary\nRecommended direction validated.\n\n## Impact x Effort Matrix\n| Concept | Impact | Effort |\n| --- | --- | --- |\n| Diff Narrative | High | Low |",
            );
          }
        }
        const topic = await store.serial(() => store.load("storm-study"));
        return topic.status === "completed" ? topic : null;
      },
      Boolean,
      20000,
    );

    assert.ok(done);
    const allPrompts = [
      ...host.routes("delegate/start").map((x) => String(x.body.task ?? "")),
      ...host.routes("thread/send").map((x) => String(x.body.message ?? "")),
    ];
    assert.ok(
      allPrompts.some((txt) => txt.includes("brainstorm_branch_catalog")),
      "expected plan prompt to include brainstorm_branch_catalog",
    );
    assert.equal(done.status, "completed");
    assert.equal(done.agendas.length, 4);
    assert.ok(done.agendas.every((a) => a.status === "completed"));
    assert.ok(done.agendas.every((a) => Boolean(a.report_id)));
    assert.ok(done.final_report_id);
    // 4 per-stage reports + 1 master final report = 5 reports!
    assert.equal(done.reports.length, 5);

    const brainstormMeta = (
      done.metadata.codexhost as {
        brainstorm?: { selected_branches?: string[] };
      }
    ).brainstorm;
    assert.deepEqual(brainstormMeta?.selected_branches, [
      "scamper",
      "reverse-premortem",
    ]);

    // Cross-pollination critique prompts used Yes-and brainstorming framing.
    assert.ok(
      allPrompts.some((txt) => /Yes, and/i.test(txt)),
      "expected brainstorming Yes-and cross-pollination prompt",
    );
    // Later stage panelist prompts received prior stage conclusion summaries!
    assert.ok(
      allPrompts.some((txt) =>
        txt.includes("Stage conclusion summary for st1-framing"),
      ),
      "expected Stage 2+ prompts to inherit Stage 1 conclusion summary",
    );

    // Persistent 1 facilitator thread + 2 seat threads = 3 threads across all 4 stages!
    assert.equal(host.threads.size, 3);
  } finally {
    await o.dispose();
  }
});
