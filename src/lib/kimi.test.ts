import { describe, it, expect } from "vitest";
import { FakeFileSource } from "../../electron/fs-source/fake";
import type { FileSource } from "../../electron/fs-source/types";
import { listKimiSessions, readKimiSession } from "./kimi";

const SESS = "session_11111111-2222-3333-4444-555555555555";
const BASE = `.kimi-code/sessions/wd_proj-a1b2c3d4e5f6/${SESS}`;

const STATE = JSON.stringify({
  id: SESS,
  cwd: "/home/u/Projects/proj",
  title: "看下这个代码仓",
  archived: false,
  createdAt: 1787754354825,
  updatedAt: 1787807446734,
});

const WIRE = [
  JSON.stringify({ type: "metadata", protocol_version: "1.5", created_at: 1787754354863 }),
  JSON.stringify({ type: "context.append_message", agentId: "main", message: { role: "user", content: [{ type: "text", text: "你好" }] }, time: 1787754354972 }),
  JSON.stringify({ type: "context.append_loop_event", agentId: "main", event: { type: "content.part", part: { type: "think", think: "用户在打招呼" } }, time: 1787754354984 }),
  JSON.stringify({ type: "context.append_loop_event", agentId: "main", event: { type: "content.part", part: { type: "text", text: "你好！有什么可以帮你？" } }, time: 1787754355000 }),
  JSON.stringify({ type: "context.append_loop_event", agentId: "main", event: { type: "tool.call", toolCallId: "tool_1", name: "Read", args: { path: "README.md" } }, time: 1787754355010 }),
  JSON.stringify({ type: "context.append_loop_event", agentId: "main", event: { type: "tool.result", toolCallId: "tool_1", result: { output: "# README" } }, time: 1787754355100 }),
  JSON.stringify({ type: "context.append_message", agentId: "main", message: { role: "user", content: [{ type: "text", text: "继续" }] }, time: 1787754356000 }),
  JSON.stringify({ type: "context.append_loop_event", agentId: "main", event: { type: "content.part", part: { type: "text", text: "好的。" } }, time: 1787754356100 }),
].join("\n") + "\n";

