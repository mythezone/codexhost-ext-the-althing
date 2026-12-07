import { installCouncilCommand } from "./composer-command";
import { listenAppearance, mountWorkspace, resolveLocale, translate } from "./page";
import { createRightSidebarBridge, type NativeRightSidebarApi } from "./right-sidebar";
import type { Destination, HostApi } from "../frontend/host";

const RIGHT_SIDEBAR_TAB_ID = "the-althing";

function resolveIconUrl(api: HostApi): string | undefined {
  if (typeof api.assets?.url !== "function") return undefined;
  try {
    const url = api.assets.url("assets/icon.png");
    return typeof url === "string" && url.trim() ? url : undefined;
  } catch {
    return undefined;
  }
}

function toDestination(params: unknown): Destination | undefined {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    return undefined;
  }
  return params as Destination;
}

export async function activate(
  api: HostApi & {
    dom?: {
      mount(
        parent: HTMLElement,
        position?: "append" | "prepend",
      ): { container: HTMLElement; dispose(): void } | undefined;
    };
    navigate?: { openThread(id: string): Promise<void> };
    rightSidebar?: NativeRightSidebarApi;
    track: (fn: () => void) => void;
  },
) {
  const active = new Set<() => void>();
  const openThread = api.navigate?.openThread
    ? (id: string) => api.navigate!.openThread(id)
    : undefined;

  let hostLocale =
    api.locale ||
    (typeof document !== "undefined" ? document.documentElement.lang : "") ||
    "en";
  let preference: unknown = "auto";

  const rightSidebarBridge = createRightSidebarBridge({
    id: RIGHT_SIDEBAR_TAB_ID,
    classPrefix: "althing",
    title: { en: "The Althing", "zh-CN": "议事厅" },
    description: {
      en: "Multi-agent research councils and brainstorming workshops",
      "zh-CN": "多智能体研究议会与头脑风暴工作坊",
    },
    iconUrl: resolveIconUrl(api),
    signal: api.signal,
    locale: () => resolveLocale(hostLocale, preference),
    dom: api.dom,
    rightSidebar: api.rightSidebar,
    render(root, ctx) {
      const unmount = mountWorkspace(
        root,
        api,
        {
          initial: toDestination(ctx.params),
          scrollContainer: "self",
          ...(openThread ? { openThread } : {}),
        },
        ctx.signal,
      );
      const offParams = ctx.onParamsChange((nextParams) => {
        const dest = toDestination(nextParams);
        if (dest) {
          root.dispatchEvent(
            new CustomEvent("althing:navigate", { detail: dest }),
          );
        }
      });
      function close() {
        offParams();
        unmount();
        active.delete(close);
        ctx.signal.removeEventListener("abort", close);
      }
      if (!ctx.signal.aborted) {
        active.add(close);
        ctx.signal.addEventListener("abort", close, { once: true });
      }
      return close;
    },
  });

  let closeCommand: (() => void) | undefined;
  let commandContainer: HTMLElement | undefined;
  const offCommand =
    typeof document !== "undefined" && (api.dom || api.rightSidebar)
      ? installCouncilCommand(
          (cmd) => {
            const initial: Destination =
              cmd.immediate && cmd.prompt && !cmd.custom
                ? {
                    convenePrompt: cmd.prompt,
                    conveneProtocol: cmd.protocol,
                    conveneBrainstormBranches: cmd.brainstormBranches,
                    conveneExpertCount: cmd.expertCount,
                  }
                : {
                    althingMode: true,
                    commandTopic: cmd.prompt,
                    conveneProtocol: cmd.protocol,
                    conveneBrainstormBranches: cmd.brainstormBranches,
                    conveneExpertCount: cmd.expertCount,
                    customSetup: cmd.custom,
                  };
            if (rightSidebarBridge.open(initial)) {
              return;
            }
            if (closeCommand && commandContainer) {
              commandContainer.dispatchEvent(
                new CustomEvent("althing:navigate", { detail: initial }),
              );
              return;
            }
            const mount = api.dom?.mount(document.body);
            if (!mount) return;
            mount.container.dataset.althingWebWorkspace = "";
            const close = () => {
              unmount();
              mount.dispose();
              closeCommand = undefined;
              commandContainer = undefined;
            };
            const unmount = mountWorkspace(mount.container, api, {
              initial,
              close,
              scrollContainer: "self",
              ...(openThread ? { openThread } : {}),
            });
            closeCommand = close;
            commandContainer = mount.container;
          },
          (hasTopic) =>
            translate(
              resolveLocale(hostLocale, preference),
              hasTopic ? "Enter Althing Mode" : "Start a council",
              hasTopic ? "进入议事厅模式" : "发起会议",
            ),
        )
      : undefined;
  const offAppearance =
    typeof document !== "undefined"
      ? listenAppearance(api, document, (lang) => {
          hostLocale = lang;
          offCommand?.refreshLabel();
        })
      : undefined;
  let disposed = false,
    settingsChanged = false;
  function applySettings(s: Record<string, unknown>) {
    preference = s.language;
    offCommand?.refreshLabel();
  }
  const offSettings = api.storage.onChange((s) => {
    settingsChanged = true;
    applySettings(s);
  });
  void api.storage
    .get()
    .then((s) => {
      if (!settingsChanged && !disposed) applySettings(s);
    })
    .catch(() => {});
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const close of active) close();
    offAppearance?.();
    offSettings();
    offCommand?.();
    closeCommand?.();
    rightSidebarBridge.dispose();
    api.signal.removeEventListener("abort", dispose);
  }
  api.track(dispose);
  api.signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
