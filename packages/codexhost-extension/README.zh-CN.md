<p align="center"><img src="assets/icon.png" alt="The Althing" width="84"></p>

<h1 align="center">The Althing</h1>

<p align="center"><strong>在 CodexHost 工作区，召集一场奥林匹斯诸神议会。</strong><br>让不同模型各据一席独立调查与相互质询，或一键开启<strong>主持人全权主导的头脑风暴工作坊</strong>——四阶段发散收敛、六大可选创意分支、每阶段独立报告，最终沉淀可执行总蓝图。</p>

<p align="center">⭐ 如果议事厅对你有帮助，欢迎为项目点一颗星！ ⭐</p>

<p align="center"><a href="https://github.com/mythezone/codexhost-ext-the-althing/releases/latest"><img src="https://img.shields.io/github/v/release/mythezone/codexhost-ext-the-althing?style=flat-square&amp;label=Release" alt="Latest Release"></a> <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-MIT-407249?style=flat-square" alt="License MIT"></a> <a href="https://github.com/BytePioneer-AI/codexhost-extensions-registry"><img src="https://img.shields.io/badge/CodexHost-Extension%20v2-5268a1?style=flat-square" alt="CodexHost Extension v2"></a> <img src="https://img.shields.io/badge/Platforms-Desktop%20%7C%20Web%20%7C%20Mobile-4b6277?style=flat-square" alt="Platforms Desktop | Web | Mobile"> <img src="https://img.shields.io/badge/Languages-EN%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87%20%7C%20%E6%97%A5%E6%9C%AC%E8%AA%9E%20%7C%20%ED%95%9C%EA%B5%AD%EC%96%B4-4b6277?style=flat-square" alt="Languages EN | 简体中文 | 繁體中文 | 日本語 | 한국어"></p>

<p align="center"><img src="https://img.shields.io/badge/Codex-183830?style=for-the-badge" alt="Codex"> <img src="https://img.shields.io/badge/Claude%20Code-a54c33?style=for-the-badge" alt="Claude Code"> <img src="https://img.shields.io/badge/Antigravity-4b548b?style=for-the-badge" alt="Antigravity"> <img src="https://img.shields.io/badge/Grok-20242c?style=for-the-badge" alt="Grok"> <img src="https://img.shields.io/badge/CodeBuddy-246066?style=for-the-badge" alt="CodeBuddy"> <img src="https://img.shields.io/badge/Cursor%20CLI-4e5267?style=for-the-badge" alt="Cursor CLI"> <img src="https://img.shields.io/badge/%2B%20More%20Host%20Agents-495768?style=for-the-badge" alt="+ More Host Agents"></p>

<p align="center"><a href="#install">安装</a> · <a href="#quick-start">快速开始</a> · <a href="#brainstorming">头脑风暴</a> · <a href="#features">功能</a> · <a href="#screenshots">截图</a> · <a href="#development">开发</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/releases">版本发布</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/issues">问题反馈</a> · <a href="README.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<p align="center"><img src="assets/art/council.webp" alt="The Althing" width="720"></p>

<a id="install"></a>

## 安装

Desktop 打开**设置 → 插件**，Web 打开**插件 → 插件中心**。在市场中找到**议事厅 / The Althing**（`the-althing`），安装并启用。

手动安装时，从最新稳定版本下载 **`the-althing.zip`**，在插件中心导入 ZIP 并启用。若选择从 GitHub 跟踪稳定更新，仓库填 `mythezone/codexhost-ext-the-althing`，附件选 `the-althing.zip`，标签留空。

