<p align="center"><img src="assets/icon.png" alt="The Althing" width="84"></p>

<h1 align="center">The Althing</h1>

<p align="center"><strong>CodexHost 작업 공간에서 열리는 올림포스의 회의.</strong><br>모델마다 자리를 정하고 조사할 질문을 맡기세요. 전문가들이 서로의 주장을 검토하면 의장이 합의 사항과 남은 쟁점을 기록합니다.</p>

<p align="center">⭐ The Althing이 도움이 되었다면 별표를 눌러 주세요! ⭐</p>

<p align="center"><a href="https://github.com/mythezone/codexhost-ext-the-althing/releases/latest"><img src="https://img.shields.io/github/v/release/mythezone/codexhost-ext-the-althing?style=flat-square&amp;label=Release" alt="Latest Release"></a> <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-MIT-407249?style=flat-square" alt="License MIT"></a> <a href="https://github.com/BytePioneer-AI/codexhost-extensions-registry"><img src="https://img.shields.io/badge/CodexHost-Extension%20v2-5268a1?style=flat-square" alt="CodexHost Extension v2"></a> <img src="https://img.shields.io/badge/Platforms-Desktop%20%7C%20Web%20%7C%20Mobile-4b6277?style=flat-square" alt="Platforms Desktop | Web | Mobile"> <img src="https://img.shields.io/badge/Languages-EN%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87%20%7C%20%E6%97%A5%E6%9C%AC%E8%AA%9E%20%7C%20%ED%95%9C%EA%B5%AD%EC%96%B4-4b6277?style=flat-square" alt="Languages EN | 简体中文 | 繁體中文 | 日本語 | 한국어"></p>

<p align="center"><img src="https://img.shields.io/badge/Codex-183830?style=for-the-badge" alt="Codex"> <img src="https://img.shields.io/badge/Claude%20Code-a54c33?style=for-the-badge" alt="Claude Code"> <img src="https://img.shields.io/badge/Antigravity-4b548b?style=for-the-badge" alt="Antigravity"> <img src="https://img.shields.io/badge/Grok-20242c?style=for-the-badge" alt="Grok"> <img src="https://img.shields.io/badge/CodeBuddy-246066?style=for-the-badge" alt="CodeBuddy"> <img src="https://img.shields.io/badge/Cursor%20CLI-4e5267?style=for-the-badge" alt="Cursor CLI"> <img src="https://img.shields.io/badge/%2B%20More%20Host%20Agents-495768?style=for-the-badge" alt="+ More Host Agents"></p>

<p align="center"><a href="#install">설치</a> · <a href="#quick-start">빠른 시작</a> · <a href="#brainstorming">브레인스토밍</a> · <a href="#features">기능</a> · <a href="#screenshots">스크린샷</a> · <a href="#development">개발</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/releases">릴리스</a> · <a href="https://github.com/mythezone/codexhost-ext-the-althing/issues">이슈</a> · <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<p align="center"><img src="assets/art/council.webp" alt="The Althing" width="720"></p>

<a id="install"></a>

## 설치

데스크톱의 **설정 → 플러그인** 또는 웹의 **플러그인 → 플러그인 센터**에서 **The Althing** (`the-althing`)을 찾아 설치하고 활성화하세요.

수동으로 설치하려면 최신 안정 릴리스에서 **`the-althing.zip`**을 다운로드한 다음 플러그인 센터로 가져와 활성화하세요. GitHub에서 안정 버전을 업데이트하려면 저장소 `mythezone/codexhost-ext-the-althing`과 파일 `the-althing.zip`을 선택하고 태그를 비워 두세요.

