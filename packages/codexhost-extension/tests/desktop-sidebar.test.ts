import test from "node:test";
import assert from "node:assert/strict";
import { Script } from "node:vm";
import { readFile } from "node:fs/promises";
import { dom, mockUI, eventually, query, fireEvent, wait } from "./ui-host";

function createHostDomMock(signal: AbortSignal) {
  const marked = new Map<Element, Set<string>>();
  return {
    mount: (
      e: Element,
      p: Element,
      key: "prepend" | "append" | "before" | "after" = "append",
    ) => p[key](e),
    mark: (target: Element, name: string) => {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const attr = `data-cx-the-althing-${name}`;
      target.setAttribute(attr, "");
      let set = marked.get(target);
      if (!set) {
        set = new Set();
        marked.set(target, set);
      }
      set.add(attr);
    },
    unmark: (target: Element, name: string) => {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const attr = `data-cx-the-althing-${name}`;
      target.removeAttribute(attr);
      marked.get(target)?.delete(attr);
    },
    reclaim: () => {
      for (const [el, attrs] of marked) {
        for (const attr of attrs) el.removeAttribute(attr);
      }
      marked.clear();
    },
  };
}
test("Desktop classic entry coexists with thread tree, tracks geometry, yields to navigation and cleans up", async (t) => {
  dom(t);
  const h = mockUI();
  const original = h.api.backend.invoke.bind(h.api.backend);
  const cards = (await original(
    "althing/topics/list",
  )) as import("../src/frontend/types").Card[];
  let items = cards.slice(0, 1),
    cursor = 0;
  const backend = {
    invoke: async (method: string, p: any) => {
      if (method === "althing/topics/list") return items;
      if (method === "althing/events/since")
        return {
          cursor,
          events: p.cursor < cursor ? [{}] : [],
          activeRunCount: 0,
        };
      return original(method, p);
    },
  };
  function update(next: typeof items) {
    items = next;
    cursor++;
    document.dispatchEvent(new Event("visibilitychange"));
  }
  document.body.innerHTML =
    '<aside><div data-app-action-sidebar-scroll><section><button data-app-action-sidebar-project-id="folder-1" data-app-action-sidebar-project-row data-app-action-sidebar-project-collapsed="false" data-app-action-sidebar-project-label="Study">Study</button><div data-codexhost-sidebar-tree-children><button>Existing tree</button></div><button data-app-action-sidebar-thread-row><span data-thread-title style="font-size: 12px">Thread</span></button></section><section id="empty"><button data-project-cwd="/empty">Empty</button></section></div></aside><nav data-app-navigation-rail><button data-sidebar-destination>Home</button></nav><main>Native chat</main>';
  const aside = document.querySelector("aside")!,
    foreign = document.querySelector("[data-codexhost-sidebar-tree-children]")!,
    before = foreign.outerHTML;
  let right = 260;
  aside.getBoundingClientRect = () =>
    ({ right, width: right, height: 700, top: 20 }) as DOMRect;
  let definition: any,
    defines = 0,
    tracked: (() => void) | undefined,
    subs = 0;
  const open: string[] = [];
  const code = await readFile(
    new URL("../dist/desktop/index.js", import.meta.url),
    "utf8",
  );
  new Script("(function(define){" + code + "\n})").runInThisContext()(
    (d: any) => {
      definition = d;
      defines++;
    },
  );
  assert.equal(defines, 1);
  const dispose = definition.activate({
    ...h.api,
    backend,
    assets: { readDataUrl: h.api.assets.readDataUrl },
    dom: createHostDomMock(h.api.signal),
    sidebar: {
      observeRows: (fn: Function) => {
        subs++;
        fn([
          {
            threadId: "thread1",
            isLocal: true,
            element: document.querySelector(
              "[data-app-action-sidebar-thread-row]",
            ),
          },
        ]);
        return () => subs--;
      },
    },
    navigate: {
      openThread: async (id: string) => {
        open.push(id);
      },
    },
    track: (f: () => void) => (tracked = f),
  });
  const owned = (k: string) =>
    document.querySelector<HTMLElement>('[data-althing-owned="' + k + '"]');
  try {
    const top = await eventually(() => owned("top"));
    assert.match(top.textContent!, /The Althing1/);
    assert.equal(top.parentElement!.firstElementChild, top);
    assert.equal(top.style.fontSize, "12px");
    assert.equal(owned("group")?.style.fontSize, "12px");
    assert.equal(document.querySelector("#empty [data-althing-owned]"), null);
    // Default visibility is now "always": top entry stays visible even with 0 active councils.
    update([{ ...cards[0], status: "completed", activeRunCount: 0 }]);
    await eventually(() => owned("top")?.querySelector("small")?.hidden && owned("group"));
    // Legacy sidebarAlthingVisibility: "active" upgrades to always-visible; "hidden" still hides.
    for (const cb of h.listeners) cb({ sidebarAlthingVisibility: "active" });
    await eventually(() => owned("top"));
    for (const cb of h.listeners) cb({ sidebarAlthingVisibility: "hidden" });
    await eventually(() => !owned("top"));
    // Explicit sidebarEntryVisibility controls always / active / hidden.
    for (const cb of h.listeners) cb({ sidebarEntryVisibility: "active" });
    await eventually(() => !owned("top") && owned("group"));
    update([{ ...cards[0], status: "in_progress", activeRunCount: 0 }]);
    await eventually(() => owned("top"));
    for (const cb of h.listeners) cb({ sidebarEntryVisibility: "always" });
    update([]);
    await eventually(() => !owned("group") && owned("top"));
    for (const cb of h.listeners) cb({ sidebarEntryVisibility: "hidden" });
    update([{ ...cards[0], status: "in_progress", activeRunCount: 0 }]);
    await eventually(() => !owned("top") && owned("group"));
    for (const cb of h.listeners) cb({});
    await eventually(() => owned("top"));
    update(cards.slice(0, 1));
    const composer = document.createElement("form");
    composer.setAttribute("data-codex-composer-root", "");
    composer.innerHTML = "<textarea></textarea>";
    document.body.append(composer);
    const prompt = composer.querySelector("textarea")!;
    prompt.value = "Desktop meeting /althing";
    fireEvent.input(prompt);
    const hint = () =>
      document.querySelector("[data-althing-command]")?.textContent;
    assert.equal(composer.querySelector("[data-althing-command]"), null);
    for (const [language, title, command] of [
      ["zh-CN", "议事厅", "进入议事厅模式"],
      ["zh-HK", "議事廳", "進入議事廳模式"],
      ["ja-JP", "評議会", "評議会モードを開く"],
      ["ko-KR", "의회", "의회 모드 열기"],
      ["en", "The Althing", "Enter Althing Mode"],
    ]) {
      for (const cb of h.languages) cb(language);
      await eventually(
        () =>
          owned("top")?.textContent?.startsWith(title) &&
          hint()?.endsWith(command),
      );
    }
    for (const cb of h.listeners) cb({ language: "ja" });
    await eventually(
      () =>
        hint()?.endsWith("評議会モードを開く") &&
        owned("group-header")?.textContent?.includes("評議会"),
    );
    for (const cb of h.listeners) cb({ language: "auto" });
    await eventually(() => hint()?.endsWith("Enter Althing Mode"));
    fireEvent.keyDown(prompt, { key: "Enter" });
    const commandOverlay = await eventually(() => owned("overlay"));
    const commandUi = await eventually(() => query(commandOverlay));
    await eventually(() =>
      commandUi.getByRole("heading", {
        name: "Convene a council",
        level: 1,
      }),
    );
    assert.equal(
      (commandUi.getByLabelText("Title") as HTMLTextAreaElement).value,
      "Desktop meeting",
    );
    fireEvent.click(
      await eventually(() =>
        commandUi.getByRole("button", { name: "One-Click Convene" }),
      ),
    );
    await eventually(() =>
      commandUi.getByRole("heading", {
        name: "Desktop meeting",
        level: 1,
      }),
    );
    fireEvent.click(document.querySelector("[data-sidebar-destination]")!);
    await eventually(() => !owned("overlay"));
    composer.remove();
    fireEvent.click(await eventually(() => owned("group-header")));
    await eventually(() => owned("topic"));
    assert.equal(
      localStorage.getItem("the-althing.project./projects/study"),
      "open",
    );
    assert.equal(foreign.outerHTML, before);
    for (const cb of h.listeners) cb({ showProjectAlthingItems: false });
    await eventually(() => !owned("group"));
    for (const cb of h.listeners) cb({ showProjectAlthingItems: true });
    fireEvent.click(await eventually(() => owned("new")));
    let overlay = await eventually(() => owned("overlay"));
    const ui = await eventually(() => query(overlay));
    assert.equal(
      (
        (await eventually(() =>
          ui.getByLabelText("Project workspace"),
        )) as HTMLInputElement
      ).value,
      "/projects/study",
    );
    assert.equal(overlay.style.left, "260px");
    right = 305;
    window.dispatchEvent(new Event("resize"));
    assert.equal(overlay.style.left, "305px");
    fireEvent.click(document.querySelector("[data-sidebar-destination]")!);
    await eventually(() => !owned("overlay"));
    for (const attribute of [
      "data-codexhost-settings-trigger",
      "data-codexhost-settings-shell",
    ]) {
      const settings = document.createElement("div");
      settings.setAttribute(attribute, "");
      document.body.append(settings);
      const button = document.createElement("button");
      settings.attachShadow({ mode: "open" }).append(button);
      fireEvent.click(top);
      await eventually(() => owned("overlay"));
      fireEvent.click(button, { composed: true });
      await eventually(() => !owned("overlay"));
      settings.remove();
    }
    const oldSection = document.querySelector(
      "[data-app-action-sidebar-scroll] section",
    )!;
    const section = document.createElement("section");
    section.setAttribute("data-app-action-sidebar-project-collapsed", "false");
    section.append(
      foreign,
      oldSection.querySelector("[data-app-action-sidebar-thread-row]")!,
    );
    oldSection.replaceWith(section);
    await eventually(
      () => owned("group")?.parentElement === section && owned("topic"),
    );
    assert.equal(
      section.querySelectorAll('[data-althing-owned="group"]').length,
      1,
    );
    fireEvent.click(owned("topic")!);
    overlay = await eventually(() => owned("overlay"));
    fireEvent.click(
      await eventually(() =>
        query(overlay).getByRole("button", { name: "Open Thread" }),
      ),
    );
    await eventually(() => open[0] === "thread1");
    assert.equal(owned("overlay"), null);
    fireEvent.click(top);
    await eventually(() => owned("overlay"));
    fireEvent.click(
      document.querySelector("[data-app-action-sidebar-thread-row]")!,
    );
    await eventually(() => !owned("overlay"));
    fireEvent.click(top);
    const opened = await eventually(() => owned("overlay"));
    fireEvent.click(
      await eventually(() =>
        query(opened).getByRole("button", { name: "Back to chat" }),
      ),
    );
    assert.equal(owned("overlay"), null);
  } finally {
    dispose();
    tracked?.();
  }
  await wait(25);
  assert.equal(subs + h.listeners.size, 0);
  assert.equal(document.querySelector("[data-althing-owned]"), null);
  assert.equal(foreign.outerHTML, before);
});

