<p align="center"><img src="assets/icon.png" alt="The Althing" width="84"></p>

<h1 align="center">The Althing</h1>

<p align="center"><strong>CodexHost のワークスペースに、オリュンポスの評議会を。</strong><br>得意分野の異なるモデルに席を用意し、一つの問いをそれぞれの視点から検討してもらいます。互いの論拠を問い直したあと、司会者が合意点と残された争点をレポートにまとめます。</p>

<p align="center">⭐ The Althing が役に立ったら、ぜひスターをお願いします！ ⭐</p>

<p align="center"><a href="https://github.com/mythezone/codexhost-ext-the-althing/releases/latest"><img src="https://img.shields.io/github/v/release/mythezone/codexhost-ext-the-althing?style=flat-square&amp;label=Release" alt="Latest Release"></a> <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-MIT-407249?style=flat-square" alt="License MIT"></a> <a href="https://github.com/BytePioneer-AI/codexhost-extensions-registry"><img src="https://img.shields.io/badge/CodexHost-Extension%20v2-5268a1?style=flat-square" alt="CodexHost Extension v2"></a> <img src="https://img.shields.io/badge/Platforms-Desktop%20%7C%20Web%20%7C%20Mobile-4b6277?style=flat-square" alt="Platforms Desktop | Web | Mobile"> <img src="https://img.shields.io/badge/Languages-EN%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87%20%7C%20%E6%97%A5%E6%9C%AC%E8%AA%9E%20%7C%20%ED%95%9C%EA%B5%AD%EC%96%B4-4b6277?style=flat-square" alt="Languages EN | 简体中文 | 繁體中文 | 日本語 | 한국어"></p>

<p align="center"><img src="https://img.shields.io/badge/Codex-183830?style=for-the-badge" alt="Codex"> <img src="https://img.shields.io/badge/Claude%20Code-a54c33?style=for-the-badge" alt="Claude Code"> <img src="https://img.shields.io/badge/Antigravity-4b548b?style=for-the-badge" alt="Antigravity"> <img src="https://img.shields.io/badge/Grok-20242c?style=for-the-badge" alt="Grok"> <img src="https://img.shields.io/badge/CodeBuddy-246066?style=for-the-badge" alt="CodeBuddy"> <img src="https://img.shields.io/badge/Cursor%20CLI-4e5267?style=for-the-badge" alt="Cursor CLI"> <img src="https://img.shields.io/badge/%2B%20More%20Host%20Agents-495768?style=for-the-badge" alt="+ More Host Agents"></p>

<p align="center"><a href="#install">インストール</a> · <a href="#quick-start">使い方</a> · <a href="#brainstorming">ブレスト</a> · <a href="#features">機能</a> · <a href="#screenshots">画面例</a> · <a href="#development">開発</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/releases">リリース</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/issues">Issues</a> · <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ko.md">한국어</a></p>

<p align="center"><img src="assets/art/council.webp" alt="The Althing" width="720"></p>

<a id="install"></a>

## インストール

Desktop では **設定 → プラグイン**、Web では **プラグイン → プラグインセンター** を開きます。マーケットプレイスで **The Althing**（`the-althing`）を選び、インストールして有効にしてください。

手動で導入する場合は、最新の安定版から **`the-althing.zip`** をダウンロードし、プラグインセンターで ZIP をインポートして有効にします。GitHub から安定版を追跡する場合は、リポジトリを `mythezone/codexhost-ext-the-althing`、アセットを `the-althing.zip` に設定し、タグは空欄にします。

