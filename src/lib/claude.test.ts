import { describe, it, expect } from "vitest";
import { FakeFileSource } from "../../electron/fs-source/fake";
import { listClaudeSessionsAll, readClaudeSession } from "./claude";

const USER = JSON.stringify({ type: "user", message: { role: "user", content: "hello" }, uuid: "u1", timestamp: "2026-01-01T00:00:00Z" });
const ASST = JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "hi" }] }, uuid: "a1", timestamp: "2026-01-01T00:00:01Z" });
const TITLE = JSON.stringify({ type: "ai-title", aiTitle: "My Session" });

const THINKING = JSON.stringify({
  type: "assistant",
  message: { role: "assistant", content: { type: "thinking", thinking: "Let me check..." } },
  uuid: "a2",
  timestamp: "2026-01-01T00:00:02Z",
});

const TOOL_USE = JSON.stringify({
  type: "assistant",
  message: {
    role: "assistant",
    content: { type: "tool_use", id: "toolu_01", name: "Read", input: { file_path: "src/auth.ts" } },
  },
  uuid: "a3",
  timestamp: "2026-01-01T00:00:03Z",
});

const TOOL_RESULT = JSON.stringify({
  type: "user",
  message: {
    role: "user",
    content: { type: "tool_result", tool_use_id: "toolu_01", content: "export const auth = ..." },
  },
  uuid: "u2",
  timestamp: "2026-01-01T00:00:04Z",
});

const FINAL_TEXT = JSON.stringify({
  type: "assistant",
  message: { role: "assistant", content: { type: "text", text: "Done." } },
  uuid: "a4",
  timestamp: "2026-01-01T00:00:05Z",
});

