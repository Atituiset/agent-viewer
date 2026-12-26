import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { atomicWrite, configDir, protectSecret, unprotectSecret } from "./machines";
import type {
  ConversationMessage,
  SessionIdentity,
  SessionSummary,
  SummaryGenerationResult,
  SummarySettings,
  SummarySettingsInput,
  ToolSession,
} from "./types";

const SETTINGS_VERSION = 1;
const DEFAULT_BASE_URL = "http://127.0.0.1:11434/v1";
const MAX_CACHE_ENTRIES = 500;
const REQUEST_TIMEOUT_MS = 60_000;

interface StoredSettings {
  enabled: boolean;
  baseUrl: string;
  model: string;
  allowExternal: boolean;
  apiKey?: string;
}

interface CacheEntry extends SessionSummary {
  fingerprint: string;
}

type SummaryCache = Record<string, CacheEntry>;

interface GenerateOptions {
  force?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const inFlight = new Map<string, Promise<SummaryGenerationResult>>();

function settingsFile(): string {
  return path.join(configDir(), "summary-settings.json");
}

function cacheFile(): string {
  return path.join(configDir(), "session-summaries.json");
}

function ensureConfigDir(): void {
  fs.mkdirSync(configDir(), { recursive: true });
}

function defaultSettings(): StoredSettings {
  return {
    enabled: false,
    baseUrl: DEFAULT_BASE_URL,
    model: "",
    allowExternal: false,
  };
}

function loadSettings(): StoredSettings {
  try {
    const stored = JSON.parse(fs.readFileSync(settingsFile(), "utf-8")) as Partial<StoredSettings>;
    const defaults = defaultSettings();
    return {
      enabled: stored.enabled === true,
      baseUrl: typeof stored.baseUrl === "string" ? stored.baseUrl : defaults.baseUrl,
      model: typeof stored.model === "string" ? stored.model : "",
      allowExternal: stored.allowExternal === true,
      apiKey: unprotectSecret(stored.apiKey),
    };
  } catch {
    return defaultSettings();
  }
}

export function getSummarySettings(): SummarySettings {
  const settings = loadSettings();
  return {
    enabled: settings.enabled,
    baseUrl: settings.baseUrl,
    model: settings.model,
    allowExternal: settings.allowExternal,
    hasApiKey: !!settings.apiKey,
  };
}

export function saveSummarySettings(input: SummarySettingsInput): SummarySettings {
  const previous = loadSettings();
  const apiKey = input.apiKey === undefined ? previous.apiKey : input.apiKey || undefined;
  const stored: StoredSettings = {
    enabled: input.enabled,
    baseUrl: input.baseUrl.trim(),
    model: input.model.trim(),
    allowExternal: input.allowExternal,
    apiKey: protectSecret(apiKey),
  };
  ensureConfigDir();
  atomicWrite(settingsFile(), JSON.stringify({ version: SETTINGS_VERSION, ...stored }, null, 2));
  return getSummarySettings();
}

function identityKey(identity: SessionIdentity): string {
  return [identity.machineId, identity.toolId, identity.projectPath ?? "", identity.sessionId]
    .map((part) => encodeURIComponent(part))
    .join(":");
}

function loadCache(): SummaryCache {
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile(), "utf-8")) as SummaryCache;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveCache(cache: SummaryCache): void {
  const entries = Object.entries(cache)
    .sort(([, a], [, b]) => b.generatedAt.localeCompare(a.generatedAt))
    .slice(0, MAX_CACHE_ENTRIES);
  ensureConfigDir();
  atomicWrite(cacheFile(), JSON.stringify(Object.fromEntries(entries), null, 2));
}

export function applyCachedSummaries(
  sessions: ToolSession[],
  machineId: string,
  toolId: string
): ToolSession[] {
  const cache = loadCache();
  return sessions.map((session) => {
    const cached = cache[identityKey({ machineId, toolId, sessionId: session.id, projectPath: session.projectPath })];
    if (!cached) return session;
    return {
      ...session,
      generatedTitle: cached.title,
      summary: cached.summary,
      summaryGeneratedAt: cached.generatedAt,
    };
  });
}

function sessionFingerprint(messages: ConversationMessage[], settings: StoredSettings): string {
  return createHash("sha256")
    .update("session-summary-v1\0")
    .update(settings.baseUrl)
    .update("\0")
    .update(settings.model)
    .update("\0")
    .update(JSON.stringify(messages))
    .digest("hex");
}

function isLocalEndpoint(url: URL): boolean {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
}

function endpointOf(settings: StoredSettings): { url: string; external: boolean } {
  let parsed: URL;
  try {
    parsed = new URL(settings.baseUrl.trim());
  } catch {
    throw new Error("Summary endpoint must be a valid HTTP(S) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Summary endpoint must use HTTP or HTTPS.");
  }
  const base = settings.baseUrl.trim().replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  return { url: `${base}/chat/completions`, external: !isLocalEndpoint(parsed) };
}

function messageText(message: ConversationMessage): string {
  return message.content.replace(/\u0000/g, "").trim();
}

