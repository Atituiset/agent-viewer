import { classifyTool, type BehaviorKind } from "./behavior";
import type { ConversationMessage, ToolSession } from "./types";

export interface CountEntry {
  key: string;
  count: number;
}

export interface SessionStats {
  messages: number;
  /** User-initiated turns; compaction continuations are not counted as turns. */
  turns: number;
  compactions: number;
  roles: { user: number; assistant: number; system: number; tool: number };
  toolCalls: number;
  errors: number;
  runtimeEvents: number;
  kinds: CountEntry[];
  models: CountEntry[];
  events: CountEntry[];
  tokensInput?: number;
  tokensOutput?: number;
  cost?: number;
  start?: string;
  end?: string;
  durationMs?: number;
}

function sorted(map: Map<string, number>): CountEntry[] {
  return [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Aggregate a session's timeline into the numbers shown in the stats panel. */
export function computeSessionStats(
  messages: readonly ConversationMessage[],
  meta?: ToolSession | null
): SessionStats {
  const roles = { user: 0, assistant: 0, system: 0, tool: 0 };
  const kinds = new Map<string, number>();
  const models = new Map<string, number>();
  const events = new Map<string, number>();
  let turns = 0;
  let compactions = 0;
  let toolCalls = 0;
  let errors = 0;
  let runtimeEvents = 0;
  let startMs = Number.POSITIVE_INFINITY;
  let endMs = Number.NEGATIVE_INFINITY;

  for (const message of messages) {
    if (message.runtime) {
      runtimeEvents += 1;
      continue;
    }
    roles[message.role] += 1;
    if (message.role === "user" && message.event !== "compaction") turns += 1;
    if (message.event) {
      events.set(message.event, (events.get(message.event) ?? 0) + 1);
      if (message.event === "compaction") compactions += 1;
      if (message.event === "error") errors += 1;
    }
    if (message.model) models.set(message.model, (models.get(message.model) ?? 0) + 1);

    for (const call of message.toolCalls ?? []) {
      toolCalls += 1;
      const kind: BehaviorKind = call.kind ?? classifyTool(call.name, call.input).kind;
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      if (call.status === "error") errors += 1;
    }

    const time = Date.parse(message.timestamp);
    if (Number.isFinite(time)) {
      startMs = Math.min(startMs, time);
      endMs = Math.max(endMs, time);
    }
  }

  const total = roles.user + roles.assistant + roles.system + roles.tool;
  const hasDuration = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs;

  return {
    messages: total,
    turns,
    compactions,
    roles,
    toolCalls,
    errors,
    runtimeEvents,
    kinds: sorted(kinds),
    models: sorted(models),
    events: sorted(events),
    tokensInput: meta?.tokensInput,
    tokensOutput: meta?.tokensOutput,
    cost: meta?.cost,
    start: hasDuration ? new Date(startMs).toISOString() : undefined,
    end: hasDuration ? new Date(endMs).toISOString() : undefined,
    durationMs: hasDuration ? endMs - startMs : undefined,
  };
}