describe("claude parser", () => {
  it("lists sessions under .claude/projects/<project>", async () => {
    const src = new FakeFileSource().add(
      ".claude/projects/-home-user-proj/s1.jsonl",
      [TITLE, USER, ASST].join("\n") + "\n"
    );
    const sessions = await listClaudeSessionsAll(src);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe("s1");
    expect(sessions[0].title).toBe("My Session");
    expect(sessions[0].messageCount).toBe(3);
    expect(sessions[0].projectPath).toBe("-home-user-proj");
  });

  it("reads user + assistant messages", async () => {
    const src = new FakeFileSource().add(
      ".claude/projects/-home-user-proj/s1.jsonl",
      [USER, ASST].join("\n") + "\n"
    );
    const msgs = await readClaudeSession(src, "-home-user-proj", "s1");
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs[1].content).toBe("hi");
  });

  it("maps single-block assistant content into one bubble and pairs tool results via toolCallId", async () => {
    const src = new FakeFileSource().add(
      ".claude/projects/-home-user-proj/s1.jsonl",
      [USER, THINKING, TOOL_USE, TOOL_RESULT, FINAL_TEXT].join("\n") + "\n"
    );
    const msgs = await readClaudeSession(src, "-home-user-proj", "s1");

    // NIR→视图模型映射：相邻 assistant 事件（thinking / tool_use / 文本）合并成一个气泡，
    // tool_result 按 toolCallId 配回 toolCalls[].output，不再落成空 user 泡。
    expect(msgs).toHaveLength(2);
    expect(msgs[1].thinking).toBe("Let me check...");
    expect(msgs[1].toolCalls).toHaveLength(1);
    expect(msgs[1].toolCalls?.[0].name).toBe("Read");
    expect(msgs[1].toolCalls?.[0].id).toBe("toolu_01");
    expect(msgs[1].toolCalls?.[0].output).toBe("export const auth = ...");
    expect(msgs[1].content).toBe("Done.");
  });

  it("merges subagent transcripts tagged with agent lane, sorted by timestamp", async () => {
    const TASK_USE = JSON.stringify({
      type: "assistant",
      message: {
        role: "assistant",
        content: { type: "tool_use", id: "task1", name: "Task", input: { description: "调研", subagent_type: "Explore" } },
      },
      uuid: "a-task",
      timestamp: "2026-01-01T00:00:02Z",
    });
    const SUB_USER = JSON.stringify({
      type: "user",
      message: { role: "user", content: "调研一下" },
      uuid: "su1",
      timestamp: "2026-01-01T00:00:01Z",
      isSidechain: true,
      agentId: "aaa",
    });
    const SUB_ASST = JSON.stringify({
      type: "assistant",
      message: { role: "assistant", content: [{ type: "text", text: "调研结果" }] },
      uuid: "sa1",
      timestamp: "2026-01-01T00:00:03Z",
      isSidechain: true,
      agentId: "aaa",
    });

    const src = new FakeFileSource()
      .add(".claude/projects/-home-user-proj/s1.jsonl", [USER, TASK_USE].join("\n") + "\n")
      .add(".claude/projects/-home-user-proj/s1/subagents/agent-aaa.jsonl", [SUB_USER, SUB_ASST].join("\n") + "\n")
      .add(
        ".claude/projects/-home-user-proj/s1/subagents/agent-aaa.meta.json",
        JSON.stringify({ agentType: "Explore", description: "调研", toolUseId: "task1", spawnDepth: 1 })
      );

    const msgs = await readClaudeSession(src, "-home-user-proj", "s1");

    // NIR 消息没有 uuid，id 由映射层生成；断言合并后的时序与泳道归属。
    expect(msgs.map((m) => m.role)).toEqual(["user", "user", "assistant", "assistant"]);
    expect(msgs.map((m) => m.timestamp)).toEqual([...msgs.map((m) => m.timestamp)].sort());
    expect(msgs[0].agent).toBeUndefined();
    expect(msgs[2].agent).toBeUndefined();
    expect(msgs[2].toolCalls?.[0]).toMatchObject({ id: "task1", name: "Task" });
    expect(msgs[1]).toMatchObject({ agent: "aaa", agentLabel: "Explore · 调研", content: "调研一下" });
    expect(msgs[3]).toMatchObject({ agent: "aaa", agentLabel: "Explore · 调研", content: "调研结果" });
    // 主会话与 subagent 文件各自从 claude-0 开始生成 id；合并后必须全局唯一，
    // 否则 React 列表 key 重复、轨迹卡片会叠在一起。
    expect(new Set(msgs.map((m) => m.id)).size).toBe(msgs.length);
  });

  it("marks compaction summaries and surfaces goal/error system events", async () => {
    const COMPACT = JSON.stringify({
      type: "user",
      isCompactSummary: true,
      message: { role: "user", content: "This session is being continued from a previous conversation that ran out of context." },
      uuid: "c1",
      timestamp: "2026-01-01T00:00:02Z",
    });
    const AWAY = JSON.stringify({
      type: "system",
      subtype: "away_summary",
      content: "Goal: finish the work",
      timestamp: "2026-01-01T00:00:03Z",
    });
    const API_ERR = JSON.stringify({
      type: "system",
      subtype: "api_error",
      error: { error: { error: { message: "context exceeded" } } },
      timestamp: "2026-01-01T00:00:04Z",
    });
    const src = new FakeFileSource().add(
      ".claude/projects/-home-user-proj/s1.jsonl",
      [USER, COMPACT, AWAY, API_ERR].join("\n") + "\n"
    );

    const msgs = await readClaudeSession(src, "-home-user-proj", "s1");
    expect(msgs.find((m) => m.content.includes("This session is being continued"))?.event).toBe("compaction");
    expect(msgs.find((m) => m.content === "Goal: finish the work")?.event).toBe("goal");
    expect(msgs.find((m) => m.content.includes("API error"))?.event).toBe("error");
  });

  it("falls back to agent-<id> label when meta.json is missing or malformed", async () => {
    const SUB_USER = JSON.stringify({
      type: "user",
      message: { role: "user", content: "hi" },
      uuid: "su1",
      timestamp: "2026-01-01T00:00:01Z",
    });
    const src = new FakeFileSource()
      .add(".claude/projects/-home-user-proj/s1.jsonl", [USER].join("\n") + "\n")
      .add(".claude/projects/-home-user-proj/s1/subagents/agent-bbb.jsonl", SUB_USER + "\n")
      .add(".claude/projects/-home-user-proj/s1/subagents/agent-bbb.meta.json", "not json{")
      .add(".claude/projects/-home-user-proj/s1/subagents/agent-ccc.jsonl", "garbage line\n" + SUB_USER + "\n");

    const msgs = await readClaudeSession(src, "-home-user-proj", "s1");
    expect(msgs).toHaveLength(3);
    const bbb = msgs.find((m) => m.agent === "bbb");
    const ccc = msgs.find((m) => m.agent === "ccc");
    expect(bbb?.agentLabel).toBe("agent-bbb");
    expect(ccc?.agentLabel).toBe("agent-ccc");
    expect(msgs.filter((m) => !m.agent)).toHaveLength(1);
  });

  it("returns empty when root missing", async () => {
    expect(await listClaudeSessionsAll(new FakeFileSource())).toEqual([]);
  });

  it("reads main session unchanged when subagents dir is absent", async () => {
    const src = new FakeFileSource().add(
      ".claude/projects/-home-user-proj/s1.jsonl",
      [USER, ASST].join("\n") + "\n"
    );
    const msgs = await readClaudeSession(src, "-home-user-proj", "s1");
    expect(msgs).toHaveLength(2);
    expect(msgs.every((m) => m.agent === undefined)).toBe(true);
  });  it("skips an unreadable project dir instead of zeroing the whole tool", async () => {
    class FlakySource extends FakeFileSource {
      async readDir(p: string) {
        if (p.includes("broken")) throw new Error("EPERM");
        return super.readDir(p);
      }
    }
    const src = new FlakySource()
      .add(".claude/projects/-home-user-broken/s0.jsonl", [USER].join("\n") + "\n")
      .add(".claude/projects/-home-user-good/s1.jsonl", [TITLE, USER, ASST].join("\n") + "\n");
    const sessions = await listClaudeSessionsAll(src);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe("s1");
  });
});
