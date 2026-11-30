export type CouncilProtocolId =
  | "council-standard"
  | "adversarial-debate"
  | "rapid-panel";

export type ParsedCouncilCommand = {
  raw: string;
  prompt: string;
  protocol?: CouncilProtocolId;
  custom: boolean;
  immediate?: boolean;
  expertCount?: number;
};

export type CouncilCommandPrefix = {
  prompt: string;
  token: string;
  start: number;
  end: number;
  position: "leading" | "trailing";
};

const leadingCommand = /^\s*[/／]althing(?=$|[\s\u00A0])([\s\S]*)$/i;
const trailingCommand =
  /^([\s\S]+?)(?:([\s\u00A0]+|(?<=[。！？?!]))[/／]|(／))althing((?:[\s\u00A0]+--(?:debate|adversarial|rapid|quick|standard|custom|manual|now|go|experts)(?:=\d+|[\s\u00A0]+[1-6])?)*)\s*$/i;
const leadingPrefix = /^(\s*)([/／][a-z]*)$/i;
const trailingPrefix =
  /^([\s\S]+?)(?:([\s\u00A0]+|(?<=[。！？?!]))([/／][a-z]*)|(／[a-z]*))$/i;
const flagToken =
  /^--(debate|adversarial|rapid|quick|standard|custom|manual|now|go|experts)(?:=(\d+))?(?=$|[\s\u00A0])([\s\S]*)$/i;

function parseFlags(input: string): {
  rest: string;
  protocol?: CouncilProtocolId;
  custom: boolean;
  immediate: boolean;
  expertCount?: number;
} {
  let rest = input.trim();
  let protocol: CouncilProtocolId | undefined;
  let custom = false;
  let immediate = false;
  let expertCount: number | undefined;

  while (rest.startsWith("--")) {
    const flag = flagToken.exec(rest);
    if (!flag) break;
    const name = flag[1].toLowerCase();
    const inlineValue = flag[2];
    rest = (flag[3] ?? "").trim();
    if (name === "debate" || name === "adversarial")
      protocol = "adversarial-debate";
    else if (name === "rapid" || name === "quick") protocol = "rapid-panel";
    else if (name === "standard") protocol = "council-standard";
    else if (name === "custom" || name === "manual") custom = true;
    else if (name === "now" || name === "go") immediate = true;
    else if (name === "experts") {
      let value = inlineValue;
      if (!value) {
        const nextNum = /^([1-6])(?=$|[\s\u00A0])([\s\S]*)$/.exec(rest);
        if (nextNum) {
          value = nextNum[1];
          rest = (nextNum[2] ?? "").trim();
        }
      }
      const parsed = Number(value);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 6)
        expertCount = parsed;
    }
  }

  return { rest, protocol, custom, immediate, expertCount };
}

export function extractCouncilCommandPrefix(
  text: string,
): CouncilCommandPrefix | null {
  const lead = leadingPrefix.exec(text);
  if (lead) {
    const token = lead[2];
    const norm = token.replace(/^／/, "/").toLowerCase();
    if (norm.length > 0 && "/althing".startsWith(norm)) {
      return {
        prompt: "",
        token,
        start: lead[1].length,
        end: text.length,
        position: "leading",
      };
    }
    return null;
  }

  const trimmedEnd = text.replace(/[\s\u00A0]+$/, "");
  // Trailing prefix only applies while the slash token is at the end (no trailing space after `/`).
  if (trimmedEnd.length !== text.length) return null;

  const trail = trailingPrefix.exec(text);
  if (!trail) return null;
  const prompt = trail[1].trim();
  const token = trail[3] || trail[4] || "";
  if (!prompt || !token) return null;
  const norm = token.replace(/^／/, "/").toLowerCase();
  if (!norm || !"/althing".startsWith(norm)) return null;
  return {
    prompt,
    token,
    start: text.length - token.length,
    end: text.length,
    position: "trailing",
  };
}

export function isCouncilCommandPrefix(text: string): boolean {
  return Boolean(extractCouncilCommandPrefix(text.trim()));
}

export function parseCouncilCommand(text: string): ParsedCouncilCommand | null {
  const lead = leadingCommand.exec(text);
  if (lead) {
    const { rest, protocol, custom, immediate, expertCount } = parseFlags(
      lead[1] ?? "",
    );
    return {
      raw: text.trim(),
      prompt: rest,
      ...(protocol ? { protocol } : {}),
      custom,
      ...(immediate ? { immediate } : {}),
      ...(expertCount ? { expertCount } : {}),
    };
  }

  const trail = trailingCommand.exec(text);
  if (trail) {
    const prompt = (trail[1] ?? "").trim();
    const { rest, protocol, custom, immediate, expertCount } = parseFlags(
      trail[4] ?? "",
    );
    if (rest) return null;
    return {
      raw: text.trim(),
      prompt,
      ...(protocol ? { protocol } : {}),
      custom,
      ...(immediate ? { immediate } : {}),
      ...(expertCount ? { expertCount } : {}),
    };
  }

  return null;
}

export function splitPrompt(raw: string): {
  title: string;
  description: string;
} {
  const normalized = raw.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return { title: "", description: "" };
  const lines = normalized.split("\n");
  const firstIndex = lines.findIndex((line) => line.trim().length > 0);
  const firstLine = (firstIndex >= 0 ? lines[firstIndex] : normalized).trim();
  const rest = lines
    .slice(firstIndex + 1)
    .join("\n")
    .trim();

  if (firstLine.length <= 140) {
    return { title: firstLine, description: rest };
  }

  const sentenceBreak = /^(.{18,136}?[。！？.!?])(?:\s|$)/.exec(firstLine);
  const title = sentenceBreak
    ? sentenceBreak[1].trim()
    : firstLine.slice(0, 137).trimEnd() + "…";
  return {
    title,
    description: normalized,
  };
}