[版本发布](https://github.com/mythezone/codexhost-ext-the-althing/releases/latest) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

<a id="quick-start"></a>

## 快速开始

```text
末班车之后，哪条公交线路值得延时试点？ /althing
```

1. 在 Desktop 或 Web 聊天框先输入完整议题（支持单行或多行背景说明），再在末尾输入 `/althing`（或开头输入 `/althing <议题>`，支持中文全角 `／althing`）；点击悬浮按钮 **/althing · 进入议事厅模式** 或按 **Enter** / **发送**，即可携带全文进入 **议事厅模式**。（开头或结尾输入 `/alt` 按 `Tab` 均可自动补全。）
2. 在 **议事厅模式** 中，自动识别当前项目工作区并展示智能分配的专家阵容（模型、推理强度与研究角色）：可直接点击 **一键开启会议**（`Cmd/Ctrl+Enter`），也可在同一界面点击 **独立配置成员** 自由调整每个专家席位、主持人、议事协议与议程。
3. 开启后由主持人自动规划议程、细化角色并全流程推进（默认 `full_council` 托管模式）。可在总览顶部启动卡片实时查看进度，随时暂停/恢复或微调席位。
4. 开头与末尾命令均支持快捷参数：`--brainstorm`（及分支参数 `--scamper`、`--six-hats`、`--premortem`、`--analogy`、`--moonshot`、`--validation`）、`--debate`、`--rapid`、`--experts 4`、`--custom` 与 `--now`。

<a id="brainstorming"></a>

## 头脑风暴会议进程（v1.8 全新功能）

```text
为下一代本地优先 AI 开发工具设计全新引导体验 /althing --brainstorm --scamper --premortem
```

需要高密度创意发散与方案共创，而非传统技术评审？点击议题广场上的 **头脑风暴** 按钮、附加 `--brainstorm`（或 `--storm` / `--ideate`），或在主题中直接提及相关词（如「头脑风暴」「六顶思考帽」「SCAMPER」「事前验尸」）即可自动进入头脑风暴工作坊。

设定主题后，将由 **头脑风暴主持人** 全面接管整个会议进展——自动组建创意分工阵容（*发散催化师*、*用户与场景洞察*、*机制与可行性设计*、*逆向破局与风控*、*商业与生态策略*、*跨界连接者*），坚持先发散后评判（`"Yes, and…"` 交叉激荡）与防思维定势多维视角切换；**每个阶段结束自动形成阶段总结与独立阶段报告**，最后汇总输出一份可直接落地的 **头脑风暴总蓝图**。

### 四阶段标准流程与阶段产物

| 阶段 | 核心目标与主持方法 | 阶段输出报告 |
| --- | --- | --- |
| **阶段 1 · 问题界定与 HMW 拆解** | 将原始主题重述为锋利的 *How Might We（我们如何才能…）* 触发问句、核心场景、隐性约束与成功标准。 | **问题界定与 HMW 阶段报告** |
| **阶段 2 · 发散共创与灵感碰撞** | 坚持「先发散、不急于否决」，通过多维度反定势视角切换、`"Yes, and…"` 跨界组合与发散创意分支产出高密度点子。 | **创意池与灵感聚类阶段报告** |
| **阶段 3 · 聚类收敛与优先级矩阵** | 对创意池做亲和聚类，通过 **「影响力 × 投入度」矩阵** 评分筛选，收敛出 **2–3 条差异化候选路线** 及显式权衡对比。 | **优先级矩阵与候选路线阶段报告** |
| **阶段 4 · 压力测试与行动蓝图** | 对头部路线执行事前验尸与可行性压测，补齐风险防线、设计最小验证实验与下一阶段行动路线图。 | **压测与落地蓝图阶段报告** |
| **最终总输出** | 串联全部 4 份阶段报告，汇总核心推荐路线、完整创意库（含高潜力 Parking Lot 点子）、优先级矩阵与落地计划。 | **头脑风暴总蓝图报告** |

### 六大可选创意分支

默认保持 **主持人智能选分支**（由主持人根据主题特征自动挑选最契合的 1–2 个分支并入对应阶段），也可在界面点选标签或通过斜杠参数自由组合：

| 创意分支 | 快捷参数 | 挂载阶段 | 适用场景与产出 |
| --- | --- | --- | --- |
| **SCAMPER 创意变形** | `--scamper` | 阶段 2 | 系统运用替代、合并、改造、调整、另作他用、消除、逆转 7 维变形，跳出惯性设计。 |
| **六顶思考帽** | `--six-hats` / `--hats` | 阶段 2 | 并行覆盖事实（白）、直觉（红）、风险（黑）、价值（黄）、创意（绿）与统筹（蓝），避免无效争论。 |
| **跨界类比与第一性原理** | `--analogy` | 阶段 2 | 拆解行业隐含假设回归第一性原理，从游戏、航空、开源生态等无关领域移植成熟机制。 |
| **十倍跃迁与极端约束** | `--moonshot` | 阶段 2 | 施加极端约束翻转（10 秒完成、百倍规模、零预算、无人值守），逼出非线性跃迁方案。 |
| **逆向破局与事前验尸** | `--premortem` / `--reverse` | 阶段 4 | 假设方案上线 6 个月后彻底失败，将致命死因逐一反转为破局创意与上线前护栏。 |
| **原型验证与 48h 实验** | `--validation` | 阶段 4 | 将头部候选方案拆解为 48 小时最小验证原型、量化成功阈值与明确的 Go/No-Go 判据。 |

<a id="features"></a>

## 功能

| 功能 | 用途 |
| --- | --- |
| 主持人全权主导头脑风暴 | 一键开启四阶段标准头脑风暴工作坊（`--brainstorm`），内置 6 大可选创意分支（SCAMPER、六顶思考帽、逆向与事前验尸、跨界类比、十倍跃迁、48h 快速验证），自动形成每阶段报告与最终总蓝图。 |
| 全文 `/althing` 与议事厅模式 | 先写完整个议题再通过斜杠命令进入 **议事厅模式**，支持 **一键开启会议** 与同页 **独立配置成员**；兼容开头/末尾触发、全角 `／`、`Tab` 补全及 `--brainstorm`、`--debate`、`--rapid`、`--experts N`、`--custom`、`--now` 参数。 |
| 智能席位、人数与角色分配 | 自动结合议题与宿主已就绪的协作 Agent 决定专家人数、模型、推理强度与领域角色（含头脑风暴创意分工），主持人规划时自动细化，且随时支持全手动微调。 |
| 全流程自动推进与 1+N 线程复用 | 默认 `full_council` 自动完成规划、多轮讨论、综述、各阶段/议程报告与终稿报告（支持随时暂停/恢复），并跨阶段复用「1 条主持主对话 + 每位专家 1 条默认已读子对话」。 |
| 讨论协议 | 支持**标准议事**、**头脑风暴**、**对抗辩论**与**快速专家组**；支持并行或顺序派发，以及交叉激荡与定向反驳。 |
| 页内渲染报告与 ZIP 归档 | 支持中文加粗、GFM 表格与 CSP 安全 Mermaid SVG 图表的页内总报告与阶段报告渲染；支持打印 PDF、下载 HTML/Markdown 与 ZIP 整场迁移。 |
| 桌面、网页和移动端 | 紧凑型桌面侧栏图标入口（项目下多议事自动归组、子专家默认折叠已读）、议题广场快速开会与头脑风暴入口、网页面板与完整移动端 API 支持。 |
| 界面语言 | 支持英文、简体中文、繁体中文、日语和韩语。默认跟随 CodexHost，也可在插件设置的**界面语言**中手动指定。 |

<a id="screenshots"></a>

## 界面截图

![议题广场：按项目查看进行中与已归档的会议。](assets/screenshots/hub.webp)

议题广场：按项目查看进行中与已归档的会议。

![议题总览：查看主持人的结论、要点与未决分歧。](assets/screenshots/overview.webp)

议题总览：查看主持人的结论、要点与未决分歧。

![子议程讨论：按轮次阅读专家回应，并按需展开发言全文。](assets/screenshots/discussion.webp)

子议程讨论：按轮次阅读专家回应，并按需展开发言全文。

![报告阅读器：查看正文和表格，或打印为 PDF。](assets/screenshots/report-reader.webp)

报告阅读器：查看正文和表格，或打印为 PDF。

<a id="roadmap"></a>

## 路线图

以下为待探索方向，尚未排期。

- 邀请不同宿主上的专家加入同一场会议。
- 提前发出议程，由受邀者确认参与席位。
- 按议程和专家回顾讨论耗时及模型提供的用量记录。

<a id="development"></a>

## 开发与架构

Desktop 和 Web 共用 React 工作区。ESM 后端在本地保存议题，通过 CodexHost 委派任务。开发环境使用 Node.js 22.12+ 和 npm。

```sh
npm ci
npm run typecheck
npm run build
npm run pack
npm run validate:registry
npm test
```

首次运行触控和窄屏回归前安装 Chromium 和 WebKit。

```sh
npx playwright-core install chromium webkit
npm run test:mobile
```

本机安装时，在插件中心导入含 `manifest.json` 的构建目录 `dist/` 并启用。发布附件位于 `dist-release/`。

<a id="backend-contract"></a>

### 后端契约

所有 RPC 均以 `althing/` 为前缀。资源字段使用 snake_case，调用参数使用 `topicId` 等名称。内置客户端负责后台操作回执和分块传输。

| RPC 分组 | 调用说明 |
| --- | --- |
| `capabilities, codexhost/*` | 发现已注册的 `methods[]` / `endpoints` 及宿主工作区。`agents({ cwd?, refresh? })` 返回就绪状态、协作默认值及模型支持的推理等级。 |
| `topics/*` | 创建、列出（`list` 支持可选 `limit`/`offset`，`listPage` 返回分页结果）、获取、更新或删除议题；卡片附带 `panelist_bindings`、`has_final_report` 与 `latest_report_title`。`get({ topicId, summaryOnly: true })` 省略长文本，`body` 与批量 `bodies` 按需取发言或任务正文。 |
| `agendas/*, sub-agendas/*, dispatches/*, contributions/*` | 创建议程、子议程、任务和发言，也可更新发言摘要与标签。已发表的发言原文不可编辑。 |
| `council/*` | 智能推荐席位（`recommend-panel`，支持从自然语言/语音中识别点名模型）、一键开会（`convene` / `mobile-convene`）、主席会中插话（`interject`）、开关自动派发（`set-auto-dispatch`）、规划议程、派发讨论、生成综述、议程结论和报告。列出实时增强 `runs`，按 `runId` 取消或重试。 |
| `reports/*` | 发布报告（保留干净 GFM `markdown_content` 并在 `reportHead` 提供 `has_markdown`/`has_html` 标记），或用 `topicId` 和 `reportId` 单独取完整报告。报告与离线阅读器可指定外壳语言。 |
| `archives/*, exports/*` | 创建与列出归档，使用 `import-begin`、`import-chunk`、`import-commit` 分块导入。按序下载每块 512 KiB 的 ZIP、独立 HTML 或 Markdown 包。 |
| `operations/get, events/since, transfers/release` | 用 `operationId` 轮询后台回执。大型 JSON 按块解码 base64，拼成 UTF-8 并释放传输资源。用游标回放事件（附带实时 `runs` 状态快照），日志被截断时刷新。 |

主持人请求接近 Host 的 2 MiB 上限时，议事厅先将派发任务的正文替换为摘要。必要时再使用专家发言的摘要和要点，保留公开发言 ID 与议程结论。本地仍可查看原文。若摘要仍然超限，议事厅会在发送请求前停止本次任务并提示原因。

<a id="contributing"></a>

## 参与贡献

反馈问题时请注明宿主版本、界面语言和复现步骤。提交改动时请发起范围明确的 PR，补充对应测试并运行上述校验。添加翻译时请更新 `src/shared/` 的共享词表，在工作区和聊天命令提示中核对效果，并附上改动控件的截图。

[问题反馈](https://github.com/mythezone/codexhost-ext-the-althing/issues) · [Pull requests](https://github.com/mythezone/codexhost-ext-the-althing/pulls)

<a id="contributors"></a>

## 贡献者

维护者 [@mythezone](https://github.com/mythezone) · [查看全部贡献者](https://github.com/mythezone/codexhost-ext-the-althing/graphs/contributors)

<a id="acknowledgements"></a>

## 致谢

感谢 CodexHost 提供项目工作区、Agent 目录和委派接口，感谢扩展注册表维护插件市场目录。 [CodexHost](https://github.com/BytePioneer-AI/codex-host) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

使用的开源依赖 [React](https://react.dev), [Marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify), [parse5](https://parse5.js.org), [Zod](https://zod.dev), [Lucide](https://lucide.dev), [esbuild](https://esbuild.github.io).

<a id="license"></a>

## 许可证

本项目使用 MIT 许可证。 [MIT](../../LICENSE)
