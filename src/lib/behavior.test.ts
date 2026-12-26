import { describe, it, expect } from "vitest";
import { classifyTool, buildTrajectory, messageEvent } from "./behavior";
import type { ConversationMessage, ToolCall } from "./types";

function msg(
  id: string,
  partial: Partial<ConversationMessage> & { role: ConversationMessage["role"] }
): ConversationMessage {
  return {
    id,
    content: "",
    timestamp: "2026-01-01T00:00:00.000Z",
    source: "test",
    ...partial,
  };
}

function call(name: string, input: Record<string, unknown> = {}): ToolCall {
  return { name, input };
}

describe("classifyTool", () => {
  it("normalizes shell aliases and extracts the command", () => {
    expect(classifyTool("Bash", { command: "npm test" })).toMatchObject({
      kind: "command",
      summary: "npm test",
    });
    expect(classifyTool("exec_command", { cmd: "ls -la" })).toMatchObject({
      kind: "command",
      summary: "ls -la",
    });
    expect(classifyTool("run_terminal_cmd", { command: "pwd" }).kind).toBe("command");
  });

  it("extracts file paths for read/edit/write", () => {
    expect(classifyTool("Edit", { file_path: "src/a.ts", old_string: "a" })).toMatchObject({
      kind: "edit",
      summary: "src/a.ts",
    });
    expect(classifyTool("Read", { path: "README.md" }).summary).toBe("README.md");
    expect(classifyTool("Write", { filePath: "out.txt", content: "x" }).kind).toBe("write");
  });

  it("splits MCP names into server/tool", () => {
    expect(classifyTool("mcp__github__search_issues", { query: "bug" })).toMatchObject({
      kind: "mcp",
      label: "github/search_issues",
      summary: "bug",
    });
  });

  it("keeps skill and subagent names in the summary", () => {
    expect(classifyTool("Skill", { skill: "grill-me" })).toMatchObject({
      kind: "skill",
      summary: "grill-me",
    });
    expect(classifyTool("Task", { description: "调研解析器", subagent_type: "Explore" })).toMatchObject({
      kind: "subagent",
      summary: "调研解析器",
    });
  });

  it("classifies task/goal/plan/agent-control tools", () => {
    expect(classifyTool("TaskCreate", { description: "build it" })).toMatchObject({ kind: "task", summary: "build it" });
    expect(classifyTool("UpdateGoal", { objective: "ship v1" })).toMatchObject({ kind: "goal", summary: "ship v1" });
    expect(classifyTool("EnterPlanMode", {}).kind).toBe("plan");
    expect(classifyTool("AskUserQuestion", { question: "which?" })).toMatchObject({ kind: "ask", summary: "which?" });
    expect(classifyTool("ReadMediaFile", { path: "a.png" }).kind).toBe("media");
    expect(classifyTool("CronCreate", { cron: "0 9 * * *" }).kind).toBe("workflow");
    expect(classifyTool("send_message", { agentId: "a1" }).kind).toBe("agentctl");
    expect(classifyTool("StructuredOutput", { name: "schema" }).kind).toBe("structured");
    expect(classifyTool("LS", { path: "/tmp" }).kind).toBe("list");
    expect(classifyTool("delete_file", { path: "x" }).kind).toBe("delete");
    expect(classifyTool("remember", { content: "note" }).kind).toBe("memory");
  });

  it("degrades unknown tools instead of dropping them", () => {
    const info = classifyTool("SomeBrandNewTool", { foo: "bar" });
    expect(info.kind).toBe("unknown");
    expect(info.label).toBe("SomeBrandNewTool");
    expect(info.summary).toContain("bar");
  });
});

describe("messageEvent", () => {
  it("recognizes compaction, goal, permission and error system messages", () => {
    expect(messageEvent(msg("a", { role: "user", content: "This session is being continued from a previous conversation..." }))).toBe("compaction");
    expect(messageEvent(msg("b", { role: "system", content: "Conversation compacted" }))).toBe("compaction");
    expect(messageEvent(msg("c", { role: "system", content: "Goal: ship the viewer" }))).toBe("goal");
    expect(messageEvent(msg("d", { role: "system", content: "Permission denied for Bash" }))).toBe("permission");
    expect(messageEvent(msg("e", { role: "system", content: "API error: context exceeded" }))).toBe("error");
    expect(messageEvent(msg("f", { role: "system", content: "Unknown command: /foo" }))).toBe("system");
  });

  it("keeps parser-provided events and ignores ordinary user messages", () => {
    expect(messageEvent(msg("a", { role: "user", content: "hello", event: "goal" }))).toBe("goal");
    expect(messageEvent(msg("b", { role: "user", content: "hello" }))).toBeUndefined();
  });
});

