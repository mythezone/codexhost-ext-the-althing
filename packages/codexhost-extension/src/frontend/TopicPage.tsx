import {
  startTransition,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { Topic, SubAgenda, Report } from "./types";
import { useL, useWorkspace, type Run } from "./context";
import TopicNavigation from "./TopicNavigation";
import { Discussion, type Target } from "./Discussion";
import { DispatchDialog, QuickEdit, Runs } from "./Controls";
import { RosterEditor } from "./RosterEditor";
import { ReportReader } from "./ReportReader";
import { Markdown, Points, Meter, Status, expertColor } from "./ui";
import "./plugins/builtins";
import { plugins } from "./plugins/registry";
import { Overview } from "./Overview";
import type { Destination } from "./host";

function isRunResolvedOrContinued(r: Run, t: Topic, runs: Run[]): boolean {
  if (r.waived) return true;
  if (runs.some((other) => other.retryOf === r.id)) return true;
  if (t.status === "completed" || t.status === "archived") return true;
  if (r.kind === "plan") return t.agendas.length > 0;
  if (r.kind === "report") return Boolean(t.final_report_id);
  if (r.kind === "agenda_conclusion" && r.agendaId) {
    const ag = t.agendas.find((item) => item.id === r.agendaId);
    if (ag && (ag.conclusion_summary.trim() || ag.report_id)) return true;
  }
  if (r.subAgendaId) {
    const sub = t.agendas
      .flatMap((ag) => ag.sub_agendas)
      .find((item) => item.id === r.subAgendaId);
    if (r.kind === "synthesis") {
      if (sub && (sub.status === "completed" || sub.synthesis_summary.trim()))
        return true;
    }
    if (r.kind === "panelist") {
      if (
        runs.some(
          (other) =>
            other.dispatchId === r.dispatchId &&
            other.panelistId === r.panelistId &&
            other.status === "completed",
        )
      )
        return true;
      if (sub) {
        if (sub.status === "completed" || sub.synthesis_summary.trim())
          return true;
        if (
          r.dispatchId &&
          r.panelistId &&
          sub.contributions.some(
            (c) =>
              c.dispatch_id === r.dispatchId && c.panelist_id === r.panelistId,
          )
        )
          return true;
        if (
          r.roundNumber &&
          sub.dispatches.some((d) => d.round_number > r.roundNumber!)
        )
          return true;
      }
      if (
        runs.some(
          (other) =>
            other.kind === "synthesis" &&
            other.subAgendaId === r.subAgendaId &&
            ["queued", "running", "completed"].includes(other.status),
        )
      )
        return true;
    }
  }
  return false;
}

function FinalReportInline({
  topic,
  reportId,
  openFull,
}: {
  topic: Topic;
  reportId: string;
  openFull: () => void;
}) {
  const l = useL(),
    { rpc, locale } = useWorkspace();
  const [loaded, setLoaded] = useState<Report | null>(null);
  useEffect(() => {
    let live = true;
    setLoaded(null);
    rpc
      .call<Report>("reports/get", {
        topicId: topic.id,
        reportId,
        ...(locale && { locale }),
      })
      .then((r) => {
        if (live) setLoaded(r);
      })
      .catch(() => {
        // Leave button-based ReportReader available even if inline fetch fails.
      });
    return () => {
      live = false;
    };
  }, [rpc, topic.id, reportId, locale]);

  if (loaded?.markdown_content?.trim()) {
    return (
      <article className="panel final-report-article">
        <div className="card-heading">
          <h2>{loaded.title}</h2>
          <div className="tools">
            <span className="tag">v{loaded.version}</span>
            <button onClick={openFull}>
              {l("Open full reader / Print", "全屏阅读 / 打印")}
            </button>
          </div>
        </div>
        <Markdown text={loaded.markdown_content} />
      </article>
    );
  }
  if (loaded && !loaded.markdown_content?.trim()) {
    return (
      <section className="panel final-report-article">
        <div className="card-heading">
          <h2>{loaded.title}</h2>
          <button className="primary" onClick={openFull}>
            {l("Open full reader / Print", "全屏阅读 / 打印")}
          </button>
        </div>
        {topic.executive_summary && <Markdown text={topic.executive_summary} />}
        {topic.key_takeaways.length > 0 && (
          <Points items={topic.key_takeaways} />
        )}
      </section>
    );
  }
  return null;
}
export function TopicPage({
  topic: t,
  initial,
}: {
  topic: Topic;
  initial: Destination;
}) {
  const l = useL(),
    { rpc, runs, surface, busy, perform } = useWorkspace(),
    root = useRef<HTMLElement>(null),
    actionMenu = useRef<HTMLDetailsElement>(null),
    [tab, setTab] = useState(initial.tab || "overview"),
    [subId, setSub] = useState(initial.sub || ""),
    [dialog, show] = useState(""),
    [report, setReport] = useState(initial.reportId || "");
  const closeActionMenu = () => {
    if (actionMenu.current?.open) actionMenu.current.open = false;
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (
        actionMenu.current?.open &&
        event.target instanceof Node &&
        !event.composedPath().includes(actionMenu.current)
      )
        actionMenu.current.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && actionMenu.current?.open) {
        actionMenu.current.open = false;
        actionMenu.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const a = t.agendas.find((a) => a.id === tab),
    s = a?.sub_agendas.find((s) => s.id === subId) || a?.sub_agendas[0];
  const extra = plugins.tabs.find((p) => "plugin:" + p.id === tab),
    Extra = extra?.component;
  const [printSub, setPrintSub] = useState<SubAgenda>();
  const previousDestination = useRef(initial);
  useLayoutEffect(() => {
    if (previousDestination.current === initial) return;
    previousDestination.current = initial;
    setPrintSub(undefined);
    setTab(initial.tab || "overview");
    setSub(initial.sub || "");
    setReport(initial.reportId || "");
    show("");
  }, [initial]);
  useEffect(() => {
    const clear = () => setPrintSub(undefined);
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);
  async function printAgenda() {
    if (!s) {
      window.print();
      return;
    }
    const section = root.current?.querySelector(".discussion");
    let printable = s;
    if (
      s.contributions.some((c) => c.full_content_length) ||
      s.dispatches.some((d) => d.prompt_full_length)
    ) {
      const full = await rpc.call<Topic>("topics/get", {
        topicId: t.id,
        includeDispatchContributions: false,
      });
      printable = full.agendas
        .flatMap((a) => a.sub_agendas)
        .find((sub) => sub.id === s.id)!;
    }
    if (!printable || !section?.isConnected) return;
    flushSync(() => setPrintSub(printable));
    window.print();
  }
  const [response, focus] = useState("");
  useLayoutEffect(() => {
    if (response) {
      const shadow = root.current?.getRootNode() as ShadowRoot;
      shadow
        ?.getElementById("response-" + response)
        ?.scrollIntoView?.({ block: "center" });
      focus("");
    }
  }, [response]);
  function pick(id: string, sub = "") {
    startTransition(() => {
      setTab(id);
      setSub(sub);
      setPrintSub(undefined);
    });
  }
  const call = (method: string, params = {}) =>
    void perform(() => rpc.call(method, { topicId: t.id, ...params }));
  const targets = useMemo(() => {
    const targets = new Map<string, Target>();
    for (const a of t.agendas)
      for (const s of a.sub_agendas)
        for (const c of s.contributions)
          targets.set(c.id, {
            c,
            agenda: a.id,
            sub: s.id,
            color: expertColor(c.panelist_id),
          });
    return targets;
  }, [t.agendas]);
  const reports =
    tab === "final"
      ? t.reports.filter((r) => !r.agenda_id)
      : a
        ? t.reports.filter((r) => r.agenda_id === a.id)
        : tab === "overview"
          ? t.reports
          : [];
  const primaryFinalReport =
    tab === "final"
      ? (reports.find((r) => r.id === t.final_report_id) ?? reports[0])
      : undefined;
  const planRun = [...runs].reverse().find((r) => r.kind === "plan");
  const planning =
    !!planRun && ["queued", "running"].includes(planRun.status);
  const liveRuns = runs.filter((r) => ["queued", "running"].includes(r.status));
  const openingRuns = runs.filter(
    (r) => r.kind === "panelist" && r.roundNumber === 1,
  );
  const openingLive = openingRuns.some((r) =>
    ["queued", "running"].includes(r.status),
  );
  const openingDone = openingRuns.filter(
    (r) => r.status === "completed",
  ).length;
  const hostMeta = (t.metadata.codexhost || {}) as {
    auto_dispatch?: boolean;
    auto_mode?: "off" | "opening_only" | "full_council";
  };
  const autoMode =
    hostMeta.auto_mode ?? (hostMeta.auto_dispatch ? "full_council" : "off");
  const autoDispatchOn = autoMode !== "off";
  const failedRuns = runs.filter((r) => r.status === "failed");
  const blockingFailed = failedRuns.filter(
    (r) => !isRunResolvedOrContinued(r, t, runs),
  );
  const historicalFailed = failedRuns.filter((r) =>
    isRunResolvedOrContinued(r, t, runs),
  );
  const activeRun = liveRuns.find((r) => r.subAgendaId) ?? openingRuns[0];
  const activeOpeningSubId = activeRun?.subAgendaId;
  const activeOpeningAgenda = activeOpeningSubId
    ? t.agendas.find((ag) =>
        ag.sub_agendas.some((sub) => sub.id === activeOpeningSubId),
      )
    : undefined;
  const subLivePanelist = s
    ? runs.some(
        (r) =>
          r.kind === "panelist" &&
          r.subAgendaId === s.id &&
          ["queued", "running"].includes(r.status),
      )
    : false;
  const subHasFailedSlots = s
    ? s.status !== "completed" &&
      blockingFailed.some(
        (r) => r.kind === "panelist" && r.subAgendaId === s.id,
      )
    : false;
  const subTitleMap = useMemo(() => {
    const map = new Map<string, { agendaId: string; title: string }>();
    for (const ag of t.agendas)
      for (const sub of ag.sub_agendas)
        map.set(sub.id, { agendaId: ag.id, title: sub.title });
    return map;
  }, [t.agendas]);
  return (
    <main
      className="topic-body"
      ref={root}
      onKeyDown={(e) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "p" &&
          !report
        ) {
          e.preventDefault();
          void perform(printAgenda);
        }
      }}
    >
      <TopicNavigation
        topic={t}
        tab={tab}
        onSelect={(id) => pick(id)}
        actions={
          <>
            <details className="action-menu" ref={actionMenu}>
              <summary>{l("Council actions", "议题操作")}</summary>
              <div className="panel tools" onClick={closeActionMenu}>
                {t.status !== "archived" && (
                  <button onClick={() => show("roles")}>
                    {l("Configure roles & agents", "配置专家与角色")}
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => call("council/plan-topic")}
                >
                  {l("AI agenda planning", "AI 规划议程")}
                </button>
                <button onClick={() => show("agenda")}>
                  {l("Add agenda", "添加议程")}
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    call("council/generate-report", { completeTopic: true })
                  }
                >
                  {l("Generate final report", "生成总报告")}
                </button>
                <button disabled={busy} onClick={() => call("archives/create")}>
                  {l("Create archive", "创建归档")}
                </button>
                {["archive-zip", "standalone-html", "markdown-bundle"].map(
                  (format) => (
                    <button
                      disabled={busy}
                      key={format}
                      onClick={() =>
                        void perform(() =>
                          rpc.download({ topicId: t.id, format }),
                        )
                      }
                    >
                      {l("Export", "导出")} {format}
                    </button>
                  ),
                )}
                <button onClick={() => show("delete")}>
                  {l("Delete council", "删除议题")}
                </button>
              </div>
            </details>
            {plugins.actions.map(({ id, component: Action }) => (
              <Action
                topic={t}
                key={id}
                onPrint={() => void perform(printAgenda)}
              />
            ))}
          </>
        }
      />
      {tab === "overview" && (
        <>
          {blockingFailed.length > 0 &&
            liveRuns.length === 0 &&
            t.status !== "archived" && (
              <section className="panel failure-alert-card" role="alert">
                <div className="card-heading">
                  <h2>
                    {l(
                      "Council run failed — action needed",
                      "议会执行失败 — 需要处理",
                    )}
                  </h2>
                  <span className="status failed">
                    {blockingFailed.length} {l("failed", "项失败")}
                  </span>
                </div>
                <p className="small">
                  {l(
                    "No active runs remain. Swap the failing expert or retry, or skip a failed panelist seat to continue synthesis.",
                    "当前已无活跃子会话。可在「配置专家与角色」更换执行器后重试，或跳过失败专家席位继续推进综述。",
                  )}
                </p>
                <ul className="failure-alert-list">
                  {blockingFailed.map((r) => {
                    const seatName =
                      r.attribution?.panelist_name ||
                      t.panelists.find((p) => p.id === r.panelistId)?.name ||
                      t.moderator.name ||
                      l("Moderator", "主持人");
                    const subInfo = r.subAgendaId
                      ? subTitleMap.get(r.subAgendaId)
                      : undefined;
                    return (
                      <li className="failure-alert-item" key={r.id}>
                        <div>
                          <strong>{seatName}</strong>{" "}
                          <small>
                            {[r.harnessId, subInfo?.title]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                          {r.error && <p className="small">{r.error}</p>}
                        </div>
                        <div className="tools">
                          <button
                            disabled={busy}
                            onClick={() =>
                              call("council/retry-run", { runId: r.id })
                            }
                          >
                            {l("Retry", "重试")}
                          </button>
                          {r.kind === "panelist" && (
                            <button
                              disabled={busy}
                              onClick={() =>
                                call("council/waive-run", { runId: r.id })
                              }
                            >
                              {l("Skip seat & continue", "跳过该席并继续")}
                            </button>
                          )}
                          {subInfo && (
                            <button
                              onClick={() =>
                                pick(subInfo.agendaId, r.subAgendaId!)
                              }
                            >
                              {l("Inspect", "查看")}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="tools">
                  <button className="primary" onClick={() => show("roles")}>
                    {l("Swap / configure experts", "更换或配置专家")}
                  </button>
                  {!autoDispatchOn && t.status !== "completed" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        call("council/set-auto-dispatch", {
                          enabled: true,
                          mode: "full_council",
                        })
                      }
                    >
                      {l("Resume auto-dispatch", "恢复自动推进")}
                    </button>
                  )}
                </div>
              </section>
            )}
          {(planning || openingLive || (autoDispatchOn && liveRuns.length > 0)) && (
            <section className="panel kickoff-card" aria-live="polite">
              <div className="card-heading">
                <h2>
                  {planning
                    ? t.protocol_id === "brainstorming"
                      ? l(
                          "Facilitator launching brainstorming…",
                          "主持人正在启动头脑风暴…",
                        )
                      : l("Convening council…", "正在召开议会…")
                    : openingLive
                      ? t.protocol_id === "brainstorming"
                        ? l("Stage ideation in progress", "头脑风暴首轮发散中")
                        : l("Opening round in progress", "首轮讨论进行中")
                      : t.protocol_id === "brainstorming"
                        ? l(
                            "Brainstorming workshop in progress",
                            "头脑风暴推进中",
                          )
                        : l("Council in progress", "议会推进中")}
                </h2>
                <Status value={planning ? "in_progress" : "dispatching"} />
              </div>
              <ol className="kickoff-steps">
                <li data-state="done">
                  {t.panelists.length}{" "}
                  {l("seats assigned", "位专家已分配")}
                </li>
                <li data-state={planning ? "active" : "done"}>
                  {planning
                    ? t.protocol_id === "brainstorming"
                      ? l(
                          "Facilitator designing 4 stages & selecting creative branches…",
                          "主持人正在规划四阶段流程与创意分支…",
                        )
                      : l(
                          "Planning agendas & tailoring roles…",
                          "主持人正在规划议程与细化角色…",
                        )
                    : t.protocol_id === "brainstorming"
                      ? l("4-stage blueprint ready", "四阶段流程已就绪")
                      : l("Agendas ready", "议程已就绪")}
                </li>
                <li
                  data-state={
                    openingLive || liveRuns.length > 0
                      ? "active"
                      : autoDispatchOn
                        ? "pending"
                        : "paused"
                  }
                >
                  {openingLive
                    ? `${openingDone}/${openingRuns.length} ${l(
                        "experts responding",
                        "位专家已回应",
                      )}`
                    : liveRuns.length > 0 && !planning
                      ? `${liveRuns.length} ${l(
                          "active runs",
                          "个子会话进行中",
                        )}`
                      : autoMode === "full_council"
                        ? t.protocol_id === "brainstorming"
                          ? l(
                              "Facilitator will auto-run all 4 stages, stage reports & final output",
                              "主持人将全自动推进四阶段、各阶段报告与最终总输出",
                            )
                          : l(
                              "Full council will auto-advance through final report",
                              "规划完成后将全自动推进至终稿报告",
                            )
                        : autoDispatchOn
                          ? l(
                              "Opening round will start automatically",
                              "规划完成后将自动派发首轮讨论",
                            )
                          : l(
                              "Auto-dispatch paused",
                              "已暂停自动推进",
                            )}
                </li>
              </ol>
              {t.panelists.length > 0 && (
                <div className="seat-chips">
                  {t.panelists.map((p) => (
                    <span className="seat-chip" key={p.id}>
                      <b>{p.name}</b>
                      {p.role && <small>{p.role}</small>}
                    </span>
                  ))}
                </div>
              )}
              {planning && planRun?.progressText && (
                <p className="small">{planRun.progressText}</p>
              )}
              <div className="tools">
                {!planning && activeOpeningAgenda && activeOpeningSubId && (
                  <button
                    className="primary"
                    onClick={() =>
                      pick(activeOpeningAgenda.id, activeOpeningSubId)
                    }
                  >
                    {l("Follow live discussion", "前往实时讨论")}
                  </button>
                )}
                {(planning || liveRuns.length > 0) && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      call("council/set-auto-dispatch", {
                        enabled: !autoDispatchOn,
                        ...(autoDispatchOn ? {} : { mode: "full_council" }),
                      })
                    }
                  >
                    {autoDispatchOn
                      ? l("Pause auto-dispatch", "暂停自动推进")
                      : l("Resume auto-dispatch", "恢复自动推进")}
                  </button>
                )}
                {planning && planRun?.threadId && surface.openThread && (
                  <button
                    onClick={() =>
                      void perform(() => surface.openThread!(planRun.threadId!))
                    }
                  >
                    {l("Open Thread", "打开子会话")}
                  </button>
                )}
                {t.status !== "archived" && (
                  <button onClick={() => show("roles")}>
                    {l("Configure roles & agents", "配置专家与角色")}
                  </button>
                )}
              </div>
            </section>
          )}
          {(t.subtitle ||
            t.description ||
            t.domain_tags.length > 0 ||
            (!t.agendas.length && !planning)) && (
            <section className="panel">
              <h2>{l("Council brief", "议题概览")}</h2>
              <Markdown text={t.subtitle} />
              <Markdown text={t.description} />
              {t.domain_tags.length > 0 && (
                <div className="tools">
                  {t.domain_tags.map((tag) => (
                    <span className="tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {!t.agendas.length && !planning && (
                <div className="tools">
                  <button onClick={() => show("agenda")}>
                    {l("Add first agenda", "添加首个议程")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => call("council/plan-topic")}
                  >
                    {l("Plan with AI", "使用 AI 规划")}
                  </button>
                </div>
              )}
            </section>
          )}
          <Overview topic={t} select={pick} open={setReport} />
          {((blockingFailed.length > 0 && liveRuns.length > 0) ||
            historicalFailed.length > 0) && (
            <details className="panel failure-history-fold">
              <summary>
                {blockingFailed.length > 0 && liveRuns.length > 0
                  ? l(
                      `${blockingFailed.length} run error(s) while council continues — click to inspect`,
                      `推进过程中有 ${blockingFailed.length} 项执行异常（议会仍在继续，点击展开追溯）`,
                    )
                  : l(
                      `${historicalFailed.length} historical run error(s) (resolved / continued) — click to inspect`,
                      `${historicalFailed.length} 条历史执行异常（已解决或已继续，点击展开追溯）`,
                    )}
              </summary>
              <ul className="failure-alert-list">
                {(blockingFailed.length > 0 && liveRuns.length > 0
                  ? [...blockingFailed, ...historicalFailed]
                  : historicalFailed
                ).map((r) => {
                  const isBlocking = blockingFailed.includes(r);
                  const seatName =
                    r.attribution?.panelist_name ||
                    t.panelists.find((p) => p.id === r.panelistId)?.name ||
                    t.moderator.name ||
                    l("Moderator", "主持人");
                  const subInfo = r.subAgendaId
                    ? subTitleMap.get(r.subAgendaId)
                    : undefined;
                  return (
                    <li className="failure-alert-item" key={r.id}>
                      <div>
                        <strong>{seatName}</strong>{" "}
                        <small>
                          {[
                            r.harnessId,
                            subInfo?.title,
                            isBlocking
                              ? l("active issue", "待处理")
                              : l("resolved / continued", "已继续"),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                        {r.error && <p className="small">{r.error}</p>}
                      </div>
                      <div className="tools">
                        {isBlocking && t.status !== "archived" && (
                          <>
                            <button
                              disabled={busy}
                              onClick={() =>
                                call("council/retry-run", { runId: r.id })
                              }
                            >
                              {l("Retry", "重试")}
                            </button>
                            {r.kind === "panelist" && (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  call("council/waive-run", { runId: r.id })
                                }
                              >
                                {l("Skip seat & continue", "跳过该席并继续")}
                              </button>
                            )}
                          </>
                        )}
                        {subInfo && (
                          <button
                            onClick={() =>
                              pick(subInfo.agendaId, r.subAgendaId!)
                            }
                          >
                            {l("Inspect", "查看")}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      )}
      {a && (
        <section className="panel">
          <h2>{a.title}</h2>
          <Markdown text={a.objective} />
          <Meter value={a.progress_pct} />
          <div className="tools resource-actions">
            {a.sub_agendas.map((sub) => (
              <button
                aria-pressed={s?.id === sub.id}
                key={sub.id}
                onClick={() => pick(tab, sub.id)}
              >
                {sub.title} · {sub.progress_pct}%
              </button>
            ))}
            <button onClick={() => show("sub")}>
              + {l("Add sub-agenda", "添加子议题")}
            </button>
            <button
              disabled={busy}
              onClick={() =>
                call("council/conclude-agenda", {
                  agendaId: a.id,
                  publishReport: true,
                })
              }
            >
              {l("Conclude agenda and publish report", "生成议程结论与报告")}
            </button>
          </div>
          <Markdown text={a.conclusion_summary} />
          <Points items={a.conclusion_key_points} />
          {!!a.open_disagreements.length && (
            <>
              <h3>{l("Open disagreements", "未决分歧")}</h3>
              <Points items={a.open_disagreements} />
            </>
          )}
        </section>
      )}
      {s && (
        <>
          <section className="panel">
            <div className="card-heading">
              <h2>{s.title}</h2>
              <Status value={s.status} />
            </div>
            <div className="tools">
              <button
                className="primary"
                disabled={busy}
                onClick={() => show("dispatch")}
              >
                {l("Dispatch round", "派发讨论")}
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  call("council/synthesize-sub-agenda", { subAgendaId: s.id })
                }
              >
                {l("Synthesize", "主持人综述")}
              </button>
              {subHasFailedSlots && !subLivePanelist && (
                <button
                  disabled={busy}
                  onClick={() =>
                    call("council/synthesize-sub-agenda", {
                      subAgendaId: s.id,
                      allowFailedSlots: true,
                    })
                  }
                >
                  {l(
                    "Synthesize (skip failed seats)",
                    "忽略失败席位并综述",
                  )}
                </button>
              )}
              <button onClick={() => show("update")}>
                {l("Update sub-agenda", "更新子议题")}
              </button>
              <button onClick={() => show("contribution")}>
                {l("Record contribution", "记录发言")}
              </button>
            </div>
          </section>
          <Discussion
            key={s.id}
            print={printSub?.id === s.id}
            s={printSub?.id === s.id ? printSub : s}
            moderator={t.moderator}
            targets={targets}
            jump={(target) => {
              startTransition(() => {
                pick(target.agenda, target.sub);
                focus(target.c.id);
              });
            }}
          />
        </>
      )}
      {Extra && <Extra topic={t} configure={() => show("roles")} />}
      {s ? (
        <Runs topic={t} sub={s} />
      ) : (
        tab === "overview" && (
          <Runs topic={t} collapsible defaultOpen={liveRuns.length > 0} />
        )
      )}
      {((reports.length > 0 &&
        (tab === "final" ||
          Boolean(a) ||
          (tab === "overview" &&
            !["completed", "archived"].includes(t.status)))) ||
        tab === "final") && (
        <section className="panel">
          <h2>{l("Reports", "报告")}</h2>
          <div className="tools resource-actions">
            {reports.map((r) => (
              <button key={r.id} onClick={() => setReport(r.id)}>
                {r.title} · v{r.version}
              </button>
            ))}
          </div>
          {!reports.length && (
            <p>{l("No report published yet.", "尚无已发布的报告。")}</p>
          )}
        </section>
      )}
      {tab === "final" && primaryFinalReport && (
        <FinalReportInline
          topic={t}
          reportId={primaryFinalReport.id}
          openFull={() => setReport(primaryFinalReport.id)}
        />
      )}
      {tab === "overview" && t.archives.length > 0 && (
        <section className="panel">
          <h2>{l("Archives", "归档")}</h2>
          <div className="tools resource-actions">
            {t.archives.map((a) => (
              <button
                key={a.id}
                onClick={() =>
                  void perform(() =>
                    rpc.download({ topicId: t.id, archiveId: a.id }),
                  )
                }
              >
                {a.title} · {a.created_at.slice(0, 10)}
              </button>
            ))}
          </div>
        </section>
      )}
      {dialog === "roles" ? (
        <RosterEditor topic={t} close={() => show("")} />
      ) : dialog === "dispatch" && s ? (
        <DispatchDialog topic={t} sub={s} close={() => show("")} />
      ) : (
        dialog && (
          <QuickEdit
            kind={dialog}
            topic={t}
            agenda={a}
            sub={s}
            close={() => show("")}
          />
        )
      )}
      {report && (
        <ReportReader
          key={report}
          topicId={t.id}
          id={report}
          close={() => setReport("")}
        />
      )}
    </main>
  );
}
