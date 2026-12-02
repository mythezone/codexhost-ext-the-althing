import * as fs from "node:fs/promises";
import path from "node:path";
import type { Agent } from "../shared/agents.ts";

export type HealthFailureReason =
  | "billing"
  | "auth"
  | "bad_request"
  | "native_failure"
  | "error";

export type HarnessHealthEntry = {
  harnessId: string;
  consecutiveFailures: number;
  lastFailureAt: string;
  cooldownUntil: string;
  lastError: string;
  reason: HealthFailureReason;
};

type HealthFile = {
  version: 1;
  entries: Record<string, HarnessHealthEntry>;
};

const MAX_ENTRIES = 64;
const BILLING_PATTERN =
  /insufficient[_\s-]*(?:quota|balance|credit|funds)|billing|quota\s*exceeded|payment\s*required|out\s+of\s+credits?|欠费|余额不足|额度耗尽|配额/i;
const AUTH_PATTERN =
  /unauthorized|authentication\s*required|invalid[_\s-]*api[_\s-]*key|token\s*expired|sign\s*in\s*first|401\b|403\b|forbidden|未登录|鉴权/i;
const NATIVE_FAILURE_PATTERN = /nativeFailure|phase=execute/i;
const BAD_REQUEST_PATTERN =
  /CodexHost\s+HTTP\s+400|thought_level|thinkingOptionId|invalid[_\s-]*request/i;
const TRANSIENT_PATTERN =
  /timed?\s*out|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch\s+failed|network|502\b|503\b|504\b|Cancelled by user|Cancelled before dispatch|Thread interrupted/i;

export function parseExcludedHarnesses(raw: unknown): Set<string> {
  if (Array.isArray(raw)) {
    return new Set(
      raw
        .map((item) => String(item ?? "").trim().toLowerCase())
        .filter(Boolean),
    );
  }
  if (typeof raw !== "string") return new Set();
  return new Set(
    raw
      .split(/[\s,，;；]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
}

function classifyFailure(
  error: string,
  consecutiveFailures: number,
): { reason: HealthFailureReason; cooldownMs: number } | null {
  const msg = (error || "").trim();
  if (!msg || TRANSIENT_PATTERN.test(msg)) return null;
  if (BILLING_PATTERN.test(msg))
    return { reason: "billing", cooldownMs: 60 * 60_000 };
  if (AUTH_PATTERN.test(msg))
    return { reason: "auth", cooldownMs: 30 * 60_000 };
  if (NATIVE_FAILURE_PATTERN.test(msg))
    return { reason: "native_failure", cooldownMs: 30 * 60_000 };
  if (BAD_REQUEST_PATTERN.test(msg))
    return { reason: "bad_request", cooldownMs: 15 * 60_000 };
  if (consecutiveFailures >= 2)
    return { reason: "error", cooldownMs: 15 * 60_000 };
  return { reason: "error", cooldownMs: 0 };
}

export class HarnessHealthTracker {
  private entries = new Map<string, HarnessHealthEntry>();
  private filePath: string | null;
  private writeQueue: Promise<void> = Promise.resolve();

  private constructor(filePath: string | null) {
    this.filePath = filePath;
  }

  static async open(dataDir?: string): Promise<HarnessHealthTracker> {
    const filePath = dataDir
      ? path.join(dataDir, "harness-health.json")
      : null;
    const tracker = new HarnessHealthTracker(filePath);
    if (filePath) await tracker.load();
    return tracker;
  }

  private async load() {
    if (!this.filePath) return;
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<HealthFile>;
      if (parsed.version !== 1 || !parsed.entries) return;
      const nowMs = Date.now();
      for (const [id, entry] of Object.entries(parsed.entries)) {
        if (
          entry &&
          typeof entry.harnessId === "string" &&
          typeof entry.cooldownUntil === "string" &&
          Date.parse(entry.cooldownUntil) > nowMs
        ) {
          this.entries.set(id.toLowerCase(), entry);
        }
      }
    } catch {
      // Missing or corrupted health cache is non-fatal.
    }
  }

  private persist(): Promise<void> {
    if (!this.filePath) return Promise.resolve();
    const target = this.filePath;
    const payload: HealthFile = {
      version: 1,
      entries: Object.fromEntries([...this.entries.entries()].slice(-MAX_ENTRIES)),
    };
    const next = this.writeQueue.then(async () => {
      try {
        await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmp, JSON.stringify(payload, null, 2), {
          mode: 0o600,
        });
        await fs.rename(tmp, target);
      } catch {
        // Health persistence must never fail council transactions.
      }
    });
    this.writeQueue = next.catch(() => {});
    return next;
  }

  async recordFailure(harnessId: string, error: string, nowMs = Date.now()) {
    const key = harnessId.trim().toLowerCase();
    if (!key) return;
    const prev = this.entries.get(key);
    const consecutiveFailures = (prev?.consecutiveFailures ?? 0) + 1;
    const classified = classifyFailure(error, consecutiveFailures);
    if (!classified) return;
    const cooldownMs = classified.cooldownMs;
    const entry: HarnessHealthEntry = {
      harnessId,
      consecutiveFailures,
      lastFailureAt: new Date(nowMs).toISOString(),
      cooldownUntil: new Date(nowMs + cooldownMs).toISOString(),
      lastError: error.slice(0, 300),
      reason: classified.reason,
    };
    this.entries.set(key, entry);
    await this.persist();
  }

  async recordSuccess(harnessId: string) {
    const key = harnessId.trim().toLowerCase();
    if (!key || !this.entries.has(key)) return;
    this.entries.delete(key);
    await this.persist();
  }

  unhealthyMap(nowMs = Date.now()): Map<string, HarnessHealthEntry> {
    const active = new Map<string, HarnessHealthEntry>();
    for (const [key, entry] of this.entries) {
      const untilMs = Date.parse(entry.cooldownUntil);
      if (Number.isFinite(untilMs) && untilMs > nowMs) {
        active.set(key, entry);
      }
    }
    return active;
  }

  annotate(agents: Agent[], nowMs = Date.now()): Agent[] {
    const active = this.unhealthyMap(nowMs);
    if (!active.size) return agents;
    return agents.map((agent) => {
      const hit = active.get(agent.id.toLowerCase());
      if (!hit) return agent;
      return {
        ...agent,
        unhealthy: true,
        healthWarning: hit.lastError,
      };
    });
  }
}
