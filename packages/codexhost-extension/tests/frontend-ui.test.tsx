import { councilFixture, contribution, dispatch, fixture } from "./helpers";
import { hydrate, topicSummary } from "../src/backend/domain/council";
import { mockHost } from "./mock-host";
import { RpcClient } from "../src/frontend/rpc-client";
import test from "node:test";
import assert from "node:assert/strict";
import {
  dom,
  mockUI,
  eventually,
  query,
  fireEvent,
  within,
  wait,
} from "./ui-host";
import type { HostApi } from "../src/frontend/host";
async function mount(root: HTMLElement, api: HostApi) {
  const module = await import(
    new URL("../dist/page/index.mjs", import.meta.url).href
  );
  return module.mount(root, api) as Promise<() => void>;
}
test("Hub filters projects, scopes themes, and follows Host locale without changing navigation", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("section");
  document.body.append(root);
  document.documentElement.dataset.theme = "host";
  const original = locationHref();
  const dispose = await mount(root, h.api);
  try {
    const ui = await eventually(() => query(root));
    await eventually(() => ui.getByText("Another project"));
    fireEvent.change(ui.getByLabelText("Project filter"), {
      target: { value: "/projects/study" },
    });
    await eventually(() => !ui.queryByText("Another project"));
    assert.ok(ui.getByText("Research council"));
    fireEvent.change(ui.getByLabelText("Search councils"), {
      target: { value: "nonesuch" },
    });
    await eventually(() => ui.getByText("No councils match this view."));
    for (const fn of h.schemes) fn("dark");
    const container =
      root.firstElementChild!.shadowRoot!.querySelector(".althing-ext-root")!;
    await eventually(
      () => container.getAttribute("data-theme") === "obsidian-night",
    );
    fireEvent.change(ui.getByLabelText("Theme"), {
      target: { value: "cool-slate" },
    });
    await eventually(
      () => container.getAttribute("data-theme") === "cool-slate",
    );
    for (const fn of h.languages) fn("zh-CN");
    await eventually(() => ui.getByRole("button", { name: "新建议题" }));
    assert.equal(document.documentElement.dataset.theme, "host");
    assert.equal(original, locationHref());
  } finally {
    dispose();
  }
  assert.equal(h.languages.size + h.schemes.size + h.listeners.size, 0);
  assert.equal(root.children.length, 0);
});
function locationHref() {
  return window.location.href;
}
test("New Council modal supports 1-click smart convene and full manual customization", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const dispose = await mount(root, h.api);
  try {
    const ui = await eventually(() => query(root));
    // Hub inline quick-convene bar launches directly into live Kickoff card
    fireEvent.change(
      await eventually(() => ui.getByLabelText("Quick convene topic")),
      { target: { value: "Instant hub question" } },
    );
    fireEvent.click(ui.getByRole("button", { name: "Convene" }));
    await eventually(() =>
      ui.getByRole("heading", { name: "Instant hub question", level: 1 }),
    );
    assert.ok(ui.getByRole("heading", { name: "Convening council…" }));
    fireEvent.click(
      await eventually(() =>
        ui.getByRole("button", { name: "Pause auto-dispatch" }),
      ),
    );
    await eventually(() =>
      h.calls.some(
        (x) => x.method === "council/set-auto-dispatch" && x.p.enabled === false,
      ),
    );
    fireEvent.click(ui.getByRole("button", { name: "Councils" }));

    // 1-screen Quick Convene modal with expanded manual customization
    fireEvent.click(
      await eventually(() => ui.getByRole("button", { name: "New Council" })),
    );
    const wizard = within(await eventually(() => ui.getByRole("dialog")));
    const field = async (label: string, value: string) =>
      fireEvent.change(await eventually(() => wizard.getByLabelText(label)), {
        target: { value },
      });
    await eventually(() => wizard.getByText("Smart panel allocation"));
    await field("Title", "Methods review");
    fireEvent.click(
      wizard.getByText("Customize seats, protocol & agendas"),
    );
    await field("Project workspace", "/projects/study");
    assert.equal(
      (wizard.getByLabelText("Discussion protocol") as HTMLSelectElement).value,
      "rapid-panel",
    );
    // Wait for smart defaults to populate seats, then customize seat 1 and moderator
    await eventually(() => wizard.getAllByLabelText("Harness").length >= 1);
    const initialSeats = wizard.queryAllByRole("button", {
      name: "Remove expert",
    }).length;
    for (let remaining = initialSeats; remaining > 1; remaining--) {
      fireEvent.click(
        wizard.getAllByRole("button", { name: "Remove expert" })[
          remaining - 1
        ],
      );
      await eventually(
        () =>
          wizard.queryAllByRole("button", { name: "Remove expert" }).length ===
          remaining - 1,
      );
    }
    await field("Display name", "Reviewer");
    await field("Role preset", "General review");
    assert.equal(
      (wizard.getByLabelText("Research role") as HTMLInputElement).value,
      "General review",
    );
    await field("Research role", "Analyst");
    await eventually(() => wizard.getByRole("option", { name: /^Codex · / }));
    assert.ok(
      (
        wizard.getByRole("option", {
          name: /missing · Login required/,
        }) as HTMLOptionElement
      ).disabled,
    );
    await field("Harness", "codex");
    await eventually(() => wizard.getByRole("option", { name: /Fast/ }));
    await field("Model", "lite");
    assert.equal(
      (wizard.getByLabelText("Thinking level") as HTMLSelectElement).value,
      "low",
    );
    assert.ok(!wizard.queryByRole("option", { name: "High" }));
    await field("Model", "sol~fast");
    await field("Thinking level", "high");
    await eventually(() => !wizard.queryByRole("option", { name: "low" }));
    fireEvent.click(wizard.getByLabelText("Configure moderator"));
    const chair = await eventually(
      () => wizard.getAllByLabelText("Harness")[1],
    );
    fireEvent.change(chair, { target: { value: "other" } });
    fireEvent.click(
      wizard.getByLabelText(
        "Ask the moderator to propose agendas and sub-agendas",
      ),
    );
    fireEvent.click(
      await eventually(() => wizard.getByText("Add agenda", { exact: false })),
    );
    await field("Agenda title", "Method");
    fireEvent.click(wizard.getByText("Add sub-agenda", { exact: false }));
    await field("Sub-agenda title", "Evidence");
    await field("Execution", "sequential");
    fireEvent.click(wizard.getByRole("button", { name: "Create council" }));
    const data = (
      await eventually(() =>
        h.calls.find(
          (x) =>
            x.method === "council/convene" && x.p.prompt === "Methods review",
        ),
      )
    ).p;
    assert.equal(data.cwd, "/projects/study");
    assert.equal(data.host.moderator_config.harnessId, "other");
    assert.deepEqual(
      data.host.panelist_threads[data.panelists[0].id],
      { harnessId: "codex", model: { id: "sol~fast" }, thinking: "high" },
    );
    assert.equal(data.panelists[0].reasoning_effort, "High");
    assert.equal(data.panelists[0].role, "Analyst");
    assert.equal(data.agendas[0].sub_agendas[0].execution_mode, "sequential");
    await eventually(() =>
      ui.getByRole("heading", { name: "Methods review", level: 1 }),
    );
  } finally {
    dispose();
  }
});
test("reading overview, dispatch, run controls, report sandbox, archive import and export", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const dispose = await mount(root, h.api);
  try {
    const ui = await eventually(() => query(root));
    const input = await eventually(() => ui.getByLabelText("Archive file"));
    fireEvent.change(input, {
      target: { files: [new File(["abc"], "archive.zip")] },
    });
    await eventually(() =>
      h.calls.some((x) => x.method === "archives/import-commit"),
    );
    await eventually(() => ui.getByRole("heading", { name: "Council brief" }));
    assert.equal(ui.queryByRole("button", { name: "Venue view" }), null);
    fireEvent.click(
      await eventually(() =>
        root.firstElementChild?.shadowRoot?.querySelector(".agenda-link"),
      ),
    );
    fireEvent.click(
      await eventually(() =>
        ui.getByRole("button", { name: "Dispatch round" }),
      ),
    );
    const dialog = within(await eventually(() => ui.getByRole("dialog")));
    fireEvent.change(dialog.getByLabelText("Round type"), {
      target: { value: "critique" },
    });
    assert.match(
      (dialog.getByLabelText("Public prompt") as HTMLTextAreaElement).value,
      /strongest supported/,
    );
    fireEvent.change(dialog.getByLabelText("Public prompt"), {
      target: { value: "Evaluate the evidence." },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Send round" }));
    const sent = (
      await eventually(() =>
        h.calls.find((c) => c.method === "council/dispatch-round"),
      )
    ).p;
    assert.equal(sent.prompt_full, "Evaluate the evidence.");
    assert.equal(sent.round_type, "critique");
    assert.deepEqual(sent.target_panelist_ids, ["p1", "p2"]);
    await eventually(() => !ui.queryByRole("dialog"));
    fireEvent.click(
      await eventually(() => {
        const b = ui.getByRole("button", {
          name: "Cancel",
        }) as HTMLButtonElement;
        return b.disabled ? null : b;
      }),
    );
    fireEvent.click(
      await eventually(() => ui.getByRole("button", { name: "Retry" })),
    );
    await eventually(() =>
      h.calls.some((c) => c.method === "council/retry-run"),
    );
    fireEvent.click(ui.getByRole("button", { name: "Open Thread" }));
    assert.equal(
      (
        (await eventually(() =>
          ui.getByLabelText("Thread link"),
        )) as HTMLInputElement
      ).value,
      "codex://threads/thread1",
    );
    fireEvent.click(ui.getByLabelText("Close"));
    fireEvent.click(ui.getByRole("button", { name: "Final reports" }));
    fireEvent.click(
      await eventually(() => ui.getByRole("button", { name: /Field report/ })),
    );
    const frame = await eventually(
      () => ui.getByTitle("Field report") as HTMLIFrameElement,
    );
    assert.equal(frame.getAttribute("sandbox"), "allow-scripts allow-modals");
    assert.match(frame.srcdoc, /Content-Security-Policy/i);
    assert.ok(ui.getByRole("button", { name: "Print / PDF" }));
    fireEvent.click(ui.getByLabelText("Close"));
    fireEvent.click(ui.getByText("Council actions"));
    fireEvent.click(ui.getByRole("button", { name: "Create archive" }));
    await eventually(() => h.calls.some((x) => x.method === "archives/create"));
    await wait(30);
    fireEvent.click(ui.getByRole("button", { name: "Export archive-zip" }));
    await eventually(() =>
      h.calls.some(
        (c) => c.method === "transfers/release" && c.p.transferId === "d",
      ),
    );
  } finally {
    dispose();
  }
});

test("built page dispatches through the built backend and receives completed contributions via live events", async (t) => {
  dom(t);
  const host = await mockHost(t),
    uiHost = mockUI(),
    handlers = new Map<string, (p: unknown) => Promise<unknown>>();
  const mod = await import(
    new URL("../dist/backend/index.mjs", import.meta.url).href
  );
  const backend = await mod.activate({
    dataDir: host.dataDir,
    readSettings: async () => ({}),
    handle: (name: string, fn: (p: unknown) => Promise<unknown>) =>
      handlers.set(name, fn),
  });
  const api = {
    ...uiHost.api,
    backend: {
      invoke: async (name: string, p: unknown) => handlers.get(name)!(p),
    },
  };
  const root = document.createElement("main");
  document.body.append(root);
  let dispose = () => {};
  try {
    await new RpcClient(api.backend).call("topics/create", { data: fixture });
    dispose = await mount(root, api);
    const ui = await eventually(() => query(root));
    fireEvent.click(
      await eventually(() => ui.getByRole("button", { name: "Enter council" })),
    );
    fireEvent.click(
      await eventually(() =>
        root.firstElementChild?.shadowRoot?.querySelector(".agenda-link"),
      ),
    );
    fireEvent.click(
      await eventually(() =>
        ui.getByRole("button", { name: "Dispatch round" }),
      ),
    );
    const dialog = within(await eventually(() => ui.getByRole("dialog")));
    fireEvent.click(dialog.getByRole("button", { name: "Send round" }));
    await eventually(() => host.threads.size === 2, 10000);
    for (const [i, id] of [...host.threads.keys()].entries())
      host.finish(
        id,
        "Finding " +
          i +
          " from the mock Host.\n\n- First observation\n- Second observation\n- Third observation",
      );
    await eventually(
      () => ui.queryAllByText(/Finding [01] from the mock Host/).length >= 2,
      15000,
    );
    assert.equal(ui.queryAllByText("completed").length >= 2, true);
    assert.equal(host.routes("delegate/start").length, 2);
  } finally {
    dispose();
    await backend.dispose();
  }
});

test("a collapsed fold never parses Markdown and remounting reuses sanitized HTML", async (t) => {
  dom(t);
  const { marked } = await import("marked");
  const parser = t.mock.method(marked, "parse");
  const { createRoot } = await import("react-dom/client");
  const { Fold, Markdown } = await import("../src/frontend/ui");
  const host = document.createElement("div");
  document.body.append(host);
  const react = createRoot(host);
  try {
    react.render(
      <Fold summary="Expand">
        <Markdown text="**Cache probe**" />
      </Fold>,
    );
    const button = await eventually(() => host.querySelector("button"));
    assert.equal(parser.mock.callCount(), 0);
    for (let i = 0; i < 2; i++) {
      fireEvent.click(button);
      await eventually(
        () => host.querySelector("strong")?.textContent === "Cache probe",
      );
      assert.equal(parser.mock.callCount(), 1);
      assert.equal(button.getAttribute("aria-expanded"), "true");
      fireEvent.click(button);
      await eventually(() => !host.querySelector(".prose"));
    }
  } finally {
    react.unmount();
    await wait(30);
  }
});

test("topic shell, prefetched snapshot, on-demand critique and fold bodies, print and same-topic navigation", async (t) => {
  dom(t);
  const h = mockUI(),
    c = councilFixture();
  c.create("dispatch", dispatch, "s");
  c.create("contribution", contribution, "s");
  const reads: unknown[] = [],
    bodies: string[] = [];
  const firstRead = Promise.withResolvers<void>();
  const firstBody = Promise.withResolvers<void>();
  const normal = h.api.backend.invoke.bind(h.api.backend);
  const api = {
    ...h.api,
    backend: {
      invoke: async (name: string, p: any) => {
        if (name === "althing/topics/get") {
          reads.push(p.summaryOnly);
          await firstRead.promise;
          return p.summaryOnly ? topicSummary(c.tree) : hydrate(c.tree);
        }
        if (name === "althing/topics/body") {
          bodies.push(p.kind);
          await firstBody.promise;
          return {
            text:
              p.kind === "contribution"
                ? contribution.full_content
                : dispatch.prompt_full,
          };
        }
        return normal(name, p);
      },
    },
  };
  const realMatch = window.matchMedia.bind(window);
  t.mock.method(window, "matchMedia", (media: string) =>
    media === "(hover: hover)" ? { matches: true } : realMatch(media),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const dispose = await mount(host, api);
  try {
    const ui = await eventually(() => query(host));
    const enter = await eventually(
      () => ui.getAllByRole("button", { name: "Enter council" })[0],
    );
    fireEvent.focusIn(enter);
    await eventually(() => reads.length === 1);
    fireEvent.click(enter);
    await eventually(() =>
      ui.getByRole("heading", { name: fixture.title, level: 1 }),
    );
    assert.ok(ui.getByRole("status", { name: "Loading council…" }));
    assert.ok(ui.getByText(fixture.subtitle));
    assert.ok(ui.getByText("science"));
    firstRead.resolve();
    const shadow = host.firstElementChild!.shadowRoot!;
    fireEvent.click(
      await eventually(() => shadow.querySelector(".agenda-link")),
    );
    const heading = await eventually(() =>
      ui.getByRole("heading", { name: fixture.title, level: 1 }),
    );
    const fold = await eventually(() =>
      ui.getByRole("button", { name: "Read full text (12)" }),
    );
    assert.equal(shadow.querySelectorAll(".reveal .prose").length, 0);
    assert.deepEqual(bodies, []);
    assert.deepEqual(reads, [true]);

    fireEvent.click(ui.getByRole("button", { name: "Dispatch round" }));
    const dialog = within(await eventually(() => ui.getByRole("dialog")));
    fireEvent.change(dialog.getByLabelText("Round type"), {
      target: { value: "critique" },
    });
    fireEvent.click(dialog.getByRole("checkbox", { name: /One · Lead/ }));
    await eventually(() => bodies.length === 1);
    assert.ok(
      (dialog.getByRole("button", { name: "Send round" }) as HTMLButtonElement)
        .disabled,
    );
    firstBody.resolve();
    await eventually(() =>
      (
        dialog.getByLabelText("Public prompt") as HTMLTextAreaElement
      ).value.includes(contribution.full_content),
    );
    fireEvent.click(dialog.getByLabelText("Close"));
    for (let i = 0; i < 2; i++) {
      fireEvent.click(fold);
      await eventually(() => ui.getByText(contribution.full_content));
      fireEvent.click(fold);
      await eventually(() => !shadow.querySelector(".response .reveal .prose"));
    }
    assert.deepEqual(bodies, ["contribution"]);
    const prompt = ui.getByRole("button", { name: "Show full prompt" });
    fireEvent.click(prompt);
    await eventually(() => ui.getByText(dispatch.prompt_full));
    fireEvent.click(prompt);
    assert.deepEqual(bodies, ["contribution", "dispatch"]);

    host.dispatchEvent(
      new CustomEvent("althing:navigate", {
        detail: { topicId: "study", tab: "a", sub: "s2" },
      }),
    );
    await eventually(
      () =>
        shadow.querySelector(".discussion-title")?.textContent === "Comparison",
    );
    assert.equal(
      ui.getByRole("heading", { name: fixture.title, level: 1 }),
      heading,
    );
    fireEvent.click(ui.getByRole("button", { name: "Councils" }));
    fireEvent.click(
      await eventually(
        () => ui.getAllByRole("button", { name: "Enter council" })[0],
      ),
    );
    await eventually(() => ui.getByRole("heading", { name: "Council brief" }));
    assert.deepEqual(reads, [true]);
    fireEvent.click(
      await eventually(() => shadow.querySelector(".agenda-link")),
    );
    await eventually(() =>
      ui.getByRole("button", { name: "Read full text (12)" }),
    );
    const print = t.mock.fn(() => {
      assert.equal(
        shadow.querySelector(".response .reveal .prose")?.textContent?.trim(),
        contribution.full_content,
      );
      assert.equal(
        shadow.querySelector(".dispatch .reveal .prose")?.textContent?.trim(),
        dispatch.prompt_full,
      );
    });
    window.print = print;
    fireEvent.click(ui.getByRole("button", { name: "Print agenda" }));
    await eventually(() => print.mock.callCount() === 1);
    assert.equal(reads[1], undefined);
    assert.ok(reads.length >= 2);
    assert.equal(print.mock.calls[0].error, undefined);
    window.dispatchEvent(new Event("afterprint"));
    await eventually(() => !shadow.querySelector(".reveal .prose"));
  } finally {
    firstRead.resolve();
    firstBody.resolve();
    dispose();
  }
});

test("an event refreshes the cached topic without replacing the current workspace", async (t) => {
  dom(t);
  const h = mockUI();
  const normal = h.api.backend.invoke.bind(h.api.backend);
  const tree = councilFixture().tree;
  const resume = Promise.withResolvers<void>();
  let changed = false,
    reads = 0;
  const api = {
    ...h.api,
    backend: {
      invoke: async (name: string, p: any) => {
        if (name === "althing/topics/get") {
          if (++reads > 1) await resume.promise;
          return topicSummary(tree);
        }
        if (changed && name === "althing/events/since") {
          changed = false;
          return {
            cursor: 1,
            truncated: false,
            events: [{ topic_id: tree.id }],
            activeRunCount: 0,
          };
        }
        return normal(name, p);
      },
    },
  };
  const host = document.createElement("div");
  document.body.append(host);
  const dispose = await mount(host, api);
  try {
    const ui = await eventually(() => query(host));
    fireEvent.click(
      await eventually(
        () => ui.getAllByRole("button", { name: "Enter council" })[0],
      ),
    );
    await eventually(() => ui.getByRole("heading", { name: "Council brief" }));
    const heading = ui.getByRole("heading", { name: fixture.title, level: 1 });
    tree.title = "Revised council";
    changed = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await eventually(() => reads === 2);
    assert.equal(
      ui.getByRole("heading", { name: fixture.title, level: 1 }),
      heading,
    );
    assert.equal(ui.queryByRole("status", { name: "Loading council…" }), null);
    resume.resolve();
    await eventually(
      () => ui.getByRole("heading", { name: tree.title, level: 1 }) === heading,
    );
  } finally {
    resume.resolve();
    dispose();
  }
});

test("edit an existing roster, add collaboration defaults, choose roles and save a separate moderator", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const dispose = await mount(root, h.api);
  try {
    const ui = await eventually(() => query(root));
    fireEvent.click(
      await eventually(
        () => ui.getAllByRole("button", { name: "Enter council" })[0],
      ),
    );
    fireEvent.click(
      await eventually(() => ui.getByRole("button", { name: "Expert roster" })),
    );
    await eventually(
      () => ui.getAllByRole("button", { name: "Configure roles & agents" }).length >= 2,
    );
    fireEvent.click(
      ui.getAllByRole("button", { name: "Configure roles & agents" }).at(-1)!,
    );
    const dlg = within(await eventually(() => ui.getByRole("dialog")));
    await eventually(() =>
      dlg.getByRole("button", { name: /^Codex · Sol · High/ }),
    );
    // Both existing seats are assigned. Change the first one, then add the missing collaboration expert.
    fireEvent.change(dlg.getAllByLabelText("Harness")[0], {
      target: { value: "other" },
    });
    fireEvent.click(
      dlg.getByRole("button", { name: "Add collaboration experts" }),
    );
    await eventually(() => dlg.getAllByLabelText("Display name").length === 3);
    assert.equal(
      (dlg.getAllByLabelText("Display name")[2] as HTMLInputElement).value,
      "Codex",
    );
    fireEvent.change(dlg.getAllByLabelText("Role preset")[2], {
      target: { value: "Architecture & technical design" },
    });
    fireEvent.change(dlg.getAllByLabelText("Harness")[3], {
      target: { value: "other" },
    });
    fireEvent.change(dlg.getAllByLabelText("Research role")[3], {
      target: { value: "Independent chair" },
    });
    fireEvent.click(dlg.getByRole("button", { name: "Save roles" }));
    const saved = (
      await eventually(() => h.calls.find((c) => c.method === "topics/update"))
    ).p.patch;
    assert.equal(saved.panelists[2].reasoning_effort, "High");
    assert.equal(saved.panelists[2].role, "Architecture & technical design");
    assert.equal(
      saved.metadata.codexhost.moderator_display.role,
      "Independent chair",
    );
    assert.equal(saved.metadata.codexhost.moderator_config.thinking, "high");
    await eventually(() =>
      ui
        .getByRole("table")
        .textContent?.includes("Architecture & technical design"),
    );
  } finally {
    dispose();
  }
});

test("instant convene gracefully falls back to Althing Mode with member config when no ready agents exist", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const normal = h.api.backend.invoke.bind(h.api.backend);
  const api = {
    ...h.api,
    backend: {
      invoke: async (name: string, p: any) => {
        if (name === "althing/council/convene") {
          throw Error(
            "NO_READY_AGENTS: No ready CodexHost agents are available.",
          );
        }
        return normal(name, p);
      },
    },
  };
  const dispose = await mount(root, api);
  try {
    const ui = await eventually(() => query(root));
    fireEvent.change(
      await eventually(() => ui.getByLabelText("Quick convene topic")),
      { target: { value: "Offline fallback check" } },
    );
    fireEvent.click(ui.getByRole("button", { name: "Convene" }));
    await eventually(() =>
      ui.getByRole("heading", { name: "Convene a council", level: 1 }),
    );
    assert.equal(
      (ui.getByLabelText("Title") as HTMLTextAreaElement).value,
      "Offline fallback check",
    );
    await eventually(() => ui.getByRole("button", { name: "+ Add expert" }));
    assert.match(ui.getByRole("alert").textContent || "", /No ready CodexHost agents/);
  } finally {
    dispose();
  }
});