describe("kimi parser", () => {
  it("lists sessions from state.json with project cwd", async () => {
    const src = new FakeFileSource()
      .add(`${BASE}/state.json`, STATE)
      .add(`${BASE}/agents/main/wire.jsonl`, WIRE);
    const sessions = await listKimiSessions(src);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe(SESS);
    expect(sessions[0].title).toBe("看下这个代码仓");
    expect(sessions[0].project).toBe("/home/u/Projects/proj");
    expect(sessions[0].messageCount).toBe(8);
  });

  it("lists migrated ses_* sessions and arbitrary session dir names", async () => {
    // Kimi 旧版迁移写出的是 ses_<uuid>；某些版本/工具也可能用别的目录名。
    // 目录名不应成为发现条件——只要 state.json 可解析就是会话。
    const SES = "ses_11111111-2222-3333-4444-555555555555";
    const ARBITRARY = "license.1.2.1";
    const WD = ".kimi-code/sessions/wd_license-review-skills-v1.2.1_a02ec738789d";
    const state = (id: string) =>
      JSON.stringify({ id, cwd: "/p", title: id, archived: false, createdAt: 1, updatedAt: 1 });
    const src = new FakeFileSource()
      .add(`${WD}/${SES}/state.json`, state(SES))
      .add(`${WD}/${SES}/agents/main/wire.jsonl`, WIRE)
      .add(`${WD}/${ARBITRARY}/state.json`, state(ARBITRARY))
      .add(`${WD}/${ARBITRARY}/agents/main/wire.jsonl`, WIRE);
    const sessions = await listKimiSessions(src);
    expect(sessions.map((s) => s.id).sort()).toEqual([SES, ARBITRARY].sort());
  });

  it("skips archived sessions", async () => {
    const src = new FakeFileSource()
      .add(`${BASE}/state.json`, JSON.stringify({ ...JSON.parse(STATE), archived: true }))
      .add(`${BASE}/agents/main/wire.jsonl`, WIRE);
    expect(await listKimiSessions(src)).toEqual([]);
  });

  it("sorts by updatedAt (last activity), not createdAt, so long-running sessions float up", async () => {
    const OLD_BUT_ACTIVE = "session_aaaaaaaa-0000-0000-0000-000000000000";
    const NEW_BUT_IDLE = "session_bbbbbbbb-0000-0000-0000-000000000000";
    const WD = ".kimi-code/sessions/wd_proj-a1b2c3d4e5f6";
    const state = (id: string, createdAt: number, updatedAt: number) =>
      JSON.stringify({ id, cwd: "/p", title: id.slice(8, 12), archived: false, createdAt, updatedAt });
    const src = new FakeFileSource()
      .add(`${WD}/${OLD_BUT_ACTIVE}/state.json`, state(OLD_BUT_ACTIVE, 1000, 9000))
      .add(`${WD}/${OLD_BUT_ACTIVE}/agents/main/wire.jsonl`, WIRE)
      .add(`${WD}/${NEW_BUT_IDLE}/state.json`, state(NEW_BUT_IDLE, 5000, 5000))
      .add(`${WD}/${NEW_BUT_IDLE}/agents/main/wire.jsonl`, WIRE);
    const sessions = await listKimiSessions(src);
    expect(sessions.map((s) => s.id)).toEqual([OLD_BUT_ACTIVE, NEW_BUT_IDLE]);
    expect(sessions[0].createdAt).toBe(new Date(9000).toISOString());
  });

  it("falls back to per-file reads when batch methods are unavailable", async () => {
    // local/wsl source 未实现批量接口：包一层只暴露基础方法，走逐会话三连的回退路径。
    const bare = new FakeFileSource()
      .add(`${BASE}/state.json`, STATE)
      .add(`${BASE}/agents/main/wire.jsonl`, WIRE);
    const src: FileSource = {
      kind: "local",
      home: bare.home,
      exists: (p) => bare.exists(p),
      readDir: (p) => bare.readDir(p),
      readFile: (p) => bare.readFile(p),
      readFileBuffer: (p) => bare.readFileBuffer(p),
      stat: (p) => bare.stat(p),
      readHead: (p, n) => bare.readHead(p, n),
      lineCount: (p) => bare.lineCount(p),
    };
    const sessions = await listKimiSessions(src);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe(SESS);
    expect(sessions[0].messageCount).toBe(8);
  });

  it("counts sessions missing state.json or wire.jsonl via the batch path", async () => {
    // 批量路径：state.json 缺失的会话跳过；wire.jsonl 缺失计 0（与回退路径同语义）。
    const BARE = "session_cccccccc-0000-0000-0000-000000000000";
    const WD = ".kimi-code/sessions/wd_proj-a1b2c3d4e5f6";
    const src = new FakeFileSource()
      .add(`${WD}/${SESS}/state.json`, STATE)
      .add(`${WD}/${SESS}/agents/main/wire.jsonl`, WIRE)
      .add(`${WD}/${BARE}/agents/main/wire.jsonl`, WIRE); // 无 state.json
    const sessions = await listKimiSessions(src);
    expect(sessions).toHaveLength(1);
    // FakeFileSource 实现了批量接口，走到的一定是批量分支。
    expect(sessions[0].id).toBe(SESS);
  });

  it("reads user messages and accumulates assistant loop events", async () => {
    const src = new FakeFileSource()
      .add(`${BASE}/state.json`, STATE)
      .add(`${BASE}/agents/main/wire.jsonl`, WIRE);
    const msgs = await readKimiSession(src, SESS);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(msgs[0].content).toBe("你好");
    expect(msgs[1].content).toBe("你好！有什么可以帮你？");
    expect(msgs[1].thinking).toBe("用户在打招呼");
    expect(msgs[1].toolCalls).toHaveLength(1);
    expect(msgs[1].toolCalls?.[0].name).toBe("Read");
    expect(msgs[1].toolCalls?.[0].input).toEqual({ path: "README.md" });
    expect(msgs[1].toolCalls?.[0].output).toBe("# README");
    expect(msgs[3].content).toBe("好的。");
  });

  it("merges subagent wires tagged by agent and sorted by timestamp", async () => {
    const SUB_WIRE = [
      JSON.stringify({ type: "metadata", protocol_version: "1.5", created_at: 1787754354900 }),
      JSON.stringify({ type: "profile.bind", agentId: "agent-0", modelAlias: "kimi-code/k3", profileName: "explore", thinkingEffort: "high" }),
      JSON.stringify({ type: "context.append_message", agentId: "agent-0", message: { role: "user", content: [{ type: "text", text: "探索一下代码" }] }, time: 1787754355200 }),
      JSON.stringify({ type: "context.append_loop_event", agentId: "agent-0", event: { type: "content.part", part: { type: "text", text: "找到了相关文件。" } }, time: 1787754355300 }),
    ].join("\n") + "\n";
    const src = new FakeFileSource()
      .add(`${BASE}/state.json`, STATE)
      .add(`${BASE}/agents/main/wire.jsonl`, WIRE)
      .add(`${BASE}/agents/agent-0/wire.jsonl`, SUB_WIRE);
    const msgs = await readKimiSession(src, SESS);
    // 按 timestamp 升序合并：agent-0 的 user/assistant 插在 main 第 2 个 user 之前。
    expect(msgs.map((m) => [m.role, m.agent ?? "main"])).toEqual([
      ["user", "main"],
      ["assistant", "main"],
      ["user", "agent-0"],
      ["assistant", "agent-0"],
      ["user", "main"],
      ["assistant", "main"],
    ]);
    expect(msgs.map((m) => m.timestamp)).toEqual([...msgs.map((m) => m.timestamp)].sort());
    const sub = msgs.filter((m) => m.agent === "agent-0");
    expect(sub).toHaveLength(2);
    for (const m of sub) expect(m.agentLabel).toBe("explore · agent-0");
    expect(sub[0].content).toBe("探索一下代码");
    expect(sub[1].content).toBe("找到了相关文件。");
    const mainMsgs = msgs.filter((m) => !m.agent);
    expect(mainMsgs).toHaveLength(4);
    for (const m of mainMsgs) expect(m.agentLabel).toBeUndefined();
    // main / subagent wire 分别生成 kimi-* id，合并后必须唯一。
    expect(new Set(msgs.map((m) => m.id)).size).toBe(msgs.length);
  });

  it("skips unreadable subagent wires but keeps main", async () => {
    // agent-0 目录存在但 wire.jsonl 内容无法解析出消息，不影响 main。
    const src = new FakeFileSource()
      .add(`${BASE}/state.json`, STATE)
      .add(`${BASE}/agents/main/wire.jsonl`, WIRE)
      .add(`${BASE}/agents/agent-0/wire.jsonl`, "not json\n{}\n");
    const msgs = await readKimiSession(src, SESS);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("returns empty when root missing", async () => {
    expect(await listKimiSessions(new FakeFileSource())).toEqual([]);
    expect(await readKimiSession(new FakeFileSource(), SESS)).toEqual([]);
  });
});