describe("buildTrajectory", () => {
  it("interleaves messages and tool actions in transcript order", () => {
    const steps = buildTrajectory([
      msg("u1", { role: "user", content: "do it" }),
      msg("a1", { role: "assistant", toolCalls: [call("Bash", { command: "ls" })] }),
      msg("a2", { role: "assistant", content: "done" }),
    ]);
    expect(steps.map((s) => s.type)).toEqual(["message", "action", "message"]);
    const action = steps[1];
    expect(action.type === "action" && action.action.info.kind).toBe("command");
  });

  it("folds consecutive same-kind actions, including across messages", () => {
    const steps = buildTrajectory([
      msg("a1", { role: "assistant", toolCalls: [call("Bash", { command: "a" })] }),
      msg("a2", { role: "assistant", toolCalls: [call("Bash", { command: "b" })] }),
      msg("a3", { role: "assistant", toolCalls: [call("Bash", { command: "c" })] }),
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0].type).toBe("group");
    if (steps[0].type === "group") {
      expect(steps[0].kind).toBe("command");
      expect(steps[0].actions).toHaveLength(3);
    }
  });

  it("breaks a group when narration intervenes", () => {
    const steps = buildTrajectory([
      msg("a1", { role: "assistant", toolCalls: [call("Bash", { command: "a" })] }),
      msg("a2", { role: "assistant", content: "now reading" }),
      msg("a3", { role: "assistant", toolCalls: [call("Bash", { command: "b" })] }),
    ]);
    expect(steps.map((s) => s.type)).toEqual(["action", "message", "action"]);
  });

  it("does not fold actions across different agent lanes", () => {
    const steps = buildTrajectory([
      msg("a1", { role: "assistant", toolCalls: [call("Bash", { command: "main" })] }),
      msg("a2", {
        role: "assistant",
        agent: "agent-1",
        agentLabel: "Explore",
        toolCalls: [call("Bash", { command: "sub" })],
      }),
    ]);
    expect(steps.map((s) => s.type)).toEqual(["action", "action"]);
  });

  it("keeps runtime handshake messages out of the main trajectory", () => {
    const steps = buildTrajectory([
      msg("r", { role: "system", content: "You are an agent.", runtime: { kind: "handshake" } }),
      msg("u", { role: "user", content: "hello" }),
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ type: "message" });
  });

  it("carries message-level events onto trajectory steps", () => {
    const steps = buildTrajectory([msg("s", { role: "system", content: "Goal: ship v1" })]);
    expect(steps[0]).toMatchObject({ type: "message", event: "goal" });
  });

  it("nests subagent steps under their spawning action", () => {
    const steps = buildTrajectory([
      msg("a1", {
        role: "assistant",
        toolCalls: [{ id: "task1", name: "Task", input: { description: "explore" } }],
      }),
      msg("s1", { role: "user", agent: "agent-1", agentLabel: "Explore", parentToolCallId: "task1", content: "sub work" }),
      msg("a2", { role: "assistant", content: "done" }),
    ]);
    const spawn = steps.find((s) => s.type === "action" && s.action.tool.id === "task1");
    expect(spawn?.type).toBe("action");
    if (spawn?.type === "action") {
      expect(spawn.children).toHaveLength(1);
      expect(spawn.children?.[0]).toMatchObject({ type: "message" });
    }
    expect(steps.some((s) => s.type === "message" && s.message.id === "s1")).toBe(false);
  });

  it("links Kimi subagents by agent_id in the Agent result", () => {
    const steps = buildTrajectory([
      msg("a1", {
        role: "assistant",
        toolCalls: [{ id: "tool1", name: "Agent", spawnedAgentId: "agent-0", input: { description: "explore" } }],
      }),
      msg("s1", { role: "user", agent: "agent-0", agentLabel: "explore", content: "sub work" }),
    ]);
    const spawn = steps.find((s) => s.type === "action" && s.action.tool.id === "tool1");
    if (spawn?.type === "action") expect(spawn.children).toHaveLength(1);
    else throw new Error("spawn missing");
  });

  it("keeps a single action as an action step, not a one-item group", () => {
    const steps = buildTrajectory([
      msg("a1", { role: "assistant", toolCalls: [call("Read", { file_path: "x" })] }),
    ]);
    expect(steps[0].type).toBe("action");
  });
});