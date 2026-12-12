<p align="center"><img src="assets/icon.png" alt="The Althing" width="84"></p>

<h1 align="center">The Althing</h1>

<p align="center"><strong>A council on Olympus, convened in your CodexHost workspace.</strong><br>Give each model a seat and a question to investigate — or launch a <strong>facilitator-led Brainstorming Workshop</strong> with structured stages, creative branches, per-stage reports, and a final action blueprint.</p>

<p align="center">⭐ If The Althing is useful to you, please give it a star! ⭐</p>

<p align="center"><a href="https://github.com/mythezone/codexhost-ext-the-althing/releases/latest"><img src="https://img.shields.io/github/v/release/mythezone/codexhost-ext-the-althing?style=flat-square&amp;label=Release" alt="Latest Release"></a> <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-MIT-407249?style=flat-square" alt="License MIT"></a> <a href="https://github.com/BytePioneer-AI/codexhost-extensions-registry"><img src="https://img.shields.io/badge/CodexHost-Extension%20v2-5268a1?style=flat-square" alt="CodexHost Extension v2"></a> <img src="https://img.shields.io/badge/Platforms-Desktop%20%7C%20Web%20%7C%20Mobile-4b6277?style=flat-square" alt="Platforms Desktop | Web | Mobile"> <img src="https://img.shields.io/badge/Languages-EN%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87%20%7C%20%E6%97%A5%E6%9C%AC%E8%AA%9E%20%7C%20%ED%95%9C%EA%B5%AD%EC%96%B4-4b6277?style=flat-square" alt="Languages EN | 简体中文 | 繁體中文 | 日本語 | 한국어"></p>

<p align="center"><img src="https://img.shields.io/badge/Codex-183830?style=for-the-badge" alt="Codex"> <img src="https://img.shields.io/badge/Claude%20Code-a54c33?style=for-the-badge" alt="Claude Code"> <img src="https://img.shields.io/badge/Antigravity-4b548b?style=for-the-badge" alt="Antigravity"> <img src="https://img.shields.io/badge/Grok-20242c?style=for-the-badge" alt="Grok"> <img src="https://img.shields.io/badge/CodeBuddy-246066?style=for-the-badge" alt="CodeBuddy"> <img src="https://img.shields.io/badge/Cursor%20CLI-4e5267?style=for-the-badge" alt="Cursor CLI"> <img src="https://img.shields.io/badge/%2B%20More%20Host%20Agents-495768?style=for-the-badge" alt="+ More Host Agents"></p>

<p align="center"><a href="#install">Install</a> · <a href="#quick-start">Quick Start</a> · <a href="#brainstorming">Brainstorming</a> · <a href="#features">Features</a> · <a href="#screenshots">Screenshots</a> · <a href="#development">Development</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/releases">Releases</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/issues">Issues</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a></p>

<p align="center"><img src="assets/art/council.webp" alt="The Althing" width="720"></p>

<a id="install"></a>

## Installation

Open **Settings → Plugins** on Desktop or **Plugins → Plugin Center** on Web. Find **The Althing** (`the-althing`) in the marketplace, install it and enable it.

For a manual install, download **`the-althing.zip`** from the latest stable release, import the ZIP in the plugin center and enable it. To follow stable updates from GitHub, select `mythezone/codexhost-ext-the-althing`, choose the asset `the-althing.zip` and leave the tag empty.