test("Embedded Codex Desktop (26.1120): top entry sits below New chat & Bot above Pinned, projects match collapsed/flex headers, and ProseMirror /althing beats host keydown", async (t) => {
  dom(t);
  document.documentElement.lang = "zh-CN";
  const h = mockUI();
  const original = h.api.backend.invoke.bind(h.api.backend);
  const baseCards = (await original(
    "althing/topics/list",
  )) as import("../src/frontend/types").Card[];
  const items: typeof baseCards = [
    {
      ...baseCards[0],
      id: "council-althing",
      title: "Althing Plugin Arch",
      status: "completed",
      activeRunCount: 0,
      projectCwd: "/work/the-althing/packages",
      projectLabel: "packages",
    },
    {
      ...baseCards[0],
      id: "council-study",
      title: "Collapsed Study Council",
      status: "draft",
      activeRunCount: 0,
      projectCwd: "/projects/study",
      projectLabel: "Study",
    },
  ];
  let lastConveneParams: any = null;
  const backend = {
    invoke: async (method: string, p: any) => {
      if (method === "althing/topics/list") return items;
      if (method === "althing/codexhost/projects") {
        return {
          projects: [
            { cwd: "/work/the-althing", name: "the-althing" },
            { cwd: "/projects/study", name: "Study" },
          ],
          total: 2,
          nextOffset: null,
        };
      }
      if (method === "althing/codexhost/threads") {
        return {
          threads: [
            {
              thread: "codex://threads/pinned-uuid-1",
              cwd: "/work/the-althing",
            },
            {
              threadId: "local:proj-uuid-2",
              cwd: "/work/the-althing",
            },
          ],
        };
      }
      if (method === "althing/council/convene") {
        lastConveneParams = p;
      }
      if (method === "althing/events/since")
        return { cursor: 0, events: [], activeRunCount: 0 };
      return original(method, p);
    },
  };

  // Simulate Codex Desktop 26.1120 Chinese sidebar DOM:
  // Top nav ("新聊天", "Bot", "技能") above scroll area, then "置顶" (Pinned),
  // then an expanded project with a horizontal flex header bar + SVG icon + "+" button,
  // then a collapsed project with [data-sidebar-cycle-item] + leading <svg> and no rows.
  document.body.innerHTML = `
    <aside>
      <div class="top-nav">
        <button id="nav-new" type="button"><svg></svg><span>新聊天</span></button>
        <button id="nav-bot" type="button" style="font-size: 14px; min-height: 32px; border-radius: 8px;"><svg></svg><span>Bot</span></button>
        <button id="nav-skills" type="button"><svg></svg><span>技能</span></button>
      </div>
      <div data-app-action-sidebar-scroll>
        <section id="pinned-sec">
          <div class="section-header">置顶</div>
          <div role="list">
            <div role="listitem">
              <div id="pinned-row" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:pinned-uuid-1">
                <span data-thread-title>Pinned thread</span>
              </div>
            </div>
          </div>
        </section>
        <section id="project-althing">
          <div id="althing-header-bar" style="display: flex; flex-direction: row;">
            <div id="althing-header" data-sidebar-cycle-item role="button" aria-expanded="true">
              <svg></svg><span>the-althing</span>
            </div>
            <button type="button" aria-label="New thread">+</button>
          </div>
          <div role="list">
            <div role="listitem">
              <div id="althing-row" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:proj-uuid-2">
                <span data-thread-title>Project thread</span>
              </div>
            </div>
          </div>
        </section>
        <section id="project-study">
          <div id="study-header" data-sidebar-cycle-item role="button" aria-expanded="false">
            <svg></svg><span>Study</span>
          </div>
        </section>
      </div>
    </aside>
    <main>
      <div data-above-composer-conversation-id="proj-uuid-2"></div>
      <div data-codex-composer-root>
        <div class="ProseMirror" contenteditable="true" role="textbox"><p><span contenteditable="false" class="pm-widget"></span></p></div>
        <button type="submit" aria-label="发送"></button>
      </div>
    </main>
  `;

  const code = await readFile(
    new URL("../dist/desktop/index.js", import.meta.url),
    "utf8",
  );
  let definition: any;
  new Script("(function(define){" + code + "\n})").runInThisContext()(
    (d: any) => {
      definition = d;
    },
  );
  const { locale, onLocaleChange, ...desktopApi } = h.api;
  const dispose = definition.activate({
    ...desktopApi,
    backend,
    assets: { readDataUrl: h.api.assets.readDataUrl },
    dom: createHostDomMock(h.api.signal),
    sidebar: {
      observeRows: (fn: Function) => {
        fn([
          {
            threadId: "pinned-uuid-1",
            isLocal: true,
            element: document.querySelector("#pinned-row"),
          },
          {
            threadId: "proj-uuid-2",
            isLocal: true,
            element: document.querySelector("#althing-row"),
          },
        ]);
        return () => {};
      },
    },
    navigate: { openThread: async () => {} },
    track: () => {},
  });

  const owned = (k: string) =>
    document.querySelector<HTMLElement>('[data-althing-owned="' + k + '"]');
  let hostDocumentKeydownSawSlash = false;
  const hostKeydownProbe = (e: KeyboardEvent) => {
    if (e.key === "Enter") hostDocumentKeydownSawSlash = true;
  };
  document.addEventListener("keydown", hostKeydownProbe, true);

  try {
    // 1. Top "议事厅" entry is visible by default (even with 0 active runs) and placed
    //    strictly AFTER "Bot" (below "新聊天" & "Bot") and ABOVE "置顶".
    const top = await eventually(() => owned("top"));
    assert.equal(top.textContent?.trim(), "议事厅");
    const navBot = document.querySelector("#nav-bot")!;
    const navSkills = document.querySelector("#nav-skills")!;
    assert.equal(navBot.nextElementSibling, top);
    assert.equal(top.nextElementSibling, navSkills);
    assert.equal(top.style.fontSize, "14px");

    // 2. Pinned section NEVER receives a project council group.
    assert.equal(
      document.querySelector('#pinned-sec [data-althing-owned="group"]'),
      null,
    );

    // 3. Expanded project "the-althing" receives its subdirectory council (/work/the-althing/packages)
    //    mounted vertically AFTER its horizontal flex header bar (not crushed inside it).
    const althingGroup = await eventually(() =>
      document.querySelector<HTMLElement>(
        '#project-althing [data-althing-owned="group"]',
      ),
    );
    assert.equal(
      document.querySelector("#althing-header-bar")!.nextElementSibling,
      althingGroup,
    );
    assert.equal(
      althingGroup.querySelector(".althing-label")?.textContent,
      "议事厅",
    );
    assert.equal(
      althingGroup.querySelector(".althing-count")?.textContent,
      "1",
    );

    // 4. Collapsed project "Study" (leading <svg>, no rows) ALSO receives its council group!
    const studyGroup = await eventually(() =>
      document.querySelector<HTMLElement>(
        '#project-study [data-althing-owned="group"]',
      ),
    );
    assert.equal(
      document.querySelector("#study-header")!.nextElementSibling,
      studyGroup,
    );
    assert.equal(
      studyGroup.querySelector(".althing-label")?.textContent,
      "议事厅",
    );
    assert.equal(
      studyGroup.querySelector(".althing-count")?.textContent,
      "1",
    );

    // 5. Clicking top "议事厅" opens overlay & marks aria-current="page"; clicking "新聊天" or "Bot" yields.
    fireEvent.click(top);
    await eventually(() => owned("overlay"));
    assert.equal(top.getAttribute("aria-current"), "page");
    fireEvent.click(document.querySelector("#nav-bot")!);
    await eventually(() => !owned("overlay"));
    assert.equal(top.getAttribute("aria-current"), null);

    fireEvent.click(top);
    await eventually(() => owned("overlay"));
    fireEvent.click(document.querySelector("#nav-new")!);
    await eventually(() => !owned("overlay"));

    // 6. ProseMirror composer WITH internal contenteditable="false" widget supports
    //    writing the FULL topic first + trailing ／althing, floating command pill
    //    (outside [data-codex-composer-root]), intercepting Enter BEFORE CodexHost's
    //    document-capture keydown listener, entering Althing Mode with One-Click Convene
    //    and independent member configuration!
    const composer = document.querySelector("[data-codex-composer-root]")!;
    const pm = composer.querySelector<HTMLElement>(".ProseMirror")!;
    pm.innerHTML =
      '<p>嵌入桌面兼容测试 ／althing<span contenteditable="false"></span></p>';
    fireEvent.input(pm);
    const pill = await eventually(() =>
      document.querySelector<HTMLButtonElement>("[data-althing-command]"),
    );
    assert.equal(composer.querySelector("[data-althing-command]"), null);
    assert.match(pill.textContent!, /进入议事厅模式/);

    fireEvent.keyDown(pm, { key: "Enter" });
    assert.equal(hostDocumentKeydownSawSlash, false);
    const overlay = await eventually(() => owned("overlay"));
    const overlayUi = await eventually(() => query(overlay));
    await eventually(() =>
      overlayUi.getByRole("heading", {
        name: "开启议事厅会议",
        level: 1,
      }),
    );
    assert.equal(
      (overlayUi.getByLabelText("标题") as HTMLTextAreaElement).value,
      "嵌入桌面兼容测试",
    );
    assert.equal(pm.textContent?.trim(), "");
    // User can open independent member config right in Althing Mode or click One-Click Convene.
    fireEvent.click(overlayUi.getByRole("button", { name: "独立配置成员" }));
    await eventually(() => overlayUi.getByRole("button", { name: "+ 添加专家" }));
    fireEvent.click(overlayUi.getByRole("button", { name: "一键开启会议" }));
    await eventually(() =>
      overlayUi.getByRole("heading", {
        name: "嵌入桌面兼容测试",
        level: 1,
      }),
    );
    assert.equal(lastConveneParams?.cwd, "/work/the-althing");
  } finally {
    document.removeEventListener("keydown", hostKeydownProbe, true);
    dispose();
  }
});

