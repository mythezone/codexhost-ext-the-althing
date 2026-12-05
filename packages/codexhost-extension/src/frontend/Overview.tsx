import { useSyncExternalStore } from "react";
import { ArrowRight, ChevronRight, Lightbulb, Users } from "lucide-react";
import {
  BRAINSTORM_BRANCHES,
  BRAINSTORM_STAGES,
  readBrainstormConfig,
} from "../shared/brainstorming";
import { CouncilIcon } from "./CouncilIcon";
import { Markdown, Meter, Points, Status } from "./ui";
import { useAssets, useL, useWorkspace } from "./context";
import { Roster } from "./plugins/builtins";
import type { Topic } from "./types";
const narrow = "(max-width: 760px)";
function watchWidth(change: () => void) {
  const media = window.matchMedia(narrow);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
type OpenReport = (id: string) => void;
const reportButton = (id: string | null, open: OpenReport, label: string) =>
  id && (
    <button className="link-button" onClick={() => open(id)}>
      <CouncilIcon name="report" size={17} />
      {label}
      <ArrowRight size={14} />
    </button>
  );
export function Overview({
  topic: t,
  select,
  open,
}: {
  topic: Topic;
  select: (id: string) => void;
  open: OpenReport;
}) {
  const l = useL(),
    assets = useAssets(),
    { rpc, perform } = useWorkspace();
  const compact = useSyncExternalStore(
    watchWidth,
    () => window.matchMedia(narrow).matches,
  );
  const finished = ["completed", "archived"].includes(t.status);
  const isBrainstorm = t.protocol_id === "brainstorming";
  const brainstorm = isBrainstorm ? readBrainstormConfig(t.metadata) : null;
  const activeBranchIds = brainstorm?.selected_branches?.length
    ? brainstorm.selected_branches
    : (brainstorm?.branches ?? []);
  const activeBranches = activeBranchIds
    .map((id) => BRAINSTORM_BRANCHES.find((b) => b.id === id))
    .filter((b): b is (typeof BRAINSTORM_BRANCHES)[number] => Boolean(b));
  return (
    <div className="overview">
      {isBrainstorm && (
        <section
          className="panel brainstorm-banner"
          aria-label={l("Brainstorming Workshop", "头脑风暴工作坊")}
        >
          <div className="brainstorm-banner-head">
            <h2>
              <Lightbulb size={20} />
              {l(
                "Brainstorming Workshop · Facilitator-led",
                "头脑风暴工作坊 · 主持人全权主持",
              )}
            </h2>
            <div className="chips">
              {activeBranches.length > 0 ? (
                activeBranches.map((branch) => (
                  <span
                    key={branch.id}
                    className="tag brainstorm-tag"
                    title={l(branch.summaryEn, branch.summaryZh)}
                  >
                    {l(branch.nameEn, branch.nameZh)}
                  </span>
                ))
              ) : (
                <span className="tag">
                  {finished
                    ? l("Standard 4-stage flow", "标准四阶段流程")
                    : l(
                        "Facilitator auto-selecting branches…",
                        "主持人智能选分支中…",
                      )}
                </span>
              )}
            </div>
          </div>
          <ol className="brainstorm-banner-stages">
            {t.agendas.length > 0
              ? t.agendas.map((a, index) => (
                  <li
                    key={a.id}
                    className="brainstorm-stage-item"
                    data-status={a.status}
                  >
                    <div className="brainstorm-stage-top">
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => select(a.id)}
                      >
                        <b>{index + 1}</b>
                        <span>
                          {a.code} · {a.title}
                        </span>
                      </button>
                      <Status value={a.status} />
                    </div>
                    {a.conclusion_summary && (
                      <p className="small">{a.conclusion_summary}</p>
                    )}
                    {a.report_id && (
                      <div className="brainstorm-stage-actions">
                        {reportButton(
                          a.report_id,
                          open,
                          l("Stage report", "阶段报告"),
                        )}
                      </div>
                    )}
                  </li>
                ))
              : BRAINSTORM_STAGES.map((stage) => (
                  <li
                    key={stage.id}
                    className="brainstorm-stage-item"
                    data-status="pending"
                  >
                    <div className="brainstorm-stage-top">
                      <span>
                        <b>{stage.order}</b>{" "}
                        {l(stage.titleEn, stage.titleZh)}
                      </span>
                      <Status value="pending" />
                    </div>
                    <p className="small">
                      {l(stage.deliverableEn, stage.deliverableZh)}
                    </p>
                  </li>
                ))}
          </ol>
        </section>
      )}
      {finished && (
        <section className="panel lead executive">
          <img className="executive-art" src={assets["report.webp"]} alt="" />
          <div className="summary-copy">
            <div className="row spread">
              <h2>{l("Executive summary", "执行摘要")}</h2>
              <Status value={t.status} />
            </div>
            <Markdown text={t.executive_summary} />
          </div>
          <div className="summary-points">
            <h3>{l("Key takeaways", "关键结论")}</h3>
            <Points
              items={
                t.key_takeaways.length
                  ? t.key_takeaways
                  : t.agendas.flatMap((a) => a.conclusion_key_points)
              }
            />
          </div>
          <div className="summary-actions">
            {reportButton(
              t.final_report_id,
              open,
              l("Open final report", "打开总报告"),
            )}
            {t.archives.at(-1) && (
              <button
                onClick={() =>
                  void perform(() =>
                    rpc.download({
                      topicId: t.id,
                      archiveId: t.archives.at(-1)!.id,
                    }),
                  )
                }
              >
                <CouncilIcon name="download" size={19} />
                {l("Download archive", "下载归档")}
              </button>
            )}
          </div>
        </section>
      )}
      <section className="panel agenda-index">
        <div className="section-title">
          <h2>
            <CouncilIcon
              name={finished ? "report" : "capabilities"}
              size={29}
            />
            {finished
              ? l("Agenda conclusions", "议程结论")
              : l("Agenda progress", "议程进展")}
          </h2>
          <span>
            {t.completed_agendas} / {t.agenda_count} {l("complete", "完成")}
          </span>
        </div>
        {!t.agendas.length && (
          <p className="panel muted">
            {l("Waiting for the first agenda.", "等待主持人发布议程。")}
          </p>
        )}
        {finished && compact ? (
          <ul className="conclusion-cards">
            {t.agendas.map((a) => (
              <li key={a.id}>
                <h3>
                  <button className="text-button" onClick={() => select(a.id)}>
                    {a.code} · {a.title}
                    <ChevronRight size={15} />
                  </button>
                </h3>
                <div>
                  <h4>{l("Conclusions and findings", "结论与要点")}</h4>
                  <Markdown text={a.conclusion_summary} />
                  <Points items={a.conclusion_key_points} />
                </div>
                {!!a.open_disagreements.length && (
                  <div>
                    <h4>{l("Open disagreements", "未决分歧")}</h4>
                    <Points items={a.open_disagreements} />
                  </div>
                )}
                {reportButton(a.report_id, open, l("Read report", "阅读报告"))}
              </li>
            ))}
          </ul>
        ) : finished ? (
          <div
            className="table-scroll"
            role="region"
            aria-label={l("Agenda conclusions", "议程结论")}
            tabIndex={0}
          >
            <table
              className="conclusion-matrix"
              aria-label={l("Agenda conclusions", "议程结论")}
            >
              <thead>
                <tr>
                  <th>{l("Agenda", "议程")}</th>
                  <th>{l("Conclusions and findings", "结论与要点")}</th>
                  <th>{l("Open disagreements", "未决分歧")}</th>
                  <th>{l("Report", "报告")}</th>
                </tr>
              </thead>
              <tbody>
                {t.agendas.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => select(a.id)}
                      >
                        {a.code} · {a.title}
                      </button>
                    </td>
                    <td>
                      <Markdown text={a.conclusion_summary} />
                      <Points items={a.conclusion_key_points} />
                    </td>
                    <td>
                      {a.open_disagreements.length ? (
                        <Points items={a.open_disagreements} />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {reportButton(a.report_id, open, l("Read", "阅读")) ||
                        "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="agenda-grid">
            {t.agendas.map((a) => {
              const active = a.sub_agendas.filter((s) =>
                ["in_progress", "critiquing", "dispatching"].includes(s.status),
              );
              const ids = new Set(
                active.flatMap((s) => [
                  ...s.dispatches.flatMap((d) => d.target_panelist_ids),
                  ...s.contributions.map((c) => c.panelist_id),
                ]),
              );
              return (
                <section key={a.id} className="agenda-line">
                  <button className="agenda-link" onClick={() => select(a.id)}>
                    {a.code}　{a.title}
                    <ChevronRight size={15} />
                  </button>
                  <Status value={a.status} />
                  <Markdown text={a.current_activity || a.objective} />
                  <span className="small">
                    {
                      a.sub_agendas.filter((s) => s.status === "completed")
                        .length
                    }{" "}
                    / {a.sub_agendas.length}{" "}
                    {l("sub-agendas complete", "子议题完成")}
                  </span>
                  <Meter value={a.progress_pct} />
                  {ids.size > 0 && (
                    <div className="chips">
                      {[...ids].map((id) => (
                        <span className="tag" key={id}>
                          {t.panelists.find((p) => p.id === id)?.name ?? id}
                        </span>
                      ))}
                    </div>
                  )}
                  {reportButton(
                    a.report_id,
                    open,
                    l("Agenda report", "议程报告"),
                  )}
                </section>
              );
            })}
          </div>
        )}
      </section>
      <section className="panel">
        <h2>
          <Users size={21} />
          {l("Expert roster", "专家名册")}
        </h2>
        <Roster people={t.panelists} />
      </section>
      {finished && t.reports.length > 0 && (
        <section className="panel report-index">
          <h2>
            <CouncilIcon name="report" size={26} />
            {l("Report index", "报告目录")}
          </h2>
          {t.reports.map((r) => (
            <div key={r.id}>{reportButton(r.id, open, r.title)}</div>
          ))}
        </section>
      )}
    </div>
  );
}
