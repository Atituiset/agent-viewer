import { app, dialog, ipcMain } from "electron";
import fs from "fs";
import path from "path";
import { loadMachinesCached as loadMachines, addMachine, removeMachine } from "../src/lib/machines";
import { detectTools, getTool, TOOLS } from "../src/lib/detect";
import { findCodexSessionFile } from "../src/lib/codex";
import { join } from "../electron/fs-source/util";
import type { DetectedTool, MachineConfig } from "../src/lib/types";
import { getSources, disposeSource } from "./source-manager";
import { discoverWslMachines, invalidateWslMachinesCache } from "./wsl-machines";
import { SshFileSource, isAuthError } from "./fs-source/ssh";
import { setSessionPassword, clearSessionPassword } from "./session-credentials";
import {
  applyCachedSummaries,
  generateSessionSummary,
  getSummarySettings,
  saveSummarySettings,
} from "../src/lib/session-summary";
import type { ConversationMessage, SessionIdentity, SummarySettingsInput } from "../src/lib/types";

function ok<T>(v: T) {
  return { data: v };
}
function err(e: unknown) {
  // code 是给渲染层的稳定信号：认证失败 → 弹密码框；其余错误照旧只显示文本。
  return isAuthError(e) ? { error: String(e), code: "auth-required" } : { error: String(e) };
}

/** 持久化/ssh-config 机器 ∪ 自动发现的 WSL 机器（后者不覆盖已有 id）。 */
async function listAllMachines(): Promise<MachineConfig[]> {
  const machines = loadMachines();
  const seen = new Set(machines.map((m) => m.id));
  const wsl = (await discoverWslMachines()).filter((m) => !seen.has(m.id));
  return [...machines, ...wsl];
}

async function machineById(id: string): Promise<MachineConfig> {
  const m = (await listAllMachines()).find((x) => x.id === id);
  if (!m) throw new Error("machine not found: " + id);
  return m;
}

/**
 * 下发给渲染进程的机器信息剥掉明文凭据（password）。
 * 渲染层从不需要它——所有 SSH 连接都发生在主进程；
 * 不把明文密码塞进 React state，缩小 XSS 发生后的爆炸半径。
 */
function publicMachine(m: MachineConfig): MachineConfig {
  return { ...m, password: undefined };
}

/**
 * 会话文件的轻量指纹（mtime+size），LIVE 轮询先比对它，变了才重读全文。
 * 返回 null 表示无法定位文件（如 sqlite 存储的 opencode）——调用方回退为直接刷新。
 */
async function sessionStamp(
  src: FileSourceLike,
  toolId: string,
  sessionId: string,
  projectPath?: string
): Promise<string | null> {
  let fileRel: string | null = null;
  switch (toolId) {
    case "claude-code":
      if (projectPath) fileRel = join(".claude/projects", projectPath, `${sessionId}.jsonl`);
      break;
    case "codex": {
      // codex 文件在日期子目录里：walk 找到目标（带按 source 缓存，LIVE 轮询不重复全树找）。
      fileRel = await findCodexSessionFile(src, sessionId);
      break;
    }
    case "deepseek":
      fileRel = join(".deepseek/sessions", `${sessionId}.json`);
      if (!(await src.exists(fileRel))) {
        const match = (await src.readDir(".deepseek/sessions")).find(
          (f) => f.name.startsWith(sessionId) && f.name.endsWith(".json")
        );
        fileRel = match ? join(".deepseek/sessions", match.name) : null;
      }
      break;
    case "gemini":
      fileRel = join(".gemini/antigravity-cli", "brain", sessionId, ".system_generated", "logs", "transcript.jsonl");
      break;
    default: {
      if (toolId.startsWith("generic:")) {
        // 启发式发现的 agent：id = generic:<kind>:<rootRel>，sessionId 是 root 下的相对路径。
        const m = /^generic:(?:[^:]+):(.+)$/.exec(toolId);
        if (m) {
          const rootRel = decodeURIComponent(m[1]);
          const base = sessionId.startsWith("/") ? null : join(rootRel, sessionId);
          const hasExt = /\.(jsonl|json)$/i.test(sessionId);
          const candidates = base ? (hasExt ? [base] : [base + ".jsonl", base + ".json"]) : [];
          for (const c of candidates) {
            if (await src.exists(c)) {
              fileRel = c;
              break;
            }
          }
        }
      } else {
        return null; // opencode(sqlite)、hermes(dump 轮转)：回退直接刷新
      }
      break;
    }
  }
  // stat 本身会因文件缺失而失败（exists+stat 是两次往返，SSH 下白费一个 RTT）——
  // 直接 stat、失败按「无指纹」处理；deepseek 的存在性预检保留了（后面还要 readDir）。
  if (!fileRel) return null;
  try {
    const st = await src.stat(fileRel);
    return `${st.mtime.getTime()}`;
  } catch {
    return null;
  }
}

