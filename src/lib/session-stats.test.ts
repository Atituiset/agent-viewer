import { describe, expect, it } from "vitest";
import { computeSessionStats } from "./session-stats";
import type { ConversationMessage, ToolSession } from "./types";

function message(partial: Partial<ConversationMessage> & Pick<ConversationMessage, "id" | "role">): ConversationMessage {
  return {
    content: "",
    timestamp: "2026-01-01T00:00:00.000Z",
    source: "test",
    ...partial,
  };
}

const meta: ToolSession = {
  id: "s1",
  title: "T",
  createdAt: "2026-01-01T00:00:00.000Z",
  messageCount: 3,
  tokensInput: 1200,
  tokensOutput: 340,
  cost: 0.42,
};

describe("computeSessionStats", () => {
  it("aggregates roles, tool kinds, errors, models and duration", () => {
    const stats = computeSessionStats(
      [
        message({ id: "u", role: "user", timestamp: "2026-01-01T00:00:00.000Z" }),
        message({
          id: "a",
          role: "assistant",
          timestamp: "2026-01-01T00:00:02.000Z",
          model: "m1",
          toolCalls: [
            { name: "Bash", input: { command: "ls" }, status: "error" },
            { name: "Read", input: { file_path: "a.ts" }, status: "success" },
          ],
        }),
        message({
          id: "e",
          role: "system",
          timestamp: "2026-01-01T00:00:03.000Z",
          event: "error",
        }),
        message({
          id: "c",
          role: "system",
          timestamp: "2026-01-01T00:00:04.000Z",
          event: "compaction",
        }),
        message({
          id: "r",
          role: "system",
          timestamp: "2026-01-01T00:00:05.000Z",
          runtime: { kind: "handshake" },
        }),
      ],
      meta
    );

    expect(stats.messages).toBe(4);
    expect(stats.turns).toBe(1);
    expect(stats.compactions).toBe(1);
    expect(stats.roles).toEqual({ user: 1, assistant: 1, system: 2, tool: 0 });
    expect(stats.toolCalls).toBe(2);
    expect(stats.errors).toBe(2);
    expect(stats.runtimeEvents).toBe(1);
    expect(stats.kinds).toEqual([
      { key: "command", count: 1 },
      { key: "read", count: 1 },
    ]);
    expect(stats.models).toEqual([{ key: "m1", count: 1 }]);
    expect(stats.events).toEqual([
      { key: "compaction", count: 1 },
      { key: "error", count: 1 },
    ]);
    expect(stats.durationMs).toBe(4000);
    expect(stats.tokensInput).toBe(1200);
    expect(stats.tokensOutput).toBe(340);
    expect(stats.cost).toBe(0.42);
  });
});