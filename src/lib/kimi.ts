import { parseKimiWire } from "agent-session-format";
import type { DirEntry, FileSource } from "../../electron/fs-source/types";
import { join } from "../../electron/fs-source/util";
import type { ConversationMessage, ToolSession } from "./types";
import { nirRuntimeMessages, nirToConversation } from "./nir-map";

const ROOT = ".kimi-code/sessions";

interface KimiState {
  id?: string;
  cwd?: string;
  /** 旧版 schema 用 workDir 而不是 cwd。 */
  workDir?: string;
  title?: string;
  lastPrompt?: string;
  archived?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

/**
 * Kimi Code 布局：~/.kimi-code/sessions/<workDirKey>/<sessionDir>/
 *   state.json                 —— 元数据（cwd/title/createdAt/archived）
 *   agents/main/wire.jsonl     —— 事件流：user 消息是 context.append_message，
 *                                 assistant 输出是 context.append_loop_event
 *                                 （content.part / tool.call / tool.result）
 *
 * workDirKey 通常是 wd_<项目>_<hash>。sessionDir 新版是 session_<uuid>，
 * 旧版迁移过来的是 ses_<uuid>，不能只认 session_ 前缀——否则整个 workspace
 * 目录会静默消失。这里统一以「目录里有可解析的 state.json」为准。
 */
export async function listKimiSessions(source: FileSource): Promise<ToolSession[]> {
  if (!(await source.exists(ROOT))) return [];
  // wd_* 目录间全并行（SSH 下每层 readDir 都是一个 RTT）。
  const wdEntries = (await source.readDir(ROOT)).filter((wd) => wd.isDirectory);
  const sessionDirLists = await Promise.all(
    wdEntries.map(async (wd): Promise<string[]> => {
      try {
        return (await source.readDir(join(ROOT, wd.name)))
          .filter((s) => s.isDirectory)
          .map((s) => join(ROOT, wd.name, s.name));
      } catch {
        return [];
      }
    })
  );
  const sessionDirs = sessionDirLists.flat();
  if (sessionDirs.length === 0) return [];

  // 批量接口可用（SSH）：全部 state.json + wire 行数压成 2 条命令。
  // 千级会话时逐会话 3 个 RTT（cat/exists/grep）会是几千个 exec、几分钟起跳。
  if (source.readFileBatch && source.lineCountBatch) {
    const [states, counts] = await Promise.all([
      source.readFileBatch(sessionDirs.map((r) => join(r, "state.json"))),
      source.lineCountBatch(sessionDirs.map((r) => join(r, "agents/main/wire.jsonl"))),
    ]);
    const sessions: ToolSession[] = [];
    for (const sessRel of sessionDirs) {
      const raw = states.get(join(sessRel, "state.json"));
      if (!raw) continue;
      let state: KimiState;
      try {
        state = JSON.parse(raw) as KimiState;
      } catch {
        continue;
      }
      if (state.archived) continue;
      const sessName = sessRel.split("/").pop() || sessRel;
      sessions.push({
        id: state.id || sessName,
        title: state.title || state.lastPrompt || "Untitled",
        // 与 claude/codex 的 mtime 口径一致：按最后活跃时间排序，
        // 长会话一直更新 updatedAt，不会因为创建时间早而沉底。
        createdAt: new Date(state.updatedAt || state.createdAt || Date.now()).toISOString(),
        messageCount: counts.get(join(sessRel, "agents/main/wire.jsonl")) ?? 0,
        project: state.cwd || state.workDir || undefined,
      });
    }
    return sessions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // 回退（local/wsl source 未实现批量）：逐会话三连，目录间全并行。
  const perSess = await Promise.all(
    sessionDirs.map(async (sessRel): Promise<ToolSession | null> => {
      try {
        const state = JSON.parse(await source.readFile(join(sessRel, "state.json"))) as KimiState;
        if (state.archived) return null;
        const wireRel = join(sessRel, "agents/main/wire.jsonl");
        // 与 codex 同一口径：jsonl 行数（含事件行），避免为计数解析整个文件。
        const messageCount = (await source.exists(wireRel)) ? await source.lineCount(wireRel) : 0;
        const sessName = sessRel.split("/").pop() || sessRel;
        return {
          id: state.id || sessName,
          title: state.title || state.lastPrompt || "Untitled",
          createdAt: new Date(state.updatedAt || state.createdAt || Date.now()).toISOString(),
          messageCount,
          project: state.cwd || state.workDir || undefined,
        };
      } catch {
        return null;
      }
    })
  );
  return perSess.filter((s): s is ToolSession => !!s).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function readKimiSession(source: FileSource, sessionId: string): Promise<ConversationMessage[]> {
  if (!(await source.exists(ROOT))) return [];
  const sessionRel = await findSessionDir(source, sessionId);
  if (!sessionRel) return [];

  const messages: ConversationMessage[] = [];
  const agentsRel = join(sessionRel, "agents");
  let agentDirs: DirEntry[];
  try {
    agentDirs = await source.readDir(agentsRel);
  } catch {
    agentDirs = [];
  }
  // main 必须解析；其余 agents/<id>/wire.jsonl 为 subagent 分支，逐个容错解析（目录间并行）。
  const lanes = await Promise.all(
    agentDirs
      .filter((dir) => dir.isDirectory)
      .map(async (dir): Promise<{ agentId: string; lane: ConversationMessage[]; agentLabel?: string } | null> => {
        const agentId = dir.name;
        const wireRel = join(agentsRel, agentId, "wire.jsonl");
        let wire: string;
        try {
          wire = await source.readFile(wireRel);
        } catch {
          return null;
        }
        const lane = parseWire(wire, wireRel, agentId);
        if (agentId === "main") return { agentId, lane };
        const profile = extractProfileName(wire);
        return { agentId, lane, agentLabel: profile ? `${profile} · ${agentId}` : agentId };
      })
  );
  for (const l of lanes) {
    if (!l) continue;
    if (l.agentId === "main") messages.push(...l.lane);
    else {
      for (const m of l.lane) {
        m.agent = l.agentId;
        m.agentLabel = l.agentLabel;
      }
      messages.push(...l.lane);
    }
  }
  messages.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return messages;
}

/** 解析单个 wire.jsonl：包解析出 NIR（filePath 提供 agents/<name> 分支信息），再映射成视图模型。 */
function parseWire(wire: string, wireRel: string, agentId: string): ConversationMessage[] {
  const nir = parseKimiWire(wire, { source: "kimi", filePath: wireRel, agent: agentId });
  if (!nir) return [];
  // main 与每个 subagent wire 各自生成 kimi-0/1/2…；subagent 必须加前缀避免 id 重复。
  const prefix = agentId === "main" ? "" : `agent-${agentId}:`;
  return [...nirToConversation(nir, "kimi", prefix), ...nirRuntimeMessages(nir, "kimi", prefix)];
}

/** 从 wire 文件取 profile.bind 事件的 profileName（如 "explore"），无则 null。 */
function extractProfileName(wire: string): string | null {
  for (const line of wire.split("\n")) {
    if (!line.includes('"profile.bind"')) continue;
    try {
      const o = JSON.parse(line) as { type?: string; profileName?: unknown };
      if (o.type === "profile.bind" && typeof o.profileName === "string" && o.profileName) {
        return o.profileName;
      }
    } catch {}
  }
  return null;
}

/** wd_* 目录间并行探测；结果按 source 缓存（LIVE 轮询每 3s 一次 read，不再全盘扫）。 */
const kimiSessionDirCache = new WeakMap<FileSource, Map<string, string>>();

async function findSessionDir(source: FileSource, sessionId: string): Promise<string | null> {
  let perSource = kimiSessionDirCache.get(source);
  if (!perSource) {
    perSource = new Map();
    kimiSessionDirCache.set(source, perSource);
  }
  const cached = perSource.get(sessionId);
  if (cached) return cached;
  const wds = (await source.readDir(ROOT).catch(() => [] as DirEntry[])).filter((d) => d.isDirectory);
  const dirs = await Promise.all(
    wds.map((wd) =>
      source
        .exists(join(ROOT, wd.name, sessionId, "agents/main/wire.jsonl"))
        .then((ok) => (ok ? join(ROOT, wd.name, sessionId) : null))
        .catch(() => null)
    )
  );
  const hit = dirs.find((d): d is string => !!d);
  if (hit) perSource.set(sessionId, hit);
  return hit ?? null;
}