test("P1-5 & P0-3 UI: Overview shows persistent failure alert with Retry, Skip seat & continue, and sub-agenda skip-failed synthesis", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const failedRun = {
    id: "fail-1",
    kind: "panelist" as const,
    topicId: "study",
    agendaId: "a",
    subAgendaId: "s",
    dispatchId: "d1",
    panelistId: "p1",
    attribution: {
      panelist_name: "CodeBuddy",
      role: "Reviewer",
      provider: "codebuddy",
      model: "kimi-k3.1-pro",
      reasoning_effort: "Extra High",
      subscription: "",
    },
    threadId: null,
    harnessId: "codebuddy",
    model: { id: "kimi-k3.1-pro" },
    thinking: "xhigh",
    roundNumber: 1,
    roundType: "opening",
    status: "failed" as const,
    startedAt: "now",
    updatedAt: "now",
    error: "CodexHost HTTP 400 — CodeBuddy: Unavailable CodeBuddy thought_level selection",
  };
  let currentRuns = [failedRun];
  const normal = h.api.backend.invoke.bind(h.api.backend);
  const api = {
    ...h.api,
    backend: {
      invoke: async (name: string, p: any) => {
        if (name === "althing/council/runs") return currentRuns;
        if (name === "althing/council/waive-run") {
          h.calls.push({ method: "council/waive-run", p });
          currentRuns = currentRuns.map((r) =>
            r.id === p.runId ? { ...r, waived: true } : r,
          );
          return currentRuns[0];
        }
        return normal(name, p);
      },
    },
  };
  const dispose = await mount(root, api);
  try {
    const ui = await eventually(() => query(root));
    fireEvent.click(
      await eventually(
        () => ui.getAllByRole("button", { name: "Enter council" })[0],
      ),
    );
    const alert = await eventually(() => ui.getByRole("alert"));
    assert.match(alert.textContent || "", /Council run failed/);
    assert.match(alert.textContent || "", /Unavailable CodeBuddy thought_level selection/);
    const alertScope = within(alert);
    assert.ok(alertScope.getByRole("button", { name: "Swap / configure experts" }));
    assert.ok(alertScope.getByRole("button", { name: "Retry" }));

    // Open sub-agenda tab and verify "Synthesize (skip failed seats)" sends allowFailedSlots: true
    fireEvent.click(alertScope.getByRole("button", { name: "Inspect" }));
    fireEvent.click(
      await eventually(() =>
        ui.getByRole("button", { name: "Synthesize (skip failed seats)" }),
      ),
    );
    await eventually(() =>
      h.calls.some(
        (x) =>
          x.method === "council/synthesize-sub-agenda" &&
          x.p.subAgendaId === "s" &&
          x.p.allowFailedSlots === true,
      ),
    );

    // Go back to Overview and click "Skip seat & continue" -> calls council/waive-run
    fireEvent.click(ui.getByRole("button", { name: "Overview" }));
    const alertAgain = await eventually(() => ui.getByRole("alert"));
    fireEvent.click(
      within(alertAgain).getByRole("button", { name: "Skip seat & continue" }),
    );
    await eventually(() =>
      h.calls.some(
        (x) => x.method === "council/waive-run" && x.p.runId === "fail-1",
      ),
    );
    await eventually(() => !ui.queryByRole("alert"));
  } finally {
    dispose();
  }
});