test("Compact icon rail uses icon+badge only, swaps council main thread icon to Althing, folds sub-agent rows, and groups multiple project councils with default-collapsed sub-agents", async (t) => {
  dom(t);
  document.documentElement.lang = "zh-CN";
  const h = mockUI();
  const original = h.api.backend.invoke.bind(h.api.backend);
  const baseCards = (await original(
    "althing/topics/list",
  )) as import("../src/frontend/types").Card[];
  const items: typeof baseCards = [
    {
      ...baseCards[0],
      id: "council-1",
      title: "缓存架构评审",
      status: "in_progress",
      activeRunCount: 1,
      progress_pct: 50,
      projectCwd: "/projects/study",
      projectLabel: "Study",
      council_thread_id: "thr-main-1",
      sub_threads: [
        {
          threadId: "thr-sub-codex",
          label: "Codex · 系统架构师",
          harnessId: "codex",
          kind: "panelist",
          status: "running",
        },
        {
          threadId: "thr-sub-claude",
          label: "Claude Code · 红队质询",
          harnessId: "claude-code",
          kind: "panelist",
          status: "completed",
        },
      ],
    },
    {
      ...baseCards[0],
      id: "council-2",
      title: "移动端 API 方案",
      status: "completed",
      activeRunCount: 0,
      progress_pct: 100,
      projectCwd: "/projects/study",
      projectLabel: "Study",
      council_thread_id: "thr-main-2",
      sub_threads: [],
    },
  ];
  const backend = {
    invoke: async (method: string, p: any) => {
      if (method === "althing/topics/list") return items;
      if (method === "althing/codexhost/projects") {
        return {
          projects: [{ cwd: "/projects/study", name: "Study" }],
          total: 1,
          nextOffset: null,
        };
      }
      if (method === "althing/codexhost/threads") {
        return {
          threads: [
            { threadId: "thr-main-1", cwd: "/projects/study" },
            { threadId: "thr-sub-codex", cwd: "/projects/study" },
            { threadId: "thr-sub-claude", cwd: "/projects/study" },
            { threadId: "thr-ordinary", cwd: "/projects/study" },
          ],
        };
      }
      if (method === "althing/events/since")
        return { cursor: 0, events: [], activeRunCount: 1, runs: [] };
      return original(method, p);
    },
  };

  // Narrow icon rail (like Codex Desktop) + project sidebar containing main thread,
  // two ungrouped sub-agent rows, a native-tree child row, and an ordinary chat.
  document.body.innerHTML = `
    <nav data-app-navigation-rail style="width: 52px;">
      <div id="rail-col">
        <button id="rail-home" type="button" data-sidebar-destination="home" aria-label="Home"><svg></svg></button>
        <button id="rail-bot" type="button" data-sidebar-destination="automations" aria-label="Automations"><svg></svg></button>
        <button id="rail-mcp" type="button" data-sidebar-destination="mcp" aria-label="MCP"><svg></svg></button>
      </div>
    </nav>
    <aside>
      <div data-app-action-sidebar-scroll>
        <section id="proj-study">
          <div id="study-header" data-sidebar-cycle-item role="button" aria-expanded="true">
            <svg></svg><span>Study</span>
          </div>
          <div role="list">
            <div role="listitem" id="li-main">
              <div id="row-main" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-main-1">
                <span data-codexhost-sidebar-agent-icon="codex"><svg class="native-codex"></svg></span>
                <div data-thread-title-trigger><span data-thread-title>缓存架构评审</span></div>
              </div>
              <div data-codexhost-sidebar-tree-children>
                <div id="row-tree-child" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-sub-claude">
                  <span data-thread-title>Native Tree Child</span>
                </div>
              </div>
            </div>
            <div role="listitem" id="li-sub-codex">
              <div id="row-sub-codex" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-sub-codex">
                <span data-thread-title>Codex · 系统架构师</span>
              </div>
            </div>
            <div role="listitem" id="li-ordinary">
              <div id="row-ordinary" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-ordinary">
                <span data-thread-title>Ordinary Chat</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </aside>
  `;

  const openedThreads: string[] = [];
  const code = await readFile(
    new URL("../dist/desktop/index.js", import.meta.url),
    "utf8",
  );
  let definition: any;
  new Script("(function(define){" + code + "\n})").runInThisContext()(
    (d: any) => {
      definition = d;
    },
  );
  const { locale, onLocaleChange, ...desktopApi } = h.api;
  const dispose = definition.activate({
    ...desktopApi,
    backend,
    assets: { readDataUrl: h.api.assets.readDataUrl },
    dom: createHostDomMock(h.api.signal),
    sidebar: {
      observeRows: (fn: Function) => {
        fn([
          {
            threadId: "thr-main-1",
            isLocal: true,
            element: document.querySelector("#row-main"),
          },
          {
            threadId: "thr-sub-codex",
            isLocal: true,
            element: document.querySelector("#row-sub-codex"),
          },
          {
            threadId: "thr-sub-claude",
            isLocal: true,
            element: document.querySelector("#row-tree-child"),
          },
          {
            threadId: "thr-ordinary",
            isLocal: true,
            element: document.querySelector("#row-ordinary"),
          },
        ]);
        return () => {};
      },
    },
    navigate: {
      openThread: async (id: string) => {
        openedThreads.push(id);
      },
    },
    track: () => {},
  });

  try {
    // 1. Compact icon-only rail button mounted right after Automations with badge = 1.
    const top = await eventually(() =>
      document.querySelector<HTMLElement>('[data-althing-owned="top"]'),
    );
    assert.equal(top.dataset.althingCompact, "true");
    assert.equal(document.querySelector("#rail-bot")!.nextElementSibling, top);
    assert.equal(top.querySelector("small")?.textContent, "1");
    assert.equal(top.getAttribute("aria-label"), "议事厅 (1)");

    // 2. Main council thread keeps native agent-icon span intact and marks the row with host-managed attribute.
    const rowMain = document.querySelector<HTMLElement>("#row-main")!;
    assert.equal(rowMain.hasAttribute("data-cx-the-althing-main-thread"), true);
    assert.equal(rowMain.querySelector('[data-althing-owned="thread-icon"]'), null);
    const nativeAgentIcon = rowMain.querySelector("[data-codexhost-sidebar-agent-icon]")!;
    assert.ok(nativeAgentIcon);
    assert.equal(
      nativeAgentIcon.nextElementSibling,
      rowMain.querySelector("[data-thread-title-trigger]"),
    );

    // 3. Top-level sub-agent row is folded; native-tree child & ordinary chat stay untouched.
    assert.equal(
      document
        .querySelector<HTMLElement>("#li-sub-codex")!
        .hasAttribute("data-cx-the-althing-folded-subthread"),
      true,
    );
    assert.equal(
      document
        .querySelector<HTMLElement>("#row-tree-child")!
        .hasAttribute("data-cx-the-althing-folded-subthread"),
      false,
    );
    assert.equal(
      document
        .querySelector<HTMLElement>("#li-ordinary")!
        .hasAttribute("data-cx-the-althing-folded-subthread"),
      false,
    );

    // 4. Both councils under Study fold into ONE project Althing group (default collapsed, count = 2).
    const group = await eventually(() =>
      document.querySelector<HTMLElement>(
        '#proj-study [data-althing-owned="group"]',
      ),
    );
    assert.equal(
      document.querySelectorAll('#proj-study [data-althing-owned="group"]').length,
      1,
    );
    assert.equal(group.querySelector(".althing-count")?.textContent, "2");
    assert.equal(group.querySelector(".althing-count")?.getAttribute("data-active"), "true");
    assert.equal(group.querySelector('[data-althing-owned="topic"]'), null);

    // Expand project group -> see 2 councils, sub-agents default collapsed!
    fireEvent.click(group.querySelector('[data-althing-owned="group-header"]')!);
    await eventually(
      () => group.querySelectorAll('[data-althing-owned="topic"]').length === 2,
    );
    assert.equal(group.querySelector('[data-althing-owned="sub-list"]'), null);
    const subToggle = group.querySelector<HTMLButtonElement>(
      '[data-althing-owned="sub-toggle"]',
    )!;
    assert.equal(subToggle.getAttribute("aria-expanded"), "false");
    assert.match(subToggle.textContent!, /2/);

    // Expand sub-agents -> click child expert -> opens sub-agent thread directly!
    fireEvent.click(subToggle);
    const subButtons = await eventually(() => {
      const list = group.querySelectorAll<HTMLButtonElement>(
        '[data-althing-owned="sub-thread"]',
      );
      return list.length === 2 ? list : null;
    });
    assert.match(subButtons[0].textContent!, /Codex · 系统架构师/);
    fireEvent.click(subButtons[0]);
    await eventually(() => openedThreads[0] === "thr-sub-codex");
  } finally {
    dispose();
  }

  // Dispose cleans up all main-thread & folded-subthread markers cleanly.
  assert.equal(
    document
      .querySelector<HTMLElement>("#row-main")!
      .hasAttribute("data-cx-the-althing-main-thread"),
    false,
  );
  assert.equal(
    document.querySelector('[data-althing-owned="thread-icon"]'),
    null,
  );
  assert.equal(
    document
      .querySelector<HTMLElement>("#li-sub-codex")!
      .hasAttribute("data-cx-the-althing-folded-subthread"),
    false,
  );
});

