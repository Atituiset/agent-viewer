import fs from "fs";
import path from "path";
import os from "os";
import { safeStorage } from "electron";
import type { MachineConfig } from "./types";
import { discoverSshConfigMachines } from "./ssh-config";

const CONFIG_DIR_ENV = "AGENT_VIEWER_CONFIG_DIR";

/** 配置目录：默认 ~/.config/agent-viewer，可用环境变量覆盖（测试隔离用）。 */
export function configDir(): string {
  return process.env[CONFIG_DIR_ENV] || path.join(os.homedir(), ".config", "agent-viewer");
}

/** 惰性求值，避免模块加载时就定型路径。 */
function machinesFile(): string {
  return path.join(configDir(), "machines.json");
}
// 被用户删掉的自动发现机器 id，防止下次 load 又冒出来。
function hiddenAutoFile(): string {
  return path.join(configDir(), "ssh-config-hidden.json");
}

// machines.json 中密码字段的加密标记前缀。
const ENC_PREFIX = "enc:v1:";

function ensureConfigDir() {
  const dir = configDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * 用 Electron safeStorage 加密 secret（OS 级 keychain/DPAPI）。
 * safeStorage 不可用（如某些 Linux 无 libsecret）时返回原文——
 * 调用方 UI 应引导用户优先用 sshKey 认证。
 */
export function protectSecret(secret: string | undefined): string | undefined {
  if (!secret) return secret;
  if (!safeStorage?.isEncryptionAvailable()) return secret;
  try {
    return ENC_PREFIX + safeStorage.encryptString(secret).toString("base64");
  } catch {
    return secret;
  }
}

export function unprotectSecret(value: string | undefined): string | undefined {
  if (!value || !value.startsWith(ENC_PREFIX)) return value;
  if (!safeStorage?.isEncryptionAvailable()) {
    // 换机器/环境后解不开：返回空，避免把密文当密码发出去。
    return undefined;
  }
  try {
    return safeStorage.decryptString(Buffer.from(value.slice(ENC_PREFIX.length), "base64"));
  } catch {
    return undefined;
  }
}

function sanitizeForDisk(machines: MachineConfig[]): MachineConfig[] {
  return machines.map((m) => ({
    ...m,
    password: protectSecret(m.password),
    // sshKey 字段存的是私钥「路径」而非内容时无需加密；这里约定它就是路径。
  }));
}

function restoreFromDisk(machines: MachineConfig[]): MachineConfig[] {
  return machines.map((m) => ({ ...m, password: unprotectSecret(m.password) }));
}

/** 原子写：先写临时文件再 rename，崩溃不会留下截断的配置文件。 */
export function atomicWrite(file: string, data: string) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

// machines 列表的短 TTL 缓存：sessions:read/stamp 每 3s LIVE 轮询都要 machineById
// → loadMachines，不缓存等于每次轮询重读 machines.json + 重新解析 ~/.ssh/config。
// 写路径（add/remove/save）自行失效；测试直接用 loadMachines 保持直读语义。
const MACHINES_CACHE_MS = 5_000;
let cache: { at: number; value: MachineConfig[] } | null = null;

/** IPC 热路径用：带 TTL 缓存的 loadMachines。 */
export function loadMachinesCached(): MachineConfig[] {
  const now = Date.now();
  if (cache && now - cache.at < MACHINES_CACHE_MS) return cache.value;
  const value = loadMachines();
  cache = { at: now, value };
  return value;
}

/** machines:add/remove/save 后调用，立即失效缓存（写后读不过期）。 */
export function invalidateMachinesCache() {
  cache = null;
}

export function loadMachines(): MachineConfig[] {
  ensureConfigDir();
  let persisted: MachineConfig[];
  if (!fs.existsSync(machinesFile())) {
    persisted = getDefaultMachines();
    saveMachines(persisted);
  } else {
    try {
      const data = JSON.parse(fs.readFileSync(machinesFile(), "utf-8")) as MachineConfig[];
      if (!Array.isArray(data)) throw new Error("bad format");
      persisted = restoreFromDisk(data);
    } catch {
      persisted = getDefaultMachines();
    }
  }

  // 合并 ~/.ssh/config 自动发现的机器：跳过被用户删过的、以及与已有机器重复的。
  const hidden = new Set(loadHiddenAuto());
  const seen = new Set(persisted.map((m) => `${m.user}@${m.host}:${m.port}`));
  const discovered = discoverSshConfigMachines().filter(
    (m) =>
      !hidden.has(m.id) &&
      !persisted.some((x) => x.id === m.id) &&
      !seen.has(`${m.user}@${m.host}:${m.port}`)
  );
  return [...persisted, ...discovered];
}

function loadHiddenAuto(): string[] {
  try {
    const data = JSON.parse(fs.readFileSync(hiddenAutoFile(), "utf-8"));
    return Array.isArray(data) ? data.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** auto 机器（ssh-config / WSL 发现）共用的 tombstone 查询。 */
export function isAutoHidden(id: string): boolean {
  return loadHiddenAuto().includes(id);
}

function hideAuto(id: string) {
  ensureConfigDir();
  atomicWrite(hiddenAutoFile(), JSON.stringify([...new Set([...loadHiddenAuto(), id])], null, 2));
}

export function saveMachines(machines: MachineConfig[]) {
  ensureConfigDir();
  // auto 机器是 ~/.ssh/config 的派生物，不落盘。
  atomicWrite(machinesFile(), JSON.stringify(sanitizeForDisk(machines.filter((m) => !m.auto)), null, 2));
  invalidateMachinesCache();
}

export function addMachine(machine: Omit<MachineConfig, "id" | "status">): MachineConfig {
  invalidateMachinesCache();
  const machines = loadMachines();
  let id = `ssh-${machine.host}-${machine.port}`;
  while (machines.some((m) => m.id === id)) id += `-${Math.random().toString(36).slice(2, 6)}`;
  const newMachine: MachineConfig = {
    ...machine,
    id,
    status: "unknown",
  };
  machines.push(newMachine);
  saveMachines(machines);
  return newMachine;
}

export function removeMachine(id: string) {
  invalidateMachinesCache();
  const all = loadMachines();
  const target = all.find((m) => m.id === id);
  saveMachines(all.filter((m) => m.id !== id));
  // 自动发现的机器不在 machines.json 里，记 tombstone 防止下次又出现。
  // WSL 机器同样不落盘，loadMachines 里找不到 —— 找不到也记 tombstone（对无效 id 无害）。
  if (!target || target.auto) hideAuto(id);
}

export function getDefaultMachines(): MachineConfig[] {
  return [
    {
      id: `local-${os.hostname()}`,
      name: os.hostname(),
      host: "localhost",
      user: os.userInfo().username,
      port: 22,
      type: "local",
      authMethod: "sshKey",
      status: "online",
    },
  ];
}