test("v1.7.1 UI: Final reports and Expert roster hide raw run dumps, render inline report, and collapse resolved failures", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const c = councilFixture();
  c.patch("sub_agenda", "s", {
    status: "completed",
    synthesis_summary: "Consensus reached.",
  });
  c.patch("sub_agenda", "s2", {
    status: "completed",
    synthesis_summary: "Comparison done.",
  });
  c.patch("agenda", "a", {
    status: "completed",
    conclusion_summary: "Agenda done.",
  });
  const finalRep = c.create(
    "report",
    {
      title: "Final Synthesis Report",
      markdown_content: [
        "# Executive Verdict",
        "",
        "采用**“合规架构”**方案。",
        "",
        "| Track | Status |",
        "| --- | --- |",
        "| Core | Ready |",
        "",
        "```mermaid",
        "flowchart LR",
        "  A[Control] --> B[Data]",
        "```",
      ].join("\n"),
    },
    "study",
  );
  c.patch("topic", "study", {
    status: "completed",
    executive_summary: "All agendas finished.",
  });
  const completedTopic = hydrate(c.tree);
  const topicRuns = [
    {
      id: "plan-done",
      kind: "plan" as const,
      topicId: "study",
      threadId: "t-plan",
      harnessId: "antigravity",
      model: { id: "gemini-4-neon" },
      thinking: "xhigh",
      status: "completed" as const,
      startedAt: "now",
      updatedAt: "now",
      progressText: '{"subtitle":"raw truncated json that must not leak',
    },
    {
      id: "panel-done",
      kind: "panelist" as const,
      topicId: "study",
      agendaId: "a",
      subAgendaId: "s",
      dispatchId: "d1",
      panelistId: "p1",
      threadId: "t-p1",
      harnessId: "antigravity",
      model: { id: "gemini-4-neon" },
      thinking: "xhigh",
      roundNumber: 1,
      roundType: "opening" as const,
      status: "completed" as const,
      startedAt: "now",
      updatedAt: "now",
      progressText: "### 摘要\n\n**独立评估结论**：原始未渲染片段",
    },
    {
      id: "panel-old-fail",
      kind: "panelist" as const,
      topicId: "study",
      agendaId: "a",
      subAgendaId: "s",
      dispatchId: "d1",
      panelistId: "p2",
      attribution: {
        panelist_name: "CodeBuddy",
        role: "Analyst",
        provider: "codebuddy",
        model: "kimi-k3.1-pro",
        reasoning_effort: "XHigh",
        subscription: "",
      },
      threadId: null,
      harnessId: "codebuddy",
      model: { id: "kimi-k3.1-pro" },
      thinking: "xhigh",
      roundNumber: 1,
      roundType: "opening" as const,
      status: "failed" as const,
      startedAt: "now",
      updatedAt: "now",
      error: "CodexHost HTTP 400 — CodeBuddy: Unavailable CodeBuddy thought_level selection",
    },
  ];
  const normal = h.api.backend.invoke.bind(h.api.backend);
  const api = {
    ...h.api,
    backend: {
      invoke: async (name: string, p: any) => {
        if (name === "althing/topics/get")
          return p.summaryOnly ? topicSummary(c.tree) : completedTopic;
        if (name === "althing/council/runs") return topicRuns;
        if (name === "althing/reports/get") return c.get("report", finalRep.id);
        return normal(name, p);
      },
    },
  };
  const dispose = await mount(root, api);
  try {
    const ui = await eventually(() => query(root));
    fireEvent.click(
      await eventually(
        () => ui.getAllByRole("button", { name: "Enter council" })[0],
      ),
    );
    await eventually(() => ui.getByRole("heading", { name: "Executive summary" }));
    const shadow = root.firstElementChild!.shadowRoot!;

    // 1. Resolved/completed failure is NOT shown as a prominent top role="alert" red banner!
    assert.equal(ui.queryByRole("alert"), null);
    const historyFold = shadow.querySelector(
      "details.failure-history-fold",
    ) as HTMLDetailsElement;
    assert.ok(historyFold, "expected collapsible historical failure drawer");
    assert.equal(historyFold.open, false);
    assert.match(historyFold.textContent || "", /Unavailable CodeBuddy thought_level selection/);

    // 2. Runs drawer on completed Overview is collapsed by default and hides raw JSON / raw Markdown
    const runsDrawer = shadow.querySelector(
      "details.runs-drawer",
    ) as HTMLDetailsElement;
    assert.ok(runsDrawer);
    assert.equal(runsDrawer.open, false);
    assert.ok(!(runsDrawer.textContent || "").includes('{"subtitle"'));
    assert.ok(!(runsDrawer.textContent || "").includes("### 摘要"));

    // 3. Expert roster tab shows ONLY roster (no delegated runs dump, no duplicate Reports panel)
    fireEvent.click(ui.getByRole("button", { name: "Expert roster" }));
    await eventually(
      () =>
        shadow
          .querySelector('button[aria-current="page"]')
          ?.textContent?.includes("Expert roster") &&
        shadow.querySelector("table.roster-table"),
    );
    assert.equal(shadow.querySelectorAll(".run-card").length, 0);
    assert.equal(ui.queryByRole("heading", { name: "Reports" }), null);

    // 4. Final reports tab hides delegated runs and renders the final report inline (CJK bold, table, Mermaid SVG)
    fireEvent.click(ui.getByRole("button", { name: "Final reports" }));
    const article = await eventually(() =>
      shadow.querySelector("article.final-report-article"),
    );
    assert.equal(shadow.querySelectorAll(".run-card").length, 0);
    assert.ok(article.querySelector("strong")?.textContent?.includes("合规架构"));
    assert.ok(article.querySelector("table"));
    assert.ok(article.querySelector("figure.mermaid-diagram svg"));
    assert.ok(
      ui.getByRole("button", { name: "Final Synthesis Report · v1" }),
    );
  } finally {
    dispose();
  }
});

