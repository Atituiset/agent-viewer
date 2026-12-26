// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Home from "./page";
import { setLocale } from "@/components/i18n";
import type { ConversationMessage, DetectedTool, MachineConfig, ToolSession } from "@/lib/types";

const machine: MachineConfig = {
  id: "local",
  name: "dev",
  host: "localhost",
  user: "dev",
  port: 22,
  type: "local",
  authMethod: "sshKey",
  status: "online",
};

const tool: DetectedTool = {
  id: "claude-code",
  name: "Claude Code",
  icon: "C",
  color: "#f97316",
  description: "Claude sessions",
  sessionCount: 1,
  detected: true,
};

const session: ToolSession = {
  id: "s1",
  title: "Original question",
  projectPath: "-home-dev-project",
  project: "project",
  createdAt: "2026-01-01T00:00:00Z",
  messageCount: 2,
};

const messages: ConversationMessage[] = [
  { id: "u1", role: "user", content: "Fix remote refresh", timestamp: "2026-01-01T00:00:00Z", source: "test" },
  { id: "a1", role: "assistant", content: "Fixed it.", timestamp: "2026-01-01T00:01:00Z", source: "test" },
];

beforeEach(() => {
  setLocale("en");
  const generate = vi.fn().mockResolvedValue({
    data: {
      cached: false,
      summary: {
        title: "Fix remote session refresh",
        summary: "Investigated remote refresh and fixed the stale polling state.",
        generatedAt: "2026-01-01T00:02:00Z",
        model: "local-model",
      },
    },
  });
  const api = {
    app: { meta: vi.fn().mockResolvedValue({ data: { version: "test", packaged: false } }) },
    clipboard: { writeText: vi.fn() },
    machines: { list: vi.fn().mockResolvedValue({ data: [machine] }) },
    tools: {
      meta: vi.fn().mockResolvedValue({ data: [{ id: tool.id, name: tool.name, requiresProjectPath: true }] }),
      detect: vi.fn().mockResolvedValue({ data: [tool] }),
    },
    sessions: {
      list: vi.fn().mockResolvedValue({ data: [session] }),
      read: vi.fn().mockResolvedValue({ data: messages }),
      stamp: vi.fn().mockResolvedValue({ data: "stamp" }),
    },
    summaries: {
      settings: {
        get: vi.fn().mockResolvedValue({
          data: { enabled: true, baseUrl: "http://127.0.0.1:11434/v1", model: "local-model", hasApiKey: false, allowExternal: false },
        }),
        save: vi.fn(),
      },
      generate,
    },
  };
  Object.defineProperty(window, "api", { configurable: true, value: api });
});

describe("session summary workflow", () => {
  it("generates on open and updates the conversation, list state and tab title", async () => {
    render(<Home />);

    await userEvent.click(await screen.findByRole("button", { name: "dev (dev@localhost:22)" }));
    await userEvent.click(await screen.findByRole("button", { name: "Claude Code — 1 sessions" }));
    await userEvent.click(await screen.findByRole("button", { name: "Original question" }));

    expect(await screen.findByText("Investigated remote refresh and fixed the stale polling state.")).toBeInTheDocument();
    expect((await screen.findAllByText("Fix remote session refresh")).length).toBeGreaterThan(1);
    expect(window.api.summaries.generate).toHaveBeenCalledWith({
      machineId: "local",
      toolId: "claude-code",
      sessionId: "s1",
      projectPath: "-home-dev-project",
    }, messages, false);
  });
});