test("v1.7.1 Desktop: marks council sub-agents read by default and restores unnamed codex sub-thread titles via CSS attributes without mutating Host DOM", async (t) => {
  dom(t);
  document.documentElement.lang = "zh-CN";
  const h = mockUI();
  const original = h.api.backend.invoke.bind(h.api.backend);
  const baseCards = (await original(
    "althing/topics/list",
  )) as import("../src/frontend/types").Card[];
  const items: typeof baseCards = [
    {
      ...baseCards[0],
      id: "council-data",
      title: "数据收集架构评审",
      status: "completed",
      activeRunCount: 0,
      progress_pct: 100,
      projectCwd: "/projects/study",
      projectLabel: "Study",
      council_thread_id: "thr-main-data",
      sub_threads: [],
    },
  ];
  const titleRequests: string[][] = [];
  const markedRead: string[] = [];
  const backend = {
    invoke: async (method: string, p: any) => {
      if (method === "althing/topics/list") return items;
      if (method === "althing/codexhost/projects") {
        return {
          projects: [{ cwd: "/projects/study", name: "Study" }],
          total: 1,
          nextOffset: null,
        };
      }
      if (method === "althing/codexhost/threads") {
        return {
          threads: [{ threadId: "thr-main-data", cwd: "/projects/study" }],
        };
      }
      if (method === "althing/codexhost/thread-titles") {
        titleRequests.push(p.threadIds);
        return {
          titles: {
            "thr-codex-unnamed-1": "Codex (替补 CodeBuddy) · A4.3 法务红队评审",
            "thr-codex-placeholder-2": "Codex · 数据合规专家",
          },
        };
      }
      if (method === "althing/events/since")
        return { cursor: 0, events: [], activeRunCount: 0, runs: [] };
      return original(method, p);
    },
  };

  document.body.innerHTML = `
    <aside>
      <div data-app-action-sidebar-scroll>
        <section id="proj-study">
          <div id="study-header" data-sidebar-cycle-item role="button" aria-expanded="true">
            <svg></svg><span>Study</span>
          </div>
          <div role="list">
            <div role="listitem" id="li-main">
              <div id="row-main" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-main-data">
                <span data-codexhost-sidebar-agent-icon="codex"><svg></svg></span>
                <div data-thread-title-trigger><span data-thread-title>数据收集架构评审</span></div>
              </div>
              <div data-codexhost-sidebar-tree-children>
                <div id="row-unnamed-1" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-codex-unnamed-1">
                  <span data-codexhost-sidebar-agent-icon="codex"><svg></svg></span>
                  <span id="title-unnamed-1" data-thread-title></span>
                  <span data-unread="true"></span>
                </div>
                <div id="row-unnamed-2" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-codex-placeholder-2">
                  <span data-codexhost-sidebar-agent-icon="codex"><svg></svg></span>
                  <span id="title-unnamed-2" data-thread-title>Untitled</span>
                </div>
                <div id="row-named" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-named-3">
                  <span id="title-named" data-thread-title>Grok · 竞品分析</span>
                </div>
              </div>
            </div>
            <div role="listitem">
              <div id="row-other" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-unrelated">
                <span id="title-other" data-thread-title></span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </aside>
  `;

  const code = await readFile(
    new URL("../dist/desktop/index.js", import.meta.url),
    "utf8",
  );
  let definition: any;
  new Script("(function(define){" + code + "\n})").runInThisContext()(
    (d: any) => {
      definition = d;
    },
  );
  const { locale, onLocaleChange, ...desktopApi } = h.api;
  const dispose = definition.activate({
    ...desktopApi,
    backend,
    assets: { readDataUrl: h.api.assets.readDataUrl },
    dom: createHostDomMock(h.api.signal),
    sidebar: {
      observeRows: (fn: Function) => {
        fn([
          { threadId: "thr-main-data", isLocal: true, element: document.querySelector("#row-main") },
          { threadId: "thr-codex-unnamed-1", isLocal: true, element: document.querySelector("#row-unnamed-1") },
          { threadId: "thr-codex-placeholder-2", isLocal: true, element: document.querySelector("#row-unnamed-2") },
          { threadId: "thr-named-3", isLocal: true, element: document.querySelector("#row-named") },
          { threadId: "thr-unrelated", isLocal: true, element: document.querySelector("#row-other") },
        ]);
        return () => {};
      },
    },
    threads: {
      markRead: (id: string) => {
        markedRead.push(id);
      },
    },
    navigate: { openThread: async () => {} },
    track: () => {},
  });

  try {
    const title1 = document.querySelector<HTMLElement>("#title-unnamed-1")!;
    const title2 = document.querySelector<HTMLElement>("#title-unnamed-2")!;
    const titleNamed = document.querySelector<HTMLElement>("#title-named")!;
    const titleOther = document.querySelector<HTMLElement>("#title-other")!;

    // 1. All 3 council sub-agent rows (even historical ones not in sub_threads) are marked read by default.
    await eventually(
      () =>
        document
          .querySelector<HTMLElement>("#row-unnamed-1")
          ?.hasAttribute("data-cx-the-althing-council-subthread") &&
        document
          .querySelector<HTMLElement>("#row-named")
          ?.hasAttribute("data-cx-the-althing-council-subthread"),
    );
    assert.equal(
      document
        .querySelector<HTMLElement>("#row-other")!
        .hasAttribute("data-cx-the-althing-council-subthread"),
      false,
    );
    assert.deepEqual(markedRead.sort(), [
      "thr-codex-placeholder-2",
      "thr-codex-unnamed-1",
      "thr-named-3",
    ]);

    // 2. Batched RPC resolves exact titles from thread/read and applies them via host-managed markers + fallback title attribute ONLY (zero child mutation!).
    await eventually(
      () =>
        title1.dataset.althingFallbackTitle ===
          "Codex (替补 CodeBuddy) · A4.3 法务红队评审" &&
        title2.dataset.althingFallbackTitle === "Codex · 数据合规专家",
    );
    assert.equal(title1.hasAttribute("data-cx-the-althing-empty-title"), true);
    assert.equal(
      title1.hasAttribute("data-cx-the-althing-placeholder-title"),
      false,
    );
    assert.equal(
      title2.hasAttribute("data-cx-the-althing-placeholder-title"),
      true,
    );
    assert.equal(title2.hasAttribute("data-cx-the-althing-empty-title"), false);
    assert.equal(title1.textContent, "");
    assert.equal(title2.textContent, "Untitled");
    assert.equal(titleNamed.dataset.althingFallbackTitle, undefined);
    assert.equal(titleOther.dataset.althingFallbackTitle, undefined);
    assert.ok(titleRequests.length >= 1);
  } finally {
    dispose();
  }

  // 3. Cleanup removes all subthread & fallback title attributes cleanly.
  assert.equal(
    document
      .querySelector<HTMLElement>("#row-unnamed-1")!
      .hasAttribute("data-cx-the-althing-council-subthread"),
    false,
  );
  assert.equal(
    document.querySelector<HTMLElement>("#title-unnamed-1")!.dataset
      .althingFallbackTitle,
    undefined,
  );
  assert.equal(
    document
      .querySelector<HTMLElement>("#title-unnamed-1")!
      .hasAttribute("data-cx-the-althing-empty-title"),
    false,
  );
});

