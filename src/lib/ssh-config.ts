import fs from "fs";
import os from "os";
import path from "path";
import type { MachineConfig } from "./types";

export interface SshConfigHost {
  name: string;
  host: string;
  user?: string;
  port?: number;
  identityFile?: string;
}

/** 所有具体 Host 块共享的兜底值（来自全局段或 Host *）。 */
interface SshConfigDefaults {
  user?: string;
  port?: number;
  identityFile?: string;
}

/** 去掉 ssh_config 允许的成对引号（路径里带空格时会用到）。 */
function unquote(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
    return v.slice(1, -1);
  }
  return v;
}

/**
 * 解析 ~/.ssh/config 的 Host 块。
 *
 * 只做「列出具体可连的机器」这一件事，但不忽略会影响连接的通用配置：
 * - 全局段（Host 块之前的指令）与 `Host *` 块作为兜底值，具体 Host 块优先；
 * - 跳过通配符 Host（`*.internal` 这类无法枚举的块，其指令也不会污染其他机器）；
 * - 跳过取反（!）条目；
 * - `Match` 块无法静态求值，进入后即忽略，直到下一个 Host；
 * - Include 由 discoverSshConfigMachines 在读取阶段展开（见 readConfigWithIncludes）。
 */
export function parseSshConfig(content: string): SshConfigHost[] {
  const hosts: SshConfigHost[] = [];
  const defaults: SshConfigDefaults = {};
  let current: SshConfigHost[] = [];
  // 只有字面量 `*` 才代表「匹配所有主机」；`*.internal` 不是。
  let blockAppliesToAll = false;
  // global = 第一个 Host 之前的全局段；host = 当前 Host 块；ignore = 无法求值的 Match 块。
  let section: "global" | "host" | "ignore" = "global";

  const setDefault = (key: keyof SshConfigDefaults, value: string) => {
    if (defaults[key] !== undefined) return;
    if (key === "port") {
      const p = parseInt(value, 10);
      if (p > 0) defaults.port = p;
    } else {
      defaults[key] = value;
    }
  };

  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(\S+)\s*[=\s]\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = unquote(m[2].trim());

    if (key === "host") {
      const aliases = value.split(/\s+/).filter(Boolean);
      section = "host";
      blockAppliesToAll = aliases.includes("*");
      const names = aliases.filter((a) => !a.startsWith("!") && !/[*?]/.test(a));
      current = names.map((alias) => ({ name: alias, host: alias }));
      hosts.push(...current);
      continue;
    }

    if (key === "match") {
      // 条件块无法在不理解全部 OpenSSH 语义时安全求值：直接忽略其指令。
      section = "ignore";
      current = [];
      blockAppliesToAll = false;
      continue;
    }

    if (section === "ignore") continue;

    if (section === "global") {
      if (key === "user" || key === "port") setDefault(key, value);
      else if (key === "identityfile") setDefault("identityFile", value);
      continue;
    }

    if (!current.length && !blockAppliesToAll) continue;

    if (key === "hostname" && value) {
      for (const h of current) h.host = value;
    } else if (key === "user" && value) {
      for (const h of current) h.user = value;
      if (blockAppliesToAll) setDefault("user", value);
    } else if (key === "port") {
      const p = parseInt(value, 10);
      if (p > 0) {
        for (const h of current) h.port = p;
        if (blockAppliesToAll) setDefault("port", value);
      }
    } else if (key === "identityfile" && value) {
      // 只取第一个 IdentityFile；~ / %d 展开交给 resolvePrivateKey。
      for (const h of current) if (!h.identityFile) h.identityFile = value;
      if (blockAppliesToAll) setDefault("identityFile", value);
    }
  }

  // 具体 Host 没写的字段才回落到全局 / Host * 的值。
  for (const h of hosts) {
    if (!h.user && defaults.user) h.user = defaults.user;
    if (!h.port && defaults.port) h.port = defaults.port;
    if (!h.identityFile && defaults.identityFile) h.identityFile = defaults.identityFile;
  }
  return hosts;
}

/** 展开 Include 路径里的 ~，相对路径按 OpenSSH 约定相对于 ~/.ssh 解析。 */
function resolveIncludePattern(pattern: string, home: string): string {
  const sshDir = path.join(home, ".ssh");
  let p = pattern;
  if (p === "~") p = home;
  else if (p.startsWith("~/") || p.startsWith("~\\")) p = path.join(home, p.slice(2));
  if (!path.isAbsolute(p)) p = path.join(sshDir, p);
  return p;
}

/** 展开 Include 的通配符。fs.globSync 在 Node 22+/Electron 44 可用。 */
function expandIncludeGlob(pattern: string): string[] {
  if (!/[*?]/.test(pattern)) return [pattern];
  try {
    // Node 的 glob 实现只认 POSIX 分隔符，Windows 上先统一成正斜杠。
    return fs.globSync(pattern.replace(/\\/g, "/")).map((p) => path.normalize(p));
  } catch {
    return [];
  }
}

/**
 * 读取 config 并把 Include 指令就地展开（递归、去重、防环）。
 * 就地展开而不是「先解析主文件再补 include」，是为了让 Host 块的
 * 出现顺序与 OpenSSH 保持一致。
 */
function readConfigWithIncludes(file: string, home: string, seen: Set<string>): string {
  const resolved = path.resolve(file);
  if (seen.has(resolved)) return "";
  seen.add(resolved);

  let content: string;
  try {
    content = fs.readFileSync(resolved, "utf-8");
  } catch {
    return "";
  }

  const out: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const m = line.trim().match(/^include\s*[=\s]\s*(.+)$/i);
    if (!m) {
      out.push(line);
      continue;
    }
    for (const target of expandIncludeGlob(resolveIncludePattern(unquote(m[1].trim()), home))) {
      out.push(readConfigWithIncludes(target, home, seen));
    }
  }
  return out.join("\n");
}

/** 把 ~/.ssh/config（含 Include）的 Host 条目转成自动发现的机器（不存在/不可读时返回 []）。 */
export function discoverSshConfigMachines(home = os.homedir()): MachineConfig[] {
  const content = readConfigWithIncludes(path.join(home, ".ssh", "config"), home, new Set());
  if (!content) return [];
  return parseSshConfig(content).map((h) => ({
    id: `sshcfg-${h.name}`,
    name: h.name,
    host: h.host,
    user: h.user || os.userInfo().username,
    port: h.port || 22,
    type: "ssh",
    authMethod: "sshKey",
    sshKey: h.identityFile,
    status: "unknown",
    auto: true,
  }));
}