test("v1.7.1 UI: in-progress sub-agenda that continued to Round 2 collapses Round 1 failure instead of top red banner", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const c = councilFixture();
  c.create("dispatch", { ...dispatch, id: "d1", round_number: 1, round_type: "opening" }, "s");
  c.create("dispatch", { ...dispatch, id: "d2", round_number: 2, round_type: "critique" }, "s");
  c.patch("topic", "study", { status: "in_progress" });
  const topicRuns = [
    {
      id: "r1-fail",
      kind: "panelist" as const,
      topicId: "study",
      agendaId: "a",
      subAgendaId: "s",
      dispatchId: "d1",
      panelistId: "p1",
      threadId: null,
      harnessId: "codebuddy",
      model: { id: "kimi-k3.1-pro" },
      thinking: "",
      roundNumber: 1,
      roundType: "opening" as const,
      status: "failed" as const,
      startedAt: "now",
      updatedAt: "now",
      error: "External Turn failed (phase=execute, code=nativeFailure)",
    },
  ];
  const normal = h.api.backend.invoke.bind(h.api.backend);
  const api = {
    ...h.api,
    backend: {
      invoke: async (name: string, p: any) => {
        if (name === "althing/topics/get") return topicSummary(c.tree);
        if (name === "althing/council/runs") return topicRuns;
        return normal(name, p);
      },
    },
  };
  const dispose = await mount(root, api);
  try {
    const ui = await eventually(() => query(root));
    fireEvent.click(
      await eventually(
        () => ui.getAllByRole("button", { name: "Enter council" })[0],
      ),
    );
    await eventually(() => ui.getByRole("heading", { name: "Agenda progress" }));
    const shadow = root.firstElementChild!.shadowRoot!;
    assert.equal(ui.queryByRole("alert"), null);
    const fold = shadow.querySelector(
      "details.failure-history-fold",
    ) as HTMLDetailsElement;
    assert.ok(fold);
    assert.equal(fold.open, false);
  } finally {
    dispose();
  }
});

