// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import RuntimePanel from "./RuntimePanel";
import type { ConversationMessage } from "@/lib/types";

function event(id: string, partial: Partial<ConversationMessage>): ConversationMessage {
  return {
    id,
    role: "system",
    content: "",
    timestamp: "2026-01-01T00:00:00.000Z",
    source: "test",
    ...partial,
  };
}

describe("RuntimePanel", () => {
  it("is collapsed by default and shows handshakes and dynamic MCP events when opened", () => {
    const events = [
      event("h", {
        content: "You are an agent.",
        runtime: {
          kind: "handshake",
          detail: { provider: "openai", systemPromptHash: "abcdef0123456789" },
        },
      }),
      event("m", {
        content: "foo/bar",
        runtime: { kind: "mcp-register", detail: { tool: "mcp__foo__bar" } },
      }),
    ];

    render(<RuntimePanel events={events} />);

    expect(screen.getByText("Runtime")).toBeInTheDocument();
    expect(screen.queryByText("LLM handshake")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Runtime"));

    expect(screen.getByText("LLM handshake")).toBeInTheDocument();
    expect(screen.getByText("MCP registered")).toBeInTheDocument();
    expect(screen.getByText(/Prompt text/)).toBeInTheDocument();
  });
});