import { describe, it, expect } from "vitest";
import { buildTrajectory } from "./behavior";
import { buildTrajectoryHtml, buildTrajectoryJsonl, buildTrajectoryMarkdown } from "./trajectory-export";
import type { ConversationMessage } from "./types";

function messages(): ConversationMessage[] {
  return [
    { id: "u", role: "user", content: "do it", timestamp: "2026-01-01T00:00:00.000Z", source: "test" },
    {
      id: "a",
      role: "assistant",
      content: "ok",
      timestamp: "2026-01-01T00:00:01.000Z",
      source: "test",
      model: "test-model",
      toolCalls: [
        { name: "Bash", input: { command: "ls" }, output: "file.txt", status: "success" },
        { name: "Bash", input: { command: "pwd" }, output: "/tmp", status: "success" },
        { name: "Read", input: { file_path: "x.json" }, output: '{"x":1}', status: "success" },
      ],
    },
  ];
}

describe("buildTrajectoryJsonl", () => {
  it("emits a meta line and flattens grouped actions into individual events", () => {
    const lines = buildTrajectoryJsonl(buildTrajectory(messages()), {
      title: "T",
      sessionId: "s1",
      tool: "Claude",
      exportedAt: "2026-01-01T00:00:02.000Z",
    })
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));

    expect(lines[0]).toMatchObject({ type: "meta", title: "T", sessionId: "s1", tool: "Claude" });
    expect(lines[1]).toMatchObject({ type: "message", role: "user", content: "do it" });
    expect(lines[2]).toMatchObject({ type: "message", role: "assistant", content: "ok" });
    expect(lines[3]).toMatchObject({ type: "action", kind: "command", name: "Bash", group: "command", groupSize: 2 });
    expect(lines[4]).toMatchObject({ type: "action", kind: "command", name: "Bash", group: "command", groupSize: 2 });
    expect(lines[5]).toMatchObject({ type: "action", kind: "read", name: "Read" });
    expect(lines[5].group).toBeUndefined();
  });
});

it("includes message-level runtime events", () => {
    const msgs = [
      ...messages(),
      { id: "s", role: "system" as const, content: "Goal: ship v1", timestamp: "2026-01-01T00:00:03.000Z", source: "test", event: "goal" as const },
    ];
    const lines = buildTrajectoryJsonl(buildTrajectory(msgs), {})
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines.find((l) => l.type === "message" && l.event === "goal")).toMatchObject({
      role: "system",
      content: "Goal: ship v1",
      event: "goal",
    });

    const md = buildTrajectoryMarkdown(buildTrajectory(msgs), {});
    expect(md).toContain("Event: Goal");
  });

it("exports nested subagent sessions with depth", () => {
    const msgs = [
      { id: "a1", role: "assistant" as const, content: "", timestamp: "2026-01-01T00:00:00.000Z", source: "test", toolCalls: [{ id: "task1", name: "Task", input: { description: "explore" } }] },
      { id: "s1", role: "user" as const, agent: "agent-1", agentLabel: "Explore", parentToolCallId: "task1", content: "sub work", timestamp: "2026-01-01T00:00:01.000Z", source: "test" },
    ];
    const steps = buildTrajectory(msgs);
    const lines = buildTrajectoryJsonl(steps, {})
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines.find((l) => l.type === "message" && l.content === "sub work")).toMatchObject({ depth: 1, agent: "agent-1" });

    const md = buildTrajectoryMarkdown(steps, {});
    expect(md).toContain("Subagent session (1 steps)");
    expect(md).toContain("sub work");
  });

describe("buildTrajectoryMarkdown", () => {
  it("renders a readable timeline with grouped headings and fenced JSON", () => {
    const md = buildTrajectoryMarkdown(buildTrajectory(messages()), {
      title: "My Session",
      tool: "Claude",
      model: "test-model",
      exportedAt: "2026-01-01T00:00:02.000Z",
    });

    expect(md).toContain("# My Session");
    expect(md).toContain("- **Tool:** Claude");
    expect(md).toContain("## user · 2026-01-01T00:00:00.000Z");
    expect(md).toContain("## Command ×2");
    expect(md).toContain("### Command · Bash");
    expect(md).toContain("```json");
    expect(md).toContain("<details><summary>Input</summary>");
    expect(md).toContain("<details><summary>Output</summary>");
  });

  it("uses a longer fence when the content contains backticks", () => {
    const msg: ConversationMessage = {
      id: "a",
      role: "assistant",
      content: "",
      timestamp: "2026-01-01T00:00:00.000Z",
      source: "test",
      toolCalls: [{ name: "Bash", input: { command: "a" }, output: "```\nraw\n```", status: "success" }],
    };
    const md = buildTrajectoryMarkdown(buildTrajectory([msg]), {});
    expect(md).toContain("````text");
  });
});

describe("buildTrajectoryHtml", () => {
  it("escapes untrusted transcript content and stays self-contained", () => {
    const msgs: ConversationMessage[] = [
      {
        id: "u",
        role: "user",
        content: '<script>alert("x")</script>',
        timestamp: "2026-01-01T00:00:00.000Z",
        source: "test",
      },
      {
        id: "a",
        role: "assistant",
        content: "",
        timestamp: "2026-01-01T00:00:01.000Z",
        source: "test",
        toolCalls: [
          { name: "Bash", input: { command: "echo <hi> & bye" }, output: "<b>done</b>", status: "success" },
        ],
      },
    ];
    const html = buildTrajectoryHtml(buildTrajectory(msgs), {
      title: "<Title>",
      sessionId: "s1",
      exportedAt: "2026-01-01T00:00:02.000Z",
    });

    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("&lt;Title&gt;");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).not.toContain('<script>alert("x")');
    expect(html).toContain("echo &lt;hi&gt; &amp; bye");
    expect(html).toContain("&lt;b&gt;done&lt;/b&gt;");
    expect(html).toContain("<style>");
    expect(html).not.toContain("<link");
    expect(html).not.toContain("<script src");
  });
});