test("v1.8.0 UI: Brainstorm button opens 4-stage branch selector, submits custom branches, and Overview renders Brainstorming banner with stage report links", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const dispose = await mount(root, h.api);
  try {
    const ui = await eventually(() => query(root));
    // 1. Click Hub "Brainstorm" button -> opens Althing Mode with Brainstorming protocol & 4-stage panel
    fireEvent.click(
      await eventually(() => ui.getByRole("button", { name: "Brainstorm" })),
    );
    await eventually(() =>
      ui.getByLabelText("Brainstorming process & branches"),
    );
    const titleBox = ui.getByLabelText("Title") as HTMLTextAreaElement;
    fireEvent.change(titleBox, {
      target: { value: "Reinvent mobile reading workflows" },
    });

    // Toggle two optional branches
    fireEvent.click(
      ui.getByRole("button", { name: "SCAMPER Transformation" }),
    );
    await eventually(
      () =>
        ui
          .getByRole("button", { name: "SCAMPER Transformation" })
          .getAttribute("aria-pressed") === "true",
    );
    fireEvent.click(ui.getByRole("button", { name: "Six Thinking Hats" }));
    await eventually(
      () =>
        ui
          .getByRole("button", { name: "Six Thinking Hats" })
          .getAttribute("aria-pressed") === "true",
    );

    // Launch Brainstorming
    fireEvent.click(
      ui.getByRole("button", { name: "Start Brainstorming" }),
    );
    const conveneCall = await eventually(() =>
      h.calls.find((c) => c.method === "council/convene"),
    );
    assert.equal(conveneCall.p.protocol, "brainstorming");
    assert.equal(conveneCall.p.brainstormBranchMode, "custom");
    assert.deepEqual(conveneCall.p.brainstormBranches, [
      "scamper",
      "six-hats",
    ]);
    assert.equal(conveneCall.p.autoMode, "full_council");

    // Overview immediately shows the Brainstorming Workshop banner with selected branch tags
    const banner = await eventually(() =>
      ui.getByLabelText("Brainstorming Workshop"),
    );
    assert.match(banner.textContent || "", /Brainstorming Workshop/);
    assert.match(banner.textContent || "", /SCAMPER Transformation/);
    assert.match(banner.textContent || "", /Six Thinking Hats/);
    assert.match(banner.textContent || "", /Framing & HMW Discovery/);
  } finally {
    dispose();
  }
});

