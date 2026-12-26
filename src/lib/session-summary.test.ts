import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { createServer } from "http";
import type { AddressInfo } from "net";
import {
  applyCachedSummaries,
  buildSummaryTranscript,
  generateSessionSummary,
  getSummarySettings,
  saveSummarySettings,
} from "./session-summary";
import type { ConversationMessage, SessionIdentity, ToolSession } from "./types";

const identity: SessionIdentity = {
  machineId: "local",
  toolId: "claude-code",
  sessionId: "s1",
  projectPath: "-home-user-project",
};

function message(id: string, role: ConversationMessage["role"], content: string): ConversationMessage {
  return { id, role, content, timestamp: "2026-01-01T00:00:00Z", source: "test" };
}

function modelResponse(title = "Fix SSH refresh", summary = "Investigated SSH refresh. Fixed polling and verified remote sessions.") {
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ title, summary }) } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "av-summary-"));
  process.env.AGENT_VIEWER_CONFIG_DIR = dir;
  saveSummarySettings({
    enabled: true,
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "local-model",
    allowExternal: false,
  });
});

describe("session summary generation", () => {
  it("generates structured metadata and excludes thinking, tool output and subagents", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(modelResponse());
    const messages = [
      message("u1", "user", "Fix remote session refresh"),
      {
        ...message("a1", "assistant", "I found the stale polling state."),
        thinking: "private reasoning",
        toolCalls: [{ name: "Read", input: { path: "secret.ts" }, output: "secret tool output" }],
      },
      { ...message("sub", "user", "subagent secret"), agent: "agent-1" },
    ];

    const result = await generateSessionSummary(identity, messages, { fetchImpl });

    expect(result.cached).toBe(false);
    expect(result.summary.title).toBe("Fix SSH refresh");
    const body = String(fetchImpl.mock.calls[0][1]?.body);
    expect(body).toContain("Fix remote session refresh");
    expect(body).toContain("stale polling state");
    expect(body).not.toContain("private reasoning");
    expect(body).not.toContain("secret tool output");
    expect(body).not.toContain("subagent secret");
  });

  it("calls a real local OpenAI-compatible chat completions endpoint", async () => {
    let requestPath = "";
    let requestBody = "";
    const server = createServer((request, response) => {
      requestPath = request.url || "";
      request.setEncoding("utf-8");
      request.on("data", (chunk) => { requestBody += chunk; });
      request.on("end", () => {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ title: "Local result", summary: "Generated over HTTP." }) } }],
        }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    saveSummarySettings({
      enabled: true,
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: "local-model",
      allowExternal: false,
    });

    try {
      const result = await generateSessionSummary(identity, [message("u1", "user", "Hello over HTTP")]);
      expect(result.summary.title).toBe("Local result");
      expect(requestPath).toBe("/v1/chat/completions");
      expect(requestBody).toContain("Hello over HTTP");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("reuses the persistent cache until messages or model change", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => modelResponse());
    const messages = [message("u1", "user", "Summarize this")];

    const first = await generateSessionSummary(identity, messages, { fetchImpl });
    const second = await generateSessionSummary(identity, messages, { fetchImpl });
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await generateSessionSummary(identity, [...messages, message("a1", "assistant", "Done")], { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    saveSummarySettings({
      enabled: true,
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "different-model",
      allowExternal: false,
    });
    await generateSessionSummary(identity, messages, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("merges cached metadata without changing original titles", async () => {
    await generateSessionSummary(identity, [message("u1", "user", "Summarize this")], {
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(modelResponse()),
    });
    const original: ToolSession = {
      id: "s1",
      title: "Original title",
      projectPath: identity.projectPath,
      createdAt: "2026-01-01T00:00:00Z",
      messageCount: 1,
    };

    const [merged] = applyCachedSummaries([original], identity.machineId, identity.toolId);
    expect(merged.title).toBe("Original title");
    expect(merged.generatedTitle).toBe("Fix SSH refresh");
    expect(merged.summary).toContain("Fixed polling");
  });

  it("allows manual generation while automatic generation is disabled", async () => {
    saveSummarySettings({
      enabled: false,
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "local-model",
      allowExternal: false,
    });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(modelResponse());
    const messages = [message("u1", "user", "Hello")];

    await expect(generateSessionSummary(identity, messages, { fetchImpl }))
      .rejects.toThrow("Automatic summary generation is disabled");
    expect(fetchImpl).not.toHaveBeenCalled();

    const result = await generateSessionSummary(identity, messages, { fetchImpl, force: true });
    expect(result.summary.title).toBe("Fix SSH refresh");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("requires separate consent before using a non-local endpoint", async () => {
    saveSummarySettings({
      enabled: true,
      baseUrl: "https://api.example.com/v1",
      model: "hosted-model",
      allowExternal: false,
      apiKey: "secret-key",
    });
    const fetchImpl = vi.fn<typeof fetch>();

    await expect(generateSessionSummary(identity, [message("u1", "user", "Hello")], { fetchImpl }))
      .rejects.toThrow("explicit permission");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(getSummarySettings()).toEqual(expect.objectContaining({ hasApiKey: true }));
    expect(getSummarySettings()).not.toHaveProperty("apiKey");
  });

  it("preserves an existing API key when unrelated settings change", async () => {
    saveSummarySettings({
      enabled: true,
      baseUrl: "https://api.example.com/v1",
      model: "hosted-model",
      allowExternal: true,
      apiKey: "secret-key",
    });
    saveSummarySettings({
      enabled: true,
      baseUrl: "https://api.example.com/v1",
      model: "new-model",
      allowExternal: true,
    });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(modelResponse());

    await generateSessionSummary(identity, [message("u1", "user", "Hello")], { fetchImpl });
    expect(fetchImpl.mock.calls[0][1]?.headers).toEqual(expect.objectContaining({
      Authorization: "Bearer secret-key",
    }));
  });

  it("keeps the first request and recent messages in long sessions", () => {
    const messages = Array.from({ length: 60 }, (_, index) =>
      message(`m${index}`, index % 2 ? "assistant" : "user", `message-${index}`)
    );
    const transcript = buildSummaryTranscript(messages);
    expect(transcript).toContain("message-0");
    expect(transcript).toContain("message-59");
    expect(transcript).toContain("30 middle messages omitted");
    expect(transcript).not.toContain("message-30");
  });
});