[リリース](https://github.com/mythezone/codexhost-ext-the-althing/releases/latest) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

<a id="quick-start"></a>

## クイックスタート

```text
終バス後の延長運行は、どの路線で試すべきか？ /althing
```

1. Desktop または Web のチャットで議題全体（単一行・複数行）を先に入力し、末尾に `/althing`（または先頭に `/althing <議題>`、全角 `／althing` 対応）を付けて **Enter** / 送信、またはフローティングの **/althing · 評議会モードを開く** を押すと、全文を引き継いだまま **評議会モード** に入ります。（先頭・末尾とも `/alt` で `Tab` 補完に対応。）
2. **評議会モード**では現在のワークスペースと自動割り当てされた専門家パネルが表示され、**ワンクリックで会議開始**（`Cmd/Ctrl+Enter`）で即開始できるほか、同じ画面の **メンバーを個別設定** から各席・司会・プロトコル・議案を自由に調整できます。
3. 開始後は司会者が議案を計画して全プロセスを自動進行します（既定 `full_council`）。開始カードで進捗を確認したり、一時停止・再開や **専門家と役割を設定** でいつでも調整できます。
4. 先頭・末尾どちらでも `--brainstorm`（分岐オプション `--scamper` / `--six-hats` / `--premortem` / `--analogy` / `--moonshot` / `--validation`）、`--debate` / `--rapid` / `--experts 4` / `--custom` / `--now` が利用できます。

<a id="brainstorming"></a>

## ブレインストーミング会議プロセス（v1.8 新機能）

```text
次世代ローカルファースト AI ツールのオンボーディングを再設計する /althing --brainstorm --scamper --premortem
```

ハブの **ブレインストーミング** ボタン、または `--brainstorm`（`--storm` / `--ideate`）フラグで起動します。テーマを設定すると **ブレスト司会者** が全工程を自動進行し、発散から収束・実行計画まで一貫して推進します。

- **4 段階の標準フロー + 各段階レポート + 最終ブループリント**：
  1. **ステージ 1 · 課題定義と HMW 分解** → 課題定義・HMW 段階レポートを公開
  2. **ステージ 2 · 発散共創とアイデア掛け合わせ**（`Yes, and…` ルール＆視点切替）→ アイデアプール段階レポートを公開
  3. **ステージ 3 · クラスタリングと優先度マトリクス**（影響度 × 工数マトリクス、2〜3 候補案の比較）→ 優先度マトリクス段階レポートを公開
  4. **ステージ 4 · ストレステストと実行ブループリント**（プレモータム＆MVP 検証計画）→ 検証・実行ブループリントレポートを公開
  5. **最終出力**：全 4 段階を統合した **最終ブレスト・ブループリント** を生成
- **6 種のオプション分岐**（既定では司会者がテーマに最適な 1〜2 種を自動選択、UI チップやコマンドフラグで手動指定も可能）：**SCAMPER 発想法**（`--scamper`）、**シックス・シンキング・ハット**（`--six-hats`）、**異分野アナロジー・第一原理**（`--analogy`）、**10 倍ムーンショット・極端制約**（`--moonshot`）、**逆転発想・プレモータム**（`--premortem`）、**48 時間プロトタイプ検証**（`--validation`）。

<a id="features"></a>

## 機能

| 機能 | できること |
| --- | --- |
| 司会者主導ブレインストーミング | 4 段階の標準フローと 6 種のオプション分岐で、各段階レポートと最終ブループリントまで自動生成（`--brainstorm`）。 |
| 全文 `/althing` と評議会モード | 議題を書き終えてから末尾または先頭の `/althing` で **評議会モード** を開き、**ワンクリックで会議開始** または同画面の **メンバーを個別設定** で起動。 |
| スマート席・役割割り当て | 議題と利用可能なエージェントから人数・モデル・推論レベル・役割（ブレスト専用ロール含む）を自動配分し、計画時に司会者が最適化。 |
| 全自動進行と 1+N スレッド再利用 | 計画から複数ラウンド・各段階レポート・最終レポートまで自動進行し、司会者 1 本＋各専門家 1 本の既読スレッドを再利用。 |
| 討議プロトコル | 標準評議会、ブレインストーミング、対抗討論、クイックパネルに対応。並列・順次で発言を依頼可能。 |
| レポートと ZIP アーカイブ | インライン Markdown・表・Mermaid SVG の閲覧・印刷、HTML・Markdown 出力、会議全体の ZIP 移行に対応。 |
| Desktop・Web・モバイル | コンパクトなサイドバーアイコン、プロジェクト別グルーピング＆折りたたみサブエージェント、ハブ入力欄、Web・モバイル API に対応。 |
| 表示言語 | 英語、簡体字中国語、繁体字中国語、日本語、韓国語に対応。 |

<a id="screenshots"></a>

## スクリーンショット

![議題一覧。プロジェクトごとに進行中・アーカイブ済みの会議を絞り込みます。](assets/screenshots/hub.webp)

議題一覧。プロジェクトごとに進行中・アーカイブ済みの会議を絞り込みます。

![概要。司会者の結論と未解決の争点を確認します。](assets/screenshots/overview.webp)

概要。司会者の結論と未解決の争点を確認します。

![討議。ラウンドごとに発言をたどり、全文を表示できます。](assets/screenshots/discussion.webp)

討議。ラウンドごとに発言をたどり、全文を表示できます。

![レポートリーダー。本文と表を読み、PDF に印刷できます。](assets/screenshots/report-reader.webp)

レポートリーダー。本文と表を読み、PDF に印刷できます。

<a id="roadmap"></a>

## ロードマップ

以下は検討中の案です。リリース時期は未定です。

- 別々のホストで動く専門家を同じ会議に招く。
- 事前に議案を送り、招待された参加者が出席を確定する。
- 専門家別・議案別に所要時間とモデルの利用量を振り返る。

<a id="development"></a>

## 開発とアーキテクチャ

Desktop と Web は React ワークスペースを共有します。ESM バックエンドが会議をローカルに保存し、CodexHost を通じて作業を委派します。開発には Node.js 22.12 以降と npm を使用します。

```sh
npm ci
npm run typecheck
npm run build
npm run pack
npm run validate:registry
npm test
```

タッチ操作・狭い画面の回帰テストには、初回に Chromium と WebKit をインストールしてください。

```sh
npx playwright-core install chromium webkit
npm run test:mobile
```

ローカルで試すには、ビルド結果の `dist/`（`manifest.json` があるディレクトリ）をプラグインセンターでインポートして有効にします。配布物は `dist-release/` に生成されます。

<a id="backend-contract"></a>

### バックエンド仕様

RPC の接頭辞は `althing/` です。リソースのフィールド名は snake_case、呼び出しパラメーターには `topicId` などを使います。付属クライアントが非同期操作の照会と分割転送を処理します。

| RPC グループ | 仕様 |
| --- | --- |
| `capabilities, codexhost/*` | ホストのワークスペースと利用可能なメソッドを取得します。`agents({ cwd?, refresh? })` は準備状態、連携の既定値、モデル別の推論レベルを返します。 |
| `topics/*` | 議題の作成・一覧・取得・更新・削除。`get({ topicId, summaryOnly: true })` は長文を省略し、`body({ topicId, kind, resourceId })` で発言・依頼の本文を取得します。 |
| `agendas/*, sub-agendas/*, dispatches/*, contributions/*` | 議案、小議案、依頼、発言を作成します。発言の要約やタグは更新できますが、公開済みの原文は保持されます。 |
| `council/*` | スマート席配分（`recommend-panel`）、一括開催（`convene`）、自動開始切替（`set-auto-dispatch`）、議案の計画、討議の依頼、総括、議案の結論、レポートの生成を行います。実行一覧を取得し、`runId` でキャンセル・再試行できます。 |
| `reports/*` | レポートを公開し、`topicId` と `reportId` で本文を取得します。レポートとオフラインビューアーの表示言語を指定できます。 |
| `archives/*, exports/*` | アーカイブの作成と一覧。`import-begin`、`import-chunk`、`import-commit` で分割インポートします。ZIP、単体 HTML、Markdown バンドルは 512 KiB ごとに取得します。 |
| `operations/get, events/since, transfers/release` | `operationId` で完了を照会します。大きな JSON は base64 チャンクを結合して UTF-8 として読み、転送を解放します。イベントはカーソルで再取得し、履歴が欠けた場合は再読込します。 |

司会者へのリクエストが Host の 2 MiB 制限に近づくと、まず討議の依頼文を要約に置き換えます。必要に応じて発言の要約と要点を使い、公開発言 ID と議案の結論を維持します。原文はローカルで引き続き閲覧できます。要約でも上限を超える場合は送信前に処理を停止します。

<a id="contributing"></a>

## 貢献するには

不具合を報告する際はホストのバージョン、表示言語、再現手順を添えてください。変更内容を絞ったプルリクエストに関連テストを追加し、上記の検証を実行してください。翻訳を追加する場合は `src/shared/` の辞書を更新し、ワークスペースとチャットのコマンド候補で表示を確認し、変更した画面を添付してください。

[Issues](https://github.com/mythezone/codexhost-ext-the-althing/issues) · [Pull requests](https://github.com/mythezone/codexhost-ext-the-althing/pulls)

<a id="contributors"></a>

## コントリビューター

メンテナー [@mythezone](https://github.com/mythezone) · [すべてのコントリビューター](https://github.com/mythezone/codexhost-ext-the-althing/graphs/contributors)

<a id="acknowledgements"></a>

## 謝辞

CodexHost のワークスペース、エージェントカタログ、委派 API、およびマーケットプレイスを運営する Extensions Registry に感謝します。 [CodexHost](https://github.com/BytePioneer-AI/codex-host) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

利用しているオープンソース [React](https://react.dev), [Marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify), [parse5](https://parse5.js.org), [Zod](https://zod.dev), [Lucide](https://lucide.dev), [esbuild](https://esbuild.github.io).

<a id="license"></a>

## ライセンス

MIT ライセンスで配布しています。 [MIT](../../LICENSE)