export function buildSummaryTranscript(messages: ConversationMessage[]): string {
  const candidates = messages.filter((message) => {
    if (message.runtime || (message.agent && message.agent !== "main")) return false;
    const conversational = message.role === "user" || message.role === "assistant";
    const usefulSystem = message.role === "system" && (message.event === "compaction" || message.event === "goal");
    return (conversational || usefulSystem) && !!messageText(message);
  });
  const selected = candidates.length <= 30
    ? candidates
    : [...candidates.slice(0, 8), ...candidates.slice(-22)];
  const perMessageLimit = selected.length > 20 ? 1200 : 2400;
  const lines = selected.map((message) => {
    const originalIndex = messages.indexOf(message) + 1;
    const text = messageText(message);
    const clipped = text.length > perMessageLimit ? `${text.slice(0, perMessageLimit)}\n[message truncated]` : text;
    return `--- message ${originalIndex} (${message.role}) ---\n${clipped}`;
  });
  if (selected.length < candidates.length) {
    lines.splice(8, 0, `[${candidates.length - selected.length} middle messages omitted]`);
  }
  return lines.join("\n\n");
}

function promptFor(transcript: string): string {
  return `Summarize this coding-agent session for a session browser.\n\nReturn only a JSON object with exactly two string fields:\n{"title":"a concise task-oriented title","summary":"2-4 sentences covering the goal, important work, and current outcome or blocker"}\n\nUse the dominant language of the transcript. Keep the title under 60 characters and the summary under 600 characters. Do not invent results, and do not include markdown or code fences.\n\nTRANSCRIPT:\n${transcript}`;
}

function parseModelSummary(raw: string): { title: string; summary: string } {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const match = /\{[\s\S]*\}/.exec(cleaned);
    if (!match) throw new Error("The summary model did not return valid JSON.");
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      throw new Error("The summary model did not return valid JSON.");
    }
  }
  if (!parsed || typeof parsed !== "object") throw new Error("The summary model returned an invalid result.");
  const result = parsed as Record<string, unknown>;
  if (typeof result.title !== "string" || typeof result.summary !== "string") {
    throw new Error("The summary model must return title and summary strings.");
  }
  const title = result.title.replace(/\s+/g, " ").trim();
  const summary = result.summary.trim();
  if (!title || !summary) throw new Error("The summary model returned an empty title or summary.");
  return { title: title.slice(0, 80), summary: summary.slice(0, 1000) };
}

async function requestSummary(
  settings: StoredSettings,
  transcript: string,
  fetchImpl: typeof fetch,
  now: () => Date,
  manual: boolean
): Promise<SessionSummary> {
  if (!settings.enabled && !manual) throw new Error("Automatic summary generation is disabled.");
  if (!settings.model) throw new Error("Configure a summary model first.");
  if (!transcript) throw new Error("This session has no conversation content to summarize.");
  const endpoint = endpointOf(settings);
  if (endpoint.external && !settings.allowExternal) {
    throw new Error("External summary endpoints require explicit permission to send session content.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: settings.model,
        stream: false,
        temperature: 0.2,
        max_tokens: 600,
        messages: [
          { role: "system", content: "You produce accurate, concise session metadata." },
          { role: "user", content: promptFor(transcript) },
        ],
      }),
      signal: controller.signal,
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`Summary model request failed (${response.status}): ${body.slice(0, 500)}`);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      throw new Error("Summary model endpoint returned a non-JSON response.");
    }
    const content = (payload as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new Error("Summary model response is missing choices[0].message.content.");
    const result = parseModelSummary(content);
    return { ...result, generatedAt: now().toISOString(), model: settings.model };
  } catch (error) {
    if (controller.signal.aborted) throw new Error("Summary model request timed out after 60 seconds.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateSessionSummary(
  identity: SessionIdentity,
  messages: ConversationMessage[],
  options: GenerateOptions = {}
): Promise<SummaryGenerationResult> {
  const settings = loadSettings();
  const fingerprint = sessionFingerprint(messages, settings);
  const key = identityKey(identity);
  const cache = loadCache();
  const cached = cache[key];
  if (!options.force && cached?.fingerprint === fingerprint) {
    return { summary: publicSummary(cached), cached: true };
  }

  const flightKey = `${key}:${fingerprint}`;
  const existing = inFlight.get(flightKey);
  if (existing) return { summary: (await existing).summary, cached: true };

  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const generation = requestSummary(settings, buildSummaryTranscript(messages), fetchImpl, now, options.force === true)
    .then((summary) => {
      const latest = loadCache();
      latest[key] = { ...summary, fingerprint };
      saveCache(latest);
      return { summary, cached: false };
    })
    .finally(() => inFlight.delete(flightKey));
  inFlight.set(flightKey, generation);
  return generation;
}

function publicSummary(entry: CacheEntry): SessionSummary {
  return {
    title: entry.title,
    summary: entry.summary,
    generatedAt: entry.generatedAt,
    model: entry.model,
  };
}