[릴리스](https://github.com/mythezone/codexhost-ext-the-althing/releases/latest) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

<a id="quick-start"></a>

## 빠른 시작

```text
심야 버스 시범 노선은 어디로 정할까요? /althing
```

1. 데스크톱 또는 웹 채팅에서 전체 안건(한 줄·여러 줄)을 먼저 입력한 뒤 끝에 `/althing`(또는 앞에 `/althing <주제>`, 전각 `／althing` 지원)을 붙이고 **Enter** / 전송 또는 플로팅 **/althing · 의회 모드 열기** 버튼을 누르면 전체 내용을 그대로 담은 **의회 모드**로 진입합니다. (앞·뒤 모두 `/alt`에서 `Tab` 자동 완성 지원)
2. **의회 모드**에서는 현재 작업 공간과 스마트 자동 배정 패널을 한눈에 확인하고 **원클릭 회의 시작**(`Cmd/Ctrl+Enter`)으로 바로 열거나, 같은 화면의 **멤버 개별 설정**에서 전문가 좌석·사회자·토론 방식·의제를 직접 구성할 수 있습니다.
3. 회의가 열리면 의장이 의제를 기획하고 전체 과정을 자동으로 진행합니다(기본 `full_council`). 시작 카드에서 진행 상황을 보고 언제든 일시 중지·재개하거나 **전문가 및 역할 설정**에서 조정할 수 있습니다.
4. 앞·뒤 명령 모두 `--brainstorm`(분기 옵션 `--scamper`, `--six-hats`, `--premortem`, `--analogy`, `--moonshot`, `--validation`), `--debate`, `--rapid`, `--experts 4`, `--custom`, `--now` 옵션을 지원합니다.

<a id="brainstorming"></a>

## 브레인스토밍 회의 프로세스 (v1.8 신규)

```text
로컬 우선 AI 개발 도구의 차세대 온보딩 경험 재설계 /althing --brainstorm --scamper --premortem
```

허브의 **브레인스토밍** 버튼이나 `--brainstorm`(`--storm` / `--ideate`) 플래그로 시작하세요. 주제를 설정하면 **브레인스토밍 진행자**가 전 과정을 주도하여 창의 발산부터 수렴·실행 청사진까지 자동으로 완성합니다.

- **4단계 표준 흐름 + 단계별 보고서 + 최종 청사진**:
  1. **1단계 · 문제 정의 및 HMW 분해** → 문제 정의 및 HMW 단계 보고서 발행
  2. **2단계 · 발산 공창 및 아이디어 결합**(`Yes, and…` 교차 발산 및 관점 전환) → 아이디어 풀 단계 보고서 발행
  3. **3단계 · 클러스터링 및 우선순위 매트릭스**(영향력 × 투입도 매트릭스, 2~3개 후보 노선 비교) → 우선순위 매트릭스 단계 보고서 발행
  4. **4단계 · 스트레스 테스트 및 실행 청사진**(사전 부검 및 MVP 검증 로드맵) → 검증 및 실행 청사진 보고서 발행
  5. **최종 출력**: 4개 단계 보고서를 통합한 **최종 브레인스토밍 청사진 보고서** 생성
- **6가지 선택 창의 분기**(기본값은 진행자가 주제에 맞는 1~2개를 자동 선택하며 UI 칩 또는 플래그로 직접 선택 가능): **SCAMPER 아이디어 변형**(`--scamper`), **6가지 사고 모자**(`--six-hats`), **이종 분야 유추 및 제1원리**(`--analogy`), **10배 문샷 및 극단적 제약**(`--moonshot`), **역발상 및 사전 부검**(`--premortem`), **48시간 프로토타입 검증**(`--validation`).

<a id="features"></a>

## 기능

| 기능 | 설명 |
| --- | --- |
| 진행자 주도 브레인스토밍 | 4단계 표준 흐름과 6가지 선택 창의 분기(`--brainstorm`)로 단계별 보고서와 최종 청사진을 자동 생성합니다. |
| 전체 안건 `/althing` 및 의회 모드 | 채팅에 전체 안건을 쓴 뒤 끝/앞 `/althing`으로 **의회 모드**에 진입해 **원클릭 회의 시작** 또는 같은 화면의 **멤버 개별 설정**을 지원합니다. |
| 스마트 좌석·인원·역할 배정 | 주제와 준비된 호스트 에이전트를 바탕으로 전문가 수, 모델, 사고 수준, 역할(브레인스토밍 전용 역할 포함)을 자동 배정합니다. |
| 전 과정 자동 진행 및 1+N 스레드 재사용 | 의제 기획부터 다중 라운드·단계별 보고서·최종 보고서까지 자동 진행하며 진행자 1개 + 전문가별 1개의 읽음 스레드를 재사용합니다. |
| 토론 방식 | 표준 회의, 브레인스토밍, 대립 토론, 신속 패널을 선택해 병렬 또는 순차로 진행할 수 있습니다. |
| 인라인 보고서 및 ZIP 보관 파일 | Markdown·표·Mermaid SVG 보고서를 인라인으로 읽고 인쇄하거나 HTML·Markdown·ZIP으로 내보냅니다. |
| 데스크톱·웹·모바일 | 컴팩트 사이드바 아이콘, 프로젝트별 그룹화 및 접이식 하위 에이전트, 허브 빠른 시작, 웹 및 모바일 API를 지원합니다. |
| 인터페이스 언어 | 영어, 간체 및 번체 중국어, 일본어, 한국어를 지원합니다. |

<a id="screenshots"></a>

## 스크린샷

![회의 목록 — 프로젝트별로 진행 중인 회의와 보관된 회의를 확인합니다.](assets/screenshots/hub.webp)

회의 목록 — 프로젝트별로 진행 중인 회의와 보관된 회의를 확인합니다.

![개요 — 의장의 결론과 아직 합의하지 못한 쟁점을 살펴봅니다.](assets/screenshots/overview.webp)

개요 — 의장의 결론과 아직 합의하지 못한 쟁점을 살펴봅니다.

![토론 — 토론 차수별 진행 과정을 확인하고 개별 발언의 전문을 펼칩니다.](assets/screenshots/discussion.webp)

토론 — 토론 차수별 진행 과정을 확인하고 개별 발언의 전문을 펼칩니다.

![보고서 뷰어 — 발행된 보고서의 표를 읽거나 PDF로 인쇄합니다.](assets/screenshots/report-reader.webp)

보고서 뷰어 — 발행된 보고서의 표를 읽거나 PDF로 인쇄합니다.

<a id="roadmap"></a>

## 로드맵

검토 중인 아이디어이며 출시 일정은 정해지지 않았습니다.

- 여러 호스트의 전문가를 한 회의에 초대하기.
- 회의 전에 의제를 공유하고 참석 여부 확인하기.
- 전문가와 의제별 소요 시간 및 모델이 보고한 사용량 확인하기.

<a id="development"></a>

## 개발 및 구조

데스크톱과 웹이 React 화면을 공유합니다. ESM 백엔드는 회의를 로컬에 저장하며 CodexHost에 작업을 위임합니다. 개발에는 Node.js 22.12 이상과 npm을 사용하세요.

```sh
npm ci
npm run typecheck
npm run build
npm run pack
npm run validate:registry
npm test
```

터치 및 좁은 화면 회귀 테스트에는 Chromium과 WebKit이 필요합니다.

```sh
npx playwright-core install chromium webkit
npm run test:mobile
```

로컬 설치 시 플러그인 센터에서 `manifest.json`이 들어 있는 `dist/` 디렉터리를 가져와 활성화하세요. 배포 파일은 `dist-release/`에 생성됩니다.

<a id="backend-contract"></a>

### 백엔드 계약

모든 메서드의 접두사는 `althing/`입니다. 리소스 필드는 snake_case, RPC 인수는 `topicId` 같은 이름을 사용합니다. 클라이언트가 비동기 결과와 분할 전송을 처리합니다.

| RPC 그룹 | 계약 |
| --- | --- |
| `capabilities, codexhost/*` | 작업 공간과 메서드를 조회합니다. `agents({ cwd?, refresh? })`는 준비 상태, 협업 기본값 및 모델별 사고 수준을 반환합니다. |
| `topics/*` | 회의를 생성·조회·수정·삭제합니다. `summaryOnly: true`로 긴 본문을 생략하고 `body`로 개별 본문을 가져옵니다. |
| `agendas/*, sub-agendas/*, dispatches/*, contributions/*` | 의제·세부 의제·발언 요청을 생성합니다. 발언의 요약과 태그는 수정할 수 있으며 원문은 보존합니다. |
| `council/*` | 스마트 배정(`recommend-panel`), 원샷 개최(`convene`), 자동 시작 전환(`set-auto-dispatch`), 계획, 토론, 종합, 의제 결론 또는 보고서를 요청하고 `runId`로 작업을 조회·취소·재시도합니다. |
| `reports/*` | 보고서를 발행하거나 `topicId`와 `reportId`로 조회합니다. 보고서와 오프라인 뷰어의 언어를 지정할 수 있습니다. |
| `archives/*, exports/*` | 보관 파일을 만들고 목록을 조회합니다. `import-begin`, `import-chunk`, `import-commit`으로 가져오며 ZIP, HTML 및 Markdown은 512 KiB 단위로 내려받습니다. |
| `operations/get, events/since, transfers/release` | `operationId`로 결과를 확인하고 대용량 JSON은 조각을 결합해 UTF-8로 읽은 다음 전송을 해제합니다. 커서 이후의 이벤트를 조회하고 기록이 잘리면 새로 고칩니다. |

진행자 요청 크기가 Host의 2 MiB 제한에 가까워지면 먼저 토론 요청 원문을 요약으로 대체합니다. 필요한 경우 발언 요약과 핵심 사항을 사용하며 공개 발언 ID와 의제 결론은 유지합니다. 원문은 로컬에서 계속 볼 수 있습니다. 요약으로도 제한을 초과하면 요청을 보내기 전에 실행을 중단합니다.

<a id="contributing"></a>

## 기여 방법

이슈에 호스트 버전, 언어와 재현 절차를 적어 주세요. 변경 사항과 회귀 테스트를 한 가지 주제의 PR로 제출하고 위 검사를 실행하세요. 번역을 기여하려면 `src/shared/`의 번역 목록을 수정하고 작업 공간 및 채팅 제안을 확인한 다음 화면을 첨부해 주세요.

[이슈](https://github.com/mythezone/codexhost-ext-the-althing/issues) · [Pull requests](https://github.com/mythezone/codexhost-ext-the-althing/pulls)

<a id="contributors"></a>

## 기여자

유지 관리자 [@mythezone](https://github.com/mythezone) · [전체 기여자](https://github.com/mythezone/codexhost-ext-the-althing/graphs/contributors)

<a id="acknowledgements"></a>

## 감사의 글

CodexHost는 작업 공간, 에이전트 목록 및 위임 API를 제공합니다. Extensions Registry는 마켓플레이스 목록을 배포합니다. [CodexHost](https://github.com/BytePioneer-AI/codex-host) · [CodexHost Extensions Registry](https://github.com/BytePioneer-AI/codexhost-extensions-registry)

사용한 오픈 소스 프로젝트 [React](https://react.dev), [Marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify), [parse5](https://parse5.js.org), [Zod](https://zod.dev), [Lucide](https://lucide.dev), [esbuild](https://esbuild.github.io).

<a id="license"></a>

## 라이선스

MIT 라이선스로 배포됩니다. [MIT](../../LICENSE)