test("v1.8.0 UI: Completed Brainstorming topic Overview links directly to each stage report", async (t) => {
  dom(t);
  const h = mockUI(),
    root = document.createElement("div");
  document.body.append(root);
  const c = councilFixture();
  c.patch("topic", "study", {
    protocol_id: "brainstorming",
    status: "completed",
    executive_summary: "Top concept selected.",
    metadata: {
      codexhost: {
        project_cwd: "/projects/study",
        project_label: "Study",
        brainstorm: {
          branch_mode: "auto",
          branches: [],
          selected_branches: ["analogical-cross", "rapid-validation"],
        },
      },
    },
  });
  const stageReport = c.create(
    "report",
    {
      title: "Stage 1 · Framing Report",
      agenda_id: "a",
      markdown_content: "# Stage 1 Framing\n\nHMW prompts.",
    },
    "study",
  );
  c.patch("agenda", "a", {
    title: "Stage 1 · Framing & HMW Discovery",
    status: "completed",
    conclusion_summary: "Defined 5 core HMW questions.",
  });
  const topicData = hydrate(c.tree);
  const normal = h.api.backend.invoke.bind(h.api.backend);
  const api = {
    ...h.api,
    backend: {
      invoke: async (name: string, p: any) => {
        if (name === "althing/topics/get") return topicData;
        if (name === "althing/council/runs") return [];
        if (name === "althing/reports/get" && p.reportId === stageReport.id)
          return stageReport;
        return normal(name, p);
      },
    },
  };
  const dispose = await mount(root, api);
  try {
    const ui = await eventually(() => query(root));
    fireEvent.click(
      await eventually(
        () => ui.getAllByRole("button", { name: "Enter council" })[0],
      ),
    );
    const banner = await eventually(() =>
      ui.getByLabelText("Brainstorming Workshop"),
    );
    assert.match(
      banner.textContent || "",
      /Cross-Domain Analogy & First Principles/,
    );
    assert.match(banner.textContent || "", /Prototype & 48h Validation Sprint/);
    assert.match(banner.textContent || "", /Defined 5 core HMW questions/);
    const stageBtn = within(banner).getByRole("button", {
      name: /Stage report/,
    });
    fireEvent.click(stageBtn);
    await eventually(() =>
      ui.getByRole("heading", { name: "Stage 1 · Framing Report" }),
    );
  } finally {
    dispose();
  }
});
