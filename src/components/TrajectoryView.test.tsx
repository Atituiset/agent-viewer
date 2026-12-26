// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// jsdom 没有布局，virtualizer 的 getVirtualItems() 永远为空。测试里让它渲染全部行。
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, getItemKey }: { count: number; getItemKey: (i: number) => unknown }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({
        index: i,
        key: getItemKey ? getItemKey(i) : i,
        start: i * 100,
        size: 90,
      })),
    getTotalSize: () => count * 100,
    measureElement: () => {},
  }),
}));

import TrajectoryView from "./TrajectoryView";
import type { ConversationMessage } from "@/lib/types";

function msg(id: string, partial: Partial<ConversationMessage>): ConversationMessage {
  return {
    id,
    role: "assistant",
    content: "",
    timestamp: "2026-01-01T00:00:00.000Z",
    source: "test",
    ...partial,
  };
}

describe("TrajectoryView", () => {
  it("renders one timeline in order and folds consecutive same-kind actions", () => {
    const messages = [
      msg("u", { role: "user", content: "do it" }),
      msg("a", {
        toolCalls: [
          { name: "Bash", input: { command: "a" }, output: "ok", status: "success" },
          { name: "Bash", input: { command: "b" }, output: "ok", status: "success" },
        ],
      }),
    ];

    render(<TrajectoryView messages={messages} />);

    expect(screen.getByText("do it")).toBeInTheDocument();
    const group = screen.getByText(/Command ×2/);
    expect(group).toBeInTheDocument();
    expect(screen.queryByText("a")).not.toBeInTheDocument();

    fireEvent.click(group);
    expect(screen.getByText("a")).toBeInTheDocument();
    expect(screen.getByText("b")).toBeInTheDocument();
  });

  it("marks subagent runtime branches and external runtimes", () => {
    const messages = [
      msg("a", {
        toolCalls: [
          { name: "Task", input: { description: "explore" }, status: "success" },
          { name: "mcp__github__search_issues", input: { query: "bug" }, status: "success" },
        ],
      }),
      msg("sub", { role: "user", agent: "agent-1", agentLabel: "Explore", content: "subagent work" }),
    ];

    render(<TrajectoryView messages={messages} />);

    expect(screen.getByText("spawns subagent")).toBeInTheDocument();
    expect(screen.getByText("external runtime")).toBeInTheDocument();
    expect(screen.getByText("⑂ Explore")).toBeInTheDocument();
    expect(screen.getByText("subagent work")).toBeInTheDocument();
  });

  it("shows runtime event badges for goal and compaction", () => {
    const messages = [
      msg("s1", { role: "system", content: "Goal: ship v1" }),
      msg("s2", { role: "system", content: "Conversation compacted" }),
    ];

    render(<TrajectoryView messages={messages} />);

    expect(screen.getByText("◆ Goal")).toBeInTheDocument();
    expect(screen.getByText("⊟ Compaction")).toBeInTheDocument();
    expect(screen.getByText("Goal: ship v1")).toBeInTheDocument();
  });

  it("expands a spawning action to reveal the nested subagent session", () => {
    const messages = [
      msg("a1", {
        toolCalls: [{ id: "task1", name: "Task", input: { description: "explore" } }],
      }),
      msg("s1", { role: "user", agent: "agent-1", agentLabel: "Explore", parentToolCallId: "task1", content: "sub work" }),
    ];

    render(<TrajectoryView messages={messages} />);

    expect(screen.getByText("explore")).toBeInTheDocument();
    fireEvent.click(screen.getByText("explore"));
    expect(screen.getAllByText(/Subagent session/).length).toBeGreaterThan(0);
    expect(screen.getByText("sub work")).toBeInTheDocument();
  });

  it("filters down to failed actions", () => {
    const messages = [
      msg("a", {
        toolCalls: [
          { name: "Read", input: { file_path: "src/foo.ts" }, output: "ok", status: "success" },
          { name: "Bash", input: { command: "boom" }, output: "err", status: "error" },
        ],
      }),
    ];

    render(<TrajectoryView messages={messages} />);

    expect(screen.getByText("src/foo.ts")).toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Errors only"));

    expect(screen.queryByText("src/foo.ts")).not.toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();
  });

  it("shows model thinking when the message is expanded", () => {
    const messages = [
      msg("a", { role: "assistant", content: "answer", thinking: "step by step reasoning" }),
    ];

    render(<TrajectoryView messages={messages} />);

    expect(screen.queryByText("step by step reasoning")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("answer"));
    expect(screen.getByText("step by step reasoning")).toBeInTheDocument();
  });

  it("aggregates steps into user turns with per-turn counts", () => {
    const messages = [
      msg("u1", { role: "user", content: "first task" }),
      msg("a1", {
        toolCalls: [{ name: "Bash", input: { command: "ls" }, output: "ok", status: "success" }],
      }),
      msg("u2", { role: "user", content: "second task" }),
      msg("a2", {
        toolCalls: [{ name: "Read", input: { file_path: "x" }, output: "", status: "error" }],
      }),
    ];

    render(<TrajectoryView messages={messages} />);

    expect(screen.getByText("Turn 1")).toBeInTheDocument();
    expect(screen.getByText("Turn 2")).toBeInTheDocument();
    expect(screen.getByText("msg 1 · tool 1 · err 0")).toBeInTheDocument();
    expect(screen.getByText("msg 1 · tool 1 · err 1")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Turn 1"));
    expect(screen.queryByText("first task")).not.toBeInTheDocument();
    expect(screen.getByText("second task")).toBeInTheDocument();
  });

  it("truncates huge sessions to a step budget and expands on demand", () => {
    // 80 轮 × 10 步 = 800 步 > 600 的初始预算：只挂载最近的轮次。
    const messages: ConversationMessage[] = [];
    for (let turn = 0; turn < 80; turn++) {
      messages.push(msg(`u${turn}`, { role: "user", content: `turn-${turn}` }));
      for (let j = 0; j < 9; j++) {
        messages.push(msg(`a${turn}-${j}`, { role: "assistant", content: `body-${turn}-${j}` }));
      }
    }

    render(<TrajectoryView messages={messages} />);

    expect(screen.queryByText("turn-0")).not.toBeInTheDocument();
    expect(screen.getByText("turn-79")).toBeInTheDocument();
    expect(screen.getByText(/steps hidden/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Load earlier turns"));

    // 一页 +2000 步 > 800：全部可见，截断条消失。
    expect(screen.getByText("turn-0")).toBeInTheDocument();
    expect(screen.queryByText(/steps hidden/)).not.toBeInTheDocument();
  });

  it("groups consecutive subagent steps of the same agent into one raised panel", () => {
    const messages = [
      msg("u", { role: "user", content: "go" }),
      msg("s1", { role: "user", agent: "agent-1", agentLabel: "Explore", content: "step one" }),
      msg("s2", { role: "assistant", agent: "agent-1", agentLabel: "Explore", content: "step two" }),
      msg("s3", { role: "user", agent: "agent-2", agentLabel: "Plan", content: "other branch" }),
    ];

    render(<TrajectoryView messages={messages} />);

    // 同 agent 的连续两步合成一个面板；换 agent 后另起一个。
    expect(screen.getByText("Subagent session (2 steps)")).toBeInTheDocument();
    expect(screen.getByText("Subagent session (1 steps)")).toBeInTheDocument();
    expect(screen.getByText("step one")).toBeInTheDocument();
    expect(screen.getByText("step two")).toBeInTheDocument();
    expect(screen.getByText("other branch")).toBeInTheDocument();
  });

  it("renders skill and subagent action cards with raised styling", () => {
    const messages = [
      msg("a", {
        toolCalls: [
          { name: "Skill", input: { skill: "pdf" }, status: "success" },
          { name: "Task", input: { description: "explore" }, status: "success" },
        ],
      }),
    ];

    render(<TrajectoryView messages={messages} />);

    for (const label of ["✦ Skill", /Task/]) {
      const chip = screen.getByText(label);
      const card = chip.closest("div.rounded-lg.border");
      expect(card).not.toBeNull();
      expect(card?.className).toContain("shadow-lg");
    }
  });

  it("defaults to summaries and collapses everything with one button", () => {
    const messages = [
      msg("u", { role: "user", content: "a long user message" }),
      msg("a", {
        toolCalls: [{ name: "Bash", input: { command: "ls -la" }, output: "ok", status: "success" }],
      }),
    ];

    render(<TrajectoryView messages={messages} />);

    // 默认折叠：只显示摘要，不展开详情。
    expect(screen.getByText("a long user message")).toBeInTheDocument();
    expect(screen.getByText("ls -la")).toBeInTheDocument();
    expect(screen.queryByText("Input")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("a long user message"));
    expect(screen.getByText("▴ Collapse")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Collapse all"));
    // Collapsing everything also hides the turn bodies, leaving only headers.
    expect(screen.queryByText("a long user message")).not.toBeInTheDocument();
    expect(screen.getByText("Turn 1")).toBeInTheDocument();

    // Expanding turns restores bodies, but the step details were reset.
    fireEvent.click(screen.getByText("Expand all"));
    expect(screen.getByText("a long user message")).toBeInTheDocument();
    expect(screen.queryByText("Input")).not.toBeInTheDocument();
  });
});