[Releases](https://github.com/mythezone/codexhost-ext-the-althing/releases/latest) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

<a id="quick-start"></a>

## Quick Start

```text
Which transit corridor should we pilot after the last bus? /althing
```

1. Write your full topic (single-line or multi-line) in Desktop or Web chat, then append `/althing` (or start with `/althing <topic>`). Click the floating **/althing · Enter Althing Mode** button or press **Enter** / **Send** to enter **Althing Mode** with your entire brief carried in. (Press `Tab` on `/alt` at either end to autocomplete.)
2. Inside **Althing Mode**, The Althing detects your active project workspace and shows the smart-allocated panel (ready CodexHost agents, models, thinking levels, and topic-tailored roles). Click **One-Click Convene** (`Cmd/Ctrl+Enter`) to launch immediately, or click **Configure members** right on the same screen to independently customize seats, moderator, protocol, and agendas.
3. Once launched, the chair plans agendas, refines roles, and automatically drives the council forward (`full_council` mode by default). Watch live progress on the Kickoff Card, pause/resume anytime, or adjust seats under **Configure roles & agents**.
4. Power-user flags work at either end: `--brainstorm` (plus branch flags `--scamper`, `--six-hats`, `--premortem`, `--analogy`, `--moonshot`, `--validation`), `--debate`, `--rapid`, `--experts 4`, `--custom`, or `--now`.

<a id="brainstorming"></a>

## Brainstorming Workshop (New in v1.8)

```text
Reinvent developer onboarding for local-first AI apps /althing --brainstorm --scamper --premortem
```

Need high-volume creative ideation instead of a pure technical audit? Click **Brainstorm** on the Hub, append `--brainstorm` (or `--storm` / `--ideate`), or simply mention brainstorming techniques (`brainstorm`, `SCAMPER`, `Six Thinking Hats`, `pre-mortem`, `头脑风暴`, `六顶思考帽`) in your prompt.

Once you set the topic, the **Brainstorming Facilitator** takes full ownership of the session end-to-end — recruiting specialized creative seats (*Wild Ideator*, *User & Scenario Explorer*, *Systems & Mechanism Designer*, *Contrarian & Pre-Mortem Challenger*, *Business Strategist*, *Cross-Domain Connector*), enforcing generative-first `"Yes, and…"` cross-pollination, publishing a **dedicated report at the end of every stage**, and compiling a **Master Brainstorming Blueprint** at the close.

### 4-Stage Standard Flow

| Stage | Objective & Method | Published Stage Deliverable |
| --- | --- | --- |
| **1 · Framing & HMW Discovery** | Reframe the raw topic into sharp *How Might We* trigger questions, user pain points, hidden constraints, and success criteria. | **Problem Framing & HMW Report** |
| **2 · Divergent Ideation & Mashup** | Defer premature judgment; push beyond obvious answers via anti-bias perspective shifts, `"Yes, and…"` concept mashups, and active ideation branches. | **Idea Pool & Concept Clusters Report** |
| **3 · Clustering & Priority Matrix** | Affinity-cluster the idea pool, score concepts on an **Impact × Effort** matrix, and synthesize **2–3 contrasting candidate directions** with explicit trade-offs. | **Priority Matrix & Candidate Directions Report** |
| **4 · Stress-Testing & Action Blueprint** | Run Pre-Mortem failure proofing, define guardrails, design a minimum viable test, and lock in an executable roadmap. | **Stress-Test & Action Plan Report** |
| **Final Output** | Consolidate all 4 stage reports into one executive **Master Brainstorming Blueprint** (including curated Idea Bank + Parking Lot moonshots). | **Master Brainstorming Report** |

### 6 Optional Creative Branches

Leave branches on **Facilitator auto-select** to let the Facilitator pick the best 1–2 for your topic, or pick any combination via UI chips or slash flags:

| Branch | Flag | Stage | What it unlocks |
| --- | --- | --- | --- |
| **SCAMPER Transformation** | `--scamper` | Stage 2 | Applies all 7 lenses (*Substitute, Combine, Adapt, Modify, Put to another use, Eliminate, Reverse*). |
| **Six Thinking Hats** | `--six-hats` / `--hats` | Stage 2 | Parallel thinking across Facts, Intuition, Caution, Value, Creativity, and Meta-Control. |
| **Cross-Domain Analogy & First Principles** | `--analogy` | Stage 2 | Deconstructs hidden assumptions and transplants winning mechanics from unrelated domains. |
| **10x Moonshots & Extreme Constraints** | `--moonshot` | Stage 2 | Forces extreme constraint flips (10-second UX, 100x scale, zero budget) to spark nonlinear leaps. |
| **Reverse Brainstorming & Pre-Mortem** | `--premortem` / `--reverse` | Stage 4 | Assumes catastrophic failure 6 months post-launch and inverts failure modes into breakthroughs & guardrails. |
| **Prototype & 48h Validation Sprint** | `--validation` | Stage 4 | Turns top candidates into 48-hour smoke tests with quantitative Go/No-Go kill criteria. |

<a id="features"></a>

## Features

| Feature | What you can do |
| --- | --- |
| Facilitator-led Brainstorming Workshop | Run a complete 4-stage diverge-to-blueprint workshop (`--brainstorm`) with 6 optional creative branches (`SCAMPER`, `Six Thinking Hats`, `Pre-Mortem`, `First Principles`, `10x Moonshots`, `48h Validation`), publishing a stage report after every phase plus a Master Brainstorming Report. |
| Full-topic `/althing` & Althing Mode | Write your entire topic first and trigger `/althing` (leading or trailing, half- or full-width slash) to enter **Althing Mode** with **One-Click Convene** and inline **Configure members**. Supports `Tab` completion and `--brainstorm`, `--debate`, `--rapid`, `--experts N`, `--custom`, `--now`. |
| Smart seat, role & count allocation | Automatically chooses optimal panel size, diverse ready Host agents, defaults, and domain-tailored roles (including creative brainstorming personas), refined by the chair during planning, with full manual override anytime. |
| Full-council auto-advance & 1+N thread reuse | Automatically advances through planning, multi-round discussion, synthesis, per-stage/agenda reports, and final report (`full_council` by default, pause/resume anytime) while reusing 1 main thread + 1 persistent default-read thread per expert seat. |
| Discussion protocols | Run **Standard Council**, **Brainstorming**, **Adversarial Debate**, or **Rapid Panel**. Dispatch in parallel or sequence and target specific contributions for cross-pollination or rebuttal. |
| Inline reports & portable ZIP archives | Render Final and Stage reports inline with CSP-safe Markdown, CJK bold, GFM tables, and Mermaid SVG diagrams; print to PDF, download HTML/Markdown, or export/import entire councils as ZIP archives. |
| Desktop, Web & Mobile | Compact Desktop sidebar icon rail with grouped project councils and collapsible sub-agents, Hub Quick Convene & Brainstorm launchers, Web panel, and Mobile API support. |
| Interface languages | English, Simplified Chinese, Traditional Chinese, Japanese, and Korean. Follows CodexHost by default or override under **Interface language**. |

<a id="screenshots"></a>

## Screenshots

![Council hub — filter active and archived meetings by project.](assets/screenshots/hub.webp)

Council hub — filter active and archived meetings by project.

![Overview — read the chair’s conclusions and unresolved questions.](assets/screenshots/overview.webp)

Overview — read the chair’s conclusions and unresolved questions.

![Discussion — follow each round and expand individual contributions.](assets/screenshots/discussion.webp)

Discussion — follow each round and expand individual contributions.

![Report reader — review a publication, inspect a table or print to PDF.](assets/screenshots/report-reader.webp)

Report reader — review a publication, inspect a table or print to PDF.

<a id="roadmap"></a>

## Roadmap

Ideas under consideration, without a release schedule.

- Invite experts running on different hosts into the same council.
- Send an agenda in advance and let participants confirm their seats.
- Review time and model-reported usage by expert and agenda.

<a id="development"></a>

## Development & Architecture

The React workspace runs in Desktop and Web. An ESM backend stores councils locally and delegates work through CodexHost. Develop with Node.js 22.12+ and npm.

```sh
npm ci
npm run typecheck
npm run build
npm run pack
npm run validate:registry
npm test
```

Install Chromium and WebKit once for the touch and narrow-screen regressions.

```sh
npx playwright-core install chromium webkit
npm run test:mobile
```

For local installation, import the built `dist/` directory (the one containing `manifest.json`) in the plugin center and enable it. Release files are written to `dist-release/`.

<a id="backend-contract"></a>

### Backend contract

Every method uses the `althing/` prefix. Resource fields use snake_case, while RPC parameters use names such as `topicId`. The built-in client handles operation receipts and chunk transfers.

| RPC family | Contract |
| --- | --- |
| `capabilities, codexhost/*` | Discover registered `methods[]` / `endpoints` and host workspaces. `agents({ cwd?, refresh? })` returns readiness, collaboration defaults and model-specific thinking options. |
| `topics/*` | Create, list (`list` with optional `limit`/`offset`, or paginated `listPage`), read, update or delete topics. Cards include `panelist_bindings`, `has_final_report` and `latest_report_title`. `get({ topicId, summaryOnly: true })` omits long text; `body` and batch `bodies` fetch contribution or dispatch full text. |
| `agendas/*, sub-agendas/*, dispatches/*, contributions/*` | Create agendas, sub-agendas and dispatches. Create contributions or edit their summaries and tags. Previously published full text is immutable. |
| `council/*` | Smart-allocate seats (`recommend-panel`, with natural-language harness mention matching), one-shot launch (`convene` / `mobile-convene`), chair interjections (`interject`), toggle auto-dispatch (`set-auto-dispatch`), plan a topic, dispatch a round, synthesize, conclude an agenda or generate a report. List live enriched `runs` and cancel or retry by `runId`. |
| `reports/*` | Publish a report (preserving clean GFM `markdown_content` and exposing `has_markdown` / `has_html` hints on `reportHead`) or retrieve it separately with `topicId` and `reportId`. Reports and offline viewers accept a locale for the publication interface. |
| `archives/*, exports/*` | Create and list archives. Import through `import-begin`, `import-chunk`, `import-commit`. Download numbered 512 KiB chunks for ZIP, standalone HTML or Markdown bundles. |
| `operations/get, events/since, transfers/release` | Poll pending receipts by `operationId`. For large JSON results, assemble the base64 chunks as UTF-8 and release the transfer. Replay events from a cursor (including live `runs` progress snapshots) and refresh if the log was truncated. |

When a moderator request approaches the Host’s 2 MiB limit, the extension first replaces dispatch prompts with summaries. If needed, it also uses response summaries and key points, retaining public response IDs and agenda conclusions. The full text stays available locally. If the summaries still exceed the budget, the run stops before sending the request.

<details>
<summary>RPC examples, orchestration and storage</summary>

Every method starts with `althing/`. `capabilities` returns the registered methods. Resource fields use the Althing protocol’s snake_case names. RPC envelopes use camelCase IDs. For example, a page can create a council with `topics/create` and then schedule an opening round with `council/dispatch-round`.

```js
const topic = await invoke("topics/create", {
  data: {
    title: "Independent replication review",
    metadata: {
      codexhost: {
        project_cwd: project.cwd,
        project_label: project.name,
        panelist_threads: {
          reviewer: { harnessId: "codex", model: selectedModel, thinking: "high" }
        }
      }
    },
    panelists: [{ id: "reviewer", name: "Reviewer", role: "Replication reviewer" }],
    agendas: [{ title: "Evidence", sub_agendas: [{ title: "Replication" }] }]
  }
});
const { dispatch, runs } = await invoke("council/dispatch-round", {
  topicId: topic.id,
  subAgendaId: topic.agendas[0].sub_agendas[0].id,
  round_type: "opening",
  target_panelist_ids: ["reviewer"]
});
```

Here `invoke` denotes the shared RPC client method `rpc.call`, which handles both transport responses below.

- **Slow operation.** A call still running after 1.4 seconds returns `{ operationId, status: "pending" }`. Poll `operations/get` with `{ operationId }` until it returns the original result or throws the operation’s error. Completed receipts are available for five minutes within the current activation. Poll the receipt for a mutation to avoid submitting it twice.
- **Large JSON result.** `{ downloadId, encoding: "json", totalBytes }` identifies a stable UTF-8 JSON file. Call `exports/download-chunk` with `{ downloadId, chunkIndex }` starting at zero. Decode each base64 chunk individually, concatenate the bytes, then decode UTF-8 and parse JSON. Call `transfers/release` with `{ transferId: downloadId }` when finished.

| RPC family | Request and result |
| --- | --- |
| `topics` | `create({ data })`, `get({ topicId, summaryOnly? })`, `body({ topicId, kind, resourceId })`, `bodies({ topicId, items })`, `update({ topicId, patch })`, `delete({ topicId })`, `list({ q?, status?, tag?, projectCwd?, limit?, offset? })`, and `listPage({ q?, status?, tag?, projectCwd?, limit?, offset? })`. Lists return cards with `panelist_bindings`, `has_final_report`, and `latest_report_title`. Topic trees include report metadata (`has_markdown`, `has_html`). |
| `agendas`, `sub-agendas`, `dispatches`, `contributions` | Send `topicId` and `data` for creation. Sub-agendas take `agendaId`. Dispatches and contributions take `subAgendaId`. Updates take the resource ID and `patch`. |
| `reports` | `publish({ topicId, data })` returns report metadata (`has_markdown`, `has_html`) and derives clean GFM Markdown from semantic HTML reports. `get({ topicId, reportId })` returns the complete publication. |
| `archives` | Create or list with `topicId`. Download a saved archive with `{ topicId, archiveId, chunkIndex }`. `import-begin({ totalBytes })` allocates an `uploadId`. Send `import-chunk({ uploadId, chunkIndex, base64 })` for each 512 KiB chunk, then `import-commit({ uploadId })`. A repeated commit returns the same restored `topicId`. Release the upload after receiving this result. |
| `exports` | Start `download-chunk({ topicId, format, chunkIndex: 0 })`. Use the returned `downloadId` for subsequent chunks of that snapshot. Supported formats are `archive-zip`, `standalone-html`, and `markdown-bundle`. Release the download after assembly. |
| `events/since` | `{ cursor, topicId?, includeRuns?, locale? }` returns `{ cursor, events, activeRunCount, truncated, runs }`. Advance using the returned cursor and inspect live `runs` progress snapshots. Refresh cards or the topic tree if older events have expired. |
| `codexhost` | `status`, `projects`, `threads`, `harnesses`, and `harness-inspect` provide Host inventory. Use `agents({ cwd?, refresh? })` for readiness, collaboration defaults and model-specific thinking choices. Inspect with `{ harnessId, cwd?, refresh? }`. Select the project from `projects` and an advertised model from the inspection catalog. |

The reader requests `summaryOnly: true` on entry. Each sub-agenda carries its contribution summaries once. Dispatches reference them by `contribution_ids`. The empty `full_content` and `prompt_full` fields have matching Unicode character counts in `full_content_length` and `prompt_full_length`. Expanding a response or prompt fetches `{ text }` from `topics/body` with kind `contribution` or `dispatch`. Omitting `summaryOnly` returns the complete topic tree.

#### Council runs

- Dispatch accepts `round_number`, `round_type`, `target_panelist_ids`, `target_contribution_ids`, `prompt_full`, `prompt_summary`, and `refs`. Critiques and rebuttals continue the panelist’s existing thread. A sequential sub-agenda admits one slot at a time. Completed panelist slots contribute to progress, with one final slot reserved for synthesis.
- Moderator actions use `topicId`. `synthesize-sub-agenda` also takes `subAgendaId`. `conclude-agenda` takes `agendaId` and optional `publishReport`. `generate-report` accepts an optional `agendaId` and `completeTopic` for a final report. `plan-topic` appends the returned agenda plan after validating its dependencies. Moderator actions accept an optional `prompt` and `moderator_config`.
- `council/runs({ topicId })` returns persisted runs. `cancel-run` and `retry-run` take `{ topicId, runId }`. Cancellation of an active thread is asynchronous. A retry has a new run ID and the same discussion slot.
- The Host reads backend settings on activation. Reactivate after changing the data directory, endpoint, token, or default protocol. Open views subscribe to language, theme and sidebar settings.
- Import creates an archived topic with fresh resource IDs and a first archive snapshot. Historical run links point to the restored resources. An unfinished source turn is recorded as cancelled in the copy, and its original status is retained in `archivedStatus`. Thread handles in the imported roster are historical.

#### Storage and verification

The Host IPC thread and the storage/orchestration worker share one process. The worker has a 128 MiB old-space limit. Storage writes stage private files, commit a redo journal, and recover interrupted transactions on open. Report bodies reside in separate files. The local Host credential file is discovered from the Host data root independently of a custom council directory.

The frontend tests mount the production bundles in Shadow DOM and exercise the Desktop sidebar, the Web panel, and chunked transfers. Backend tests validate protocol schemas, Python v1 archive compatibility, storage recovery and a complete council against an in-process HTTP Host. Packaging tests run the pinned registry validator on valid and invalid release fixtures. The binary fixture in `tests/fixtures/python-v1.zip` came from the repository’s Python archive writer.

</details>

<a id="contributing"></a>

## Contributing

Open an issue with the host version, language and steps to reproduce. For a change, open a focused pull request, add the relevant tests and run the checks above. For translations, update the shared catalog in `src/shared/`, check the language in both the workspace and the composer hint, and include a screenshot of changed controls.

[Issues](https://github.com/mythezone/codexhost-ext-the-althing/issues) · [Pull requests](https://github.com/mythezone/codexhost-ext-the-althing/pulls)

<a id="contributors"></a>

## Contributors

Maintained by [@mythezone](https://github.com/mythezone) · [All contributors](https://github.com/mythezone/codexhost-ext-the-althing/graphs/contributors)

<a id="acknowledgements"></a>

## Acknowledgements

CodexHost provides the workspaces, agent catalog and delegation API. The Extensions Registry distributes the marketplace catalog. [CodexHost](https://github.com/BytePioneer-AI/codex-host) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

Built with [React](https://react.dev), [Marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify), [parse5](https://parse5.js.org), [Zod](https://zod.dev), [Lucide](https://lucide.dev), [esbuild](https://esbuild.github.io).

<a id="license"></a>

## License

Distributed under the MIT License. [MIT](../../LICENSE)