type FileSourceLike = import("./fs-source/types").FileSource;

/** 逐 source 运行 detectTools 后按 tool.id 合并：detected 取或，sessionCount 求和。 */
async function detectAcross(sources: FileSourceLike[]) {
  const perSource = await Promise.all(sources.map((s) => detectTools(s).catch(() => [])));
  const merged = new Map<string, DetectedTool>();
  for (const tools of perSource) {
    for (const t of tools) {
      const prev = merged.get(t.id);
      if (prev) prev.sessionCount += t.sessionCount;
      else merged.set(t.id, { ...t });
    }
  }
  return Array.from(merged.values());
}

/** 定位包含目标 session 文件的 source；定位不到返回 null（由调用方回退）。 */
async function locateSource(
  sources: FileSourceLike[],
  toolId: string,
  sessionId: string,
  projectPath?: string
): Promise<FileSourceLike | null> {
  for (const src of sources) {
    try {
      if ((await sessionStamp(src, toolId, sessionId, projectPath)) !== null) return src;
    } catch {}
  }
  return null;
}

export function registerIpc() {
  // 应用自身信息：版本号展示在导航栏角落；packaged 标记渲染层目前用不到，一并下发备用。
  ipcMain.handle("app:meta", async () => ok({ version: app.getVersion(), packaged: app.isPackaged }));

  ipcMain.handle("machines:list", async () => ok((await listAllMachines()).map(publicMachine)));
  ipcMain.handle("machines:add", (_e, cfg) => {
    try {
      if (
        !cfg ||
        typeof cfg.host !== "string" ||
        typeof cfg.user !== "string" ||
        typeof cfg.port !== "number"
      ) {
        return err(new Error("invalid machine config"));
      }
      return ok(publicMachine(addMachine(cfg)));
    } catch (e) {
      return err(e);
    }
  });
  // 认证失败后的补密码入口。密码只留在主进程内存（见 session-credentials.ts），
  // 不落盘、不回传渲染层；dispose 旧连接，下一次 detect/list 用新密码重连。
  ipcMain.handle("machines:setPassword", async (_e, id, password) => {
    try {
      if (typeof id !== "string" || typeof password !== "string" || !password) {
        return err(new Error("invalid password"));
      }
      setSessionPassword(id, password);
      await disposeSource(id);
      return ok({ ok: true });
    } catch (e) {
      return err(e);
    }
  });

  // 添加机器时让用户从运行中的容器里选，而不是手输容器名/ID。
  // 用表单里的凭据建一条临时连接，列完即断开；不会把凭据写盘。
  ipcMain.handle("machines:listContainers", async (_e, cfg) => {
    try {
      if (
        !cfg ||
        typeof cfg.host !== "string" ||
        typeof cfg.user !== "string" ||
        typeof cfg.port !== "number"
      ) {
        return err(new Error("invalid machine config"));
      }
      const ssh = new SshFileSource({
        host: cfg.host,
        port: cfg.port,
        username: cfg.user,
        password: typeof cfg.password === "string" ? cfg.password : undefined,
        privateKey: typeof cfg.sshKey === "string" ? cfg.sshKey : undefined,
      });
      try {
        await ssh.init();
        return ok(await ssh.listDockerContainers(cfg.containerSudo === true));
      } finally {
        await ssh.dispose();
      }
    } catch (e) {
      return err(e);
    }
  });

  // 轨迹导出：渲染层生成内容，主进程负责原生保存对话框和落盘。
  ipcMain.handle("export:save", async (_e, defaultName, content, format) => {
    try {
      if (typeof defaultName !== "string" || typeof content !== "string") {
        return err(new Error("invalid export payload"));
      }
      const isJsonl = format === "jsonl";
      const isHtml = format === "html";
      const fallback = isJsonl ? "trajectory.jsonl" : isHtml ? "trajectory.html" : "trajectory.md";
      const safeName = path.basename(defaultName) || fallback;
      const { canceled, filePath } = await dialog.showSaveDialog({
        defaultPath: path.join(app.getPath("downloads"), safeName),
        filters: isJsonl
          ? [{ name: "JSON Lines", extensions: ["jsonl"] }]
          : isHtml
            ? [{ name: "HTML", extensions: ["html"] }]
            : [{ name: "Markdown", extensions: ["md"] }],
      });
      if (canceled || !filePath) return ok({ canceled: true });
      fs.writeFileSync(filePath, content, "utf-8");
      return ok({ canceled: false, path: filePath });
    } catch (e) {
      return err(e);
    }
  });

  ipcMain.handle("machines:remove", async (_e, id) => {
    try {
      removeMachine(id);
      clearSessionPassword(id);
      invalidateWslMachinesCache();
      await disposeSource(id);
      return ok({ ok: true });
    } catch (e) {
      return err(e);
    }
  });

  ipcMain.handle("tools:meta", () =>
    ok(TOOLS.map((t) => ({ id: t.id, name: t.name, requiresProjectPath: !!t.requiresProjectPath })))
  );

  ipcMain.handle("tools:detect", async (_e, machineId) => {
    try {
      return ok(await detectAcross(await getSources(await machineById(machineId))));
    } catch (e) {
      return err(e);
    }
  });

  ipcMain.handle("sessions:list", async (_e, machineId, toolId) => {
    try {
      const sources = await getSources(await machineById(machineId));
      const tool = getTool(toolId);
      const lists = await Promise.all(sources.map((s) => tool.listSessions(s).catch(() => [])));
      const seen = new Set<string>();
      const merged = [];
      for (const s of lists.flat()) {
        const key = `${s.id}${s.projectPath ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(s);
      }
      merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return ok(applyCachedSummaries(merged, machineId, toolId));
    } catch (e) {
      return err(e);
    }
  });

  ipcMain.handle("sessions:stamp", async (_e, machineId, toolId, sessionId, projectPath) => {
    try {
      const sources = await getSources(await machineById(machineId));
      for (const src of sources) {
        const stamp = await sessionStamp(src, toolId, sessionId, projectPath);
        if (stamp !== null) return ok(stamp);
      }
      return ok(null);
    } catch (e) {
      return err(e);
    }
  });

  ipcMain.handle("summaries:settings:get", async () => ok(getSummarySettings()));

  ipcMain.handle("summaries:settings:save", async (_e, settings: SummarySettingsInput) => {
    try {
      return ok(saveSummarySettings(settings));
    } catch (e) {
      return err(e);
    }
  });

  ipcMain.handle(
    "summaries:generate",
    async (_e, identity: SessionIdentity, messages: ConversationMessage[], force?: boolean) => {
      try {
        return ok(await generateSessionSummary(identity, messages, { force }));
      } catch (e) {
        return err(e);
      }
    }
  );

  ipcMain.handle("sessions:read", async (_e, machineId, toolId, sessionId, projectPath) => {
    try {
      const sources = await getSources(await machineById(machineId));
      const tool = getTool(toolId);
      // 先按文件指纹定位到具体的 source；定位不到（opencode sqlite / hermes）逐 source 尝试。
      const located = await locateSource(sources, toolId, sessionId, projectPath);
      if (located) return ok(await tool.readSession(located, sessionId, projectPath));
      // 定位不到（opencode sqlite / hermes）时逐 source 尝试：读取失败不再吞成空数组——
      // 空白标签页没有任何线索，把错误抛回渲染层（openTab 已有 error 展示路径）。
      const errors: unknown[] = [];
      for (const src of sources) {
        try {
          const msgs = await tool.readSession(src, sessionId, projectPath);
          if (msgs.length) return ok(msgs);
        } catch (e) {
          errors.push(e);
        }
      }
      if (errors.length) throw errors[0];
      return ok([]);
    } catch (e) {
      return err(e);
    }
  });
}