test("Coexists with codexhost agent-icon and sidebar-thread-tree toggle invariants with zero DOM ping-pong, handles fallback handoff, and aborts safely", async (t) => {
  dom(t);
  const h = mockUI();
  const original = h.api.backend.invoke.bind(h.api.backend);
  const baseCards = (await original(
    "althing/topics/list",
  )) as import("../src/frontend/types").Card[];
  const items: typeof baseCards = [
    {
      ...baseCards[0],
      id: "council-pingpong-1",
      title: "PingPong Check 1",
      status: "in_progress",
      activeRunCount: 1,
      projectCwd: "/projects/study",
      projectLabel: "Study",
      council_thread_id: "thr-pp-1",
      sub_threads: [],
    },
    {
      ...baseCards[0],
      id: "council-pingpong-2",
      title: "PingPong Check 2",
      status: "in_progress",
      activeRunCount: 0,
      projectCwd: "/projects/study",
      projectLabel: "Study",
      council_thread_id: "thr-pp-2",
      sub_threads: [],
    },
  ];
  const backend = {
    invoke: async (method: string, p: any) => {
      if (method === "althing/topics/list") return items;
      if (method === "althing/codexhost/projects") {
        return {
          projects: [{ cwd: "/projects/study", name: "Study" }],
          total: 1,
          nextOffset: null,
        };
      }
      if (method === "althing/codexhost/threads") {
        return {
          threads: [
            { threadId: "thr-pp-1", cwd: "/projects/study" },
            { threadId: "thr-pp-2", cwd: "/projects/study" },
          ],
        };
      }
      if (method === "althing/events/since")
        return { cursor: 0, events: [], activeRunCount: 1, runs: [] };
      return original(method, p);
    },
  };

  document.body.innerHTML = `
    <aside>
      <div data-app-action-sidebar-scroll>
        <section id="proj-study">
          <div id="study-header" data-sidebar-cycle-item role="button" aria-expanded="true"><span>Study</span></div>
          <div role="list">
            <div role="listitem">
              <div id="row-pp-1" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-pp-1">
                <button type="button" id="toggle-1" class="cxh-tree-toggle" data-codexhost-sidebar-tree-toggle="thr-pp-1"></button>
                <span id="agent-1" data-codexhost-sidebar-agent-icon="codex"><svg></svg></span>
                <div id="trigger-1" data-thread-title-trigger><span data-thread-title>PingPong Check 1</span></div>
              </div>
            </div>
            <div role="listitem">
              <div id="row-pp-2" data-app-action-sidebar-thread-row data-app-action-sidebar-thread-id="local:thr-pp-2" style="display: flex">
                <div id="trigger-2" data-thread-title-trigger><span data-thread-title>PingPong Check 2</span></div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </aside>
  `;

  const row1 = document.querySelector<HTMLElement>("#row-pp-1")!;
  const row2 = document.querySelector<HTMLElement>("#row-pp-2")!;
  const toggle1 = document.querySelector<HTMLElement>("#toggle-1")!;
  let agent1 = document.querySelector<HTMLElement>("#agent-1")!;
  const trigger1 = document.querySelector<HTMLElement>("#trigger-1")!;
  const trigger2 = document.querySelector<HTMLElement>("#trigger-2")!;

  let agentIconRebuilds = 0;
  let toggleMoves = 0;

  // Simulate codexhost renderer-sidebar-agent-icons + sidebar-thread-tree invariants concurrently.
  const hostInvariantObserver = new MutationObserver(() => {
    const icons = [...row1.querySelectorAll<HTMLElement>("[data-codexhost-sidebar-agent-icon]")];
    if (icons.length !== 1 || icons[0].nextElementSibling !== trigger1) {
      agentIconRebuilds++;
      for (const i of icons) i.remove();
      const next = document.createElement("span");
      next.id = "agent-1";
      next.setAttribute("data-codexhost-sidebar-agent-icon", "codex");
      next.innerHTML = "<svg></svg>";
      trigger1.before(next);
      agent1 = next;
    }
    if (agent1.previousElementSibling !== toggle1) {
      toggleMoves++;
      agent1.before(toggle1);
    }
  });
  hostInvariantObserver.observe(row1, { childList: true, subtree: true });

  const domMock = createHostDomMock(h.api.signal);
  const code = await readFile(
    new URL("../dist/desktop/index.js", import.meta.url),
    "utf8",
  );
  let definition: any;
  new Script("(function(define){" + code + "\n})").runInThisContext()(
    (d: any) => {
      definition = d;
    },
  );
  const { locale, onLocaleChange, ...desktopApi } = h.api;
  const dispose = definition.activate({
    ...desktopApi,
    backend,
    assets: { readDataUrl: h.api.assets.readDataUrl },
    dom: domMock,
    sidebar: {
      observeRows: (fn: Function) => {
        fn([
          { threadId: "thr-pp-1", isLocal: true, element: row1 },
          { threadId: "thr-pp-2", isLocal: true, element: row2 },
        ]);
        return () => {};
      },
    },
    navigate: { openThread: async () => {} },
    track: () => {},
  });

  try {
    // Wait for initial mount & fallback on row2.
    await eventually(
      () =>
        row1.hasAttribute("data-cx-the-althing-main-thread") &&
        row2.hasAttribute("data-cx-the-althing-main-thread") &&
        row2.querySelector('[data-althing-owned="thread-icon"]') !== null,
    );
    await wait(60);

    // Zero ping-pong on row1!
    assert.equal(agentIconRebuilds, 0);
    assert.equal(toggleMoves, 0);
    assert.equal(toggle1.nextElementSibling, agent1);
    assert.equal(agent1.nextElementSibling, trigger1);
    assert.equal(row1.querySelector('[data-althing-owned="thread-icon"]'), null);

    // Fallback on row2 sits before trigger2 until codexhost inserts [data-codexhost-sidebar-agent-icon].
    assert.equal(
      row2.querySelector('[data-althing-owned="thread-icon"]')?.nextElementSibling,
      trigger2,
    );
    const agent2 = document.createElement("span");
    agent2.setAttribute("data-codexhost-sidebar-agent-icon", "codex");
    agent2.innerHTML = "<svg></svg>";
    trigger2.before(agent2);

    // Once codexhost mounts agent2, the-althing removes fallback badge cleanly with zero loop.
    await eventually(
      () => row2.querySelector('[data-althing-owned="thread-icon"]') === null,
    );
    await wait(60);
    assert.equal(agent2.nextElementSibling, trigger2);
    assert.equal(agentIconRebuilds, 0);
    assert.equal(toggleMoves, 0);
  } finally {
    hostInvariantObserver.disconnect();
    // Aborting api.signal before dispose() must NOT throw AbortError from unmark().
    h.controller.abort();
    assert.doesNotThrow(() => dispose());
    domMock.reclaim();
  }
  assert.equal(row1.hasAttribute("data-cx-the-althing-main-thread"), false);
  assert.equal(row2.hasAttribute("data-cx-the-althing-main-thread"), false);
});
