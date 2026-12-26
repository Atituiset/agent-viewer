import { Client } from "ssh2";
import fs from "fs";
import os from "os";
import path from "path";
import type { FileSource, DirEntry, FileStat } from "./types";
import type { DockerContainer } from "../../src/lib/types";
import { resolvePath, TRANSCRIPT_PRUNE_DIRS } from "./util";
import { verifyHostKey } from "./host-keys";

export interface SshOptions {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  /** 所有远端命令在指定 Docker 容器内执行（开发环境跑在容器里时用）。 */
  container?: string;
  /** docker exec -u 的用户；留空用容器默认用户。 */
  containerUser?: string;
  /** docker 需要 sudo（要求 NOPASSWD，否则非交互执行会失败）。 */
  containerSudo?: boolean;
}

/** 解析 `docker ps --format '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}'` 的输出。 */
export function parseDockerPsOutput(out: string): DockerContainer[] {
  const containers: DockerContainer[] = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const [id, name, image, ...rest] = line.split("\t");
    if (!id || !name) continue;
    containers.push({ id: id.trim(), name: name.trim(), image: (image ?? "").trim(), status: rest.join("\t").trim() });
  }
  return containers;
}

/** 单引号转义，安全地把任意字符串拼进远端 shell 命令。 */
function shellQuote(value: string): string {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

/**
 * 把一条远端命令包进 `docker exec <container> sh -c '<cmd>'`。
 * 不用 `docker exec -i`：这批命令都不读 stdin，-i 反而会让 channel 多挂一个流。
 */
export function wrapContainerCommand(
  cmd: string,
  container?: string,
  user?: string,
  sudo = false
): string {
  if (!container) return cmd;
  const docker = sudo ? "sudo -n docker" : "docker";
  const userArg = user ? `-u ${shellQuote(user)} ` : "";
  return `${docker} exec ${userArg}${shellQuote(container)} sh -c ${shellQuote(cmd)}`;
}

/**
 * 解析私钥：machine.sshKey 约定存的是「路径」（AddMachineModal 也是这么引导的），
 * 读文件拿内容；读不到则当内联内容兼容。未配置时回退常见默认私钥路径。
 */
export function resolvePrivateKey(raw: string | undefined, home = os.homedir()): Buffer | undefined {
  if (raw) {
    // ssh_config 允许路径带引号，也允许 %d（本地 home）token。
    const unquoted = raw.replace(/^["']|["']$/g, "").replace(/%d/g, home);
    const expanded = unquoted.startsWith("~/") ? path.join(home, unquoted.slice(2)) : unquoted;
    try {
      return fs.readFileSync(expanded);
    } catch {
      return Buffer.from(unquoted);
    }
  }
  for (const name of ["id_ed25519", "id_rsa", "id_ecdsa"]) {
    try {
      return fs.readFileSync(path.join(home, ".ssh", name));
    } catch {}
  }
  return undefined;
}

const EXEC_TIMEOUT_MS = 30_000;
const CONNECT_TIMEOUT_MS = 15_000;

/**
 * 单条 SSH 连接上同时打开的 exec channel 上限。
 *
 * OpenSSH 的 MaxSessions 默认是 10。解析器会按目录并行发起 readDir
 * （Kimi 一个 home 下十几个 workspace = 十几条 find），并发一高就会撞上
 * "Channel open failure: open failed"，而 readDir 的 catch 会把整个目录
 * 当成空目录，表现为「有的目录没被发现」。留足余量，别打满 MaxSessions。
 */
export const SSH_EXEC_CONCURRENCY = 4;

/**
 * 带排队和「槽位直接移交」的并发限制器。不能用简单的
 * `active--; resolve()`：被唤醒者恢复执行前，新调用可能已经占走名额，
 * 导致实际并发超过上限。
 */
export class ConcurrencyLimiter {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly max: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await fn();
    } finally {
      const next = this.waiters.shift();
      if (next) next(); // 槽位直接交给下一个等待者，active 不变
      else this.active--;
    }
  }
}

/**
 * ssh2 把所有凭据都试完仍被拒时抛 `level: "client-authentication"` 的
 * "All configured authentication methods failed"。UI 靠这个标记弹出密码框，
 * 而不是把会话层失败（超时/主机密钥变化）误判成密码问题。
 */
export function isAuthError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const err = e as { level?: unknown; message?: unknown };
  if (err.level === "client-authentication") return true;
  return typeof err.message === "string" && /All configured authentication methods failed/i.test(err.message);
}

/** 区分「命令正常执行但退出码非零」与「连接级失败」：前者不该触发重建连接再重试。 */
class RemoteCommandError extends Error {}

// 远端 python3 查询脚本：argv 均为 base64（db 路径 / SQL / 参数 JSON），rows 以 JSON 输出。
const REMOTE_PY_QUERY = [
  "import sqlite3,sys,json,base64",
  "d=lambda s:base64.b64decode(s).decode()",
  'db=sqlite3.connect("file:%s?mode=ro"%d(sys.argv[1]),uri=True)',
  "cur=db.execute(d(sys.argv[2]),json.loads(d(sys.argv[3])))",
  "cols=[c[0] for c in cur.description]",
  "print(json.dumps([dict(zip(cols,r)) for r in cur.fetchall()]))",
].join(";");

/**
 * SSH FileSource 走 `exec`（远程 shell 命令），而非 SFTP 子系统。
 * SFTP 子系统在很多 sshd 上是可选/被关掉的（缺它会让检测静默失败）；
 * exec 是 SSH 核心功能，几乎一定可用，更稳。
 * 假设远程是 GNU coreutils 环境（stat -c / find -printf / base64 -w0），
 * 本查看器的目标机器（Linux）都满足。
 *
 * 数据流：只把「命令输出」传回本地——目录列举、文件内容按需读取进内存；
 * 不把会话文件落盘。OpenCode 的 sqlite 是唯一例外（见 readFileBuffer）。
 *
 * 稳定性：
 * - keepalive 防止 NAT/防火墙掐掉空闲连接（Windows 客户端场景常见）。
 * - 每条 exec 有超时，stream 挂死不再永久 pending。
 * - 连接断开（error/close）后自动重建客户端，下一次调用透明恢复。
 */
/**
 * 批量文件读取的输出分帧解析：脚本按 `echo <marker><path>; cat <path>; echo` 输出，
 * marker 行独占一行，其后直到下一个 marker 的行都是该文件内容。
 * 纯函数抽出便于单测。
 */
export function parseFramedBatchOutput(raw: string, marker: string): Map<string, string> {
  const out = new Map<string, string>();
  let cur: { path: string; lines: string[] } | null = null;
  for (const line of raw.split("\n")) {
    if (line.startsWith(marker)) {
      if (cur) out.set(cur.path, cur.lines.join("\n"));
      cur = { path: line.slice(marker.length), lines: [] };
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  if (cur) out.set(cur.path, cur.lines.join("\n"));
  return out;
}

/**
 * 批量行数统计的输出解析：每行 `<path>\t<count>`（printf '%s\\t%s\\n'）。
 * 纯函数抽出便于单测。
 */
export function parseCountBatchOutput(raw: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of raw.split("\n")) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const n = Number(line.slice(tab + 1).trim());
    if (Number.isFinite(n)) out.set(line.slice(0, tab), n);
  }
  return out;
}

/** 批量命令的每块路径数上限：单条命令行长度安全垫（200 × ~100 字符远低于 ARG_MAX）。 */
const BATCH_CHUNK = 200;

export class SshFileSource implements FileSource {
  readonly kind = "ssh" as const;
  readonly home = "";
  private client!: Client;
  private clientReady = false;
  private disposed = false;
  private initPromise: Promise<void> | null = null;
  // 在途/刚完成的握手（构造函数发起的那次也算）。null = 无可复用握手（未发起、已失败或连接已死）。
  private connectPromise: Promise<void> | null = null;
  private readonly execLimiter = new ConcurrencyLimiter(SSH_EXEC_CONCURRENCY);

  constructor(private opts: SshOptions) {
    this.client = this.buildClient();
    this.trackHandshake();
  }

  private buildClient(): Client {
    const client = new Client();
    const password = this.opts.password;
    client
      .on("ready", () => {
        this.clientReady = true;
      })
      .on("error", () => {
        // 连接级错误（含 keepalive 超时）：标记失效，
        // 下一次 exec 时惰性重建。不在这里 reject 用户调用——
        // 由当次调用的超时/错误处理负责。
        this.clientReady = false;
        // 连接已死：清掉握手 promise，别让 ensureConnected 复用指向死连接的结果。
        this.connectPromise = null;
      })
      .on("close", () => {
        // 远端或网络关闭连接后标记失效，触发惰性重连。
        this.clientReady = false;
        this.connectPromise = null;
      });
    if (password) {
      // 部分 sshd（Ubuntu cloud image 等）只开 KbdInteractiveAuthentication，
      // 不开 PasswordAuthentication；此时密码认证会走 keyboard-interactive。
      client.on("keyboard-interactive", (_name, _instructions, _lang, prompts, finish) => {
        finish(prompts.map(() => password));
      });
    }
    client.connect({
      host: this.opts.host,
      port: this.opts.port,
      username: this.opts.username,
      password,
      tryKeyboard: !!password,
      privateKey: resolvePrivateKey(this.opts.privateKey),
      // 主机密钥校验（TOFU）：ssh2 默认接受任意主机密钥，密码/私钥认证对 MITM 敞开。
      // 首次连接记录 sha256 指纹，之后指纹不一致直接拒绝。
      hostHash: "sha256",
      hostVerifier: (hashedKey: string) => verifyHostKey(this.opts.host, this.opts.port, hashedKey),
      // 有 ssh-agent 时让它参与认证（排在 publickey/password 前后由 ssh2 决定），
      // 这样「任何能 ssh 上去的 Linux 机器」零配置即可探测。
      agent: process.env.SSH_AUTH_SOCK || undefined,
      readyTimeout: CONNECT_TIMEOUT_MS,
      keepaliveInterval: 10_000,
      keepaliveCountMax: 3,
    });
    return client;
  }

  private waitForReady(client: Client): Promise<void> {
    return new Promise((resolve, reject) => {
      const onReady = () => { cleanup(); resolve(); };
      const onError = (e: Error) => { cleanup(); reject(e); };
      // 握手期对端干净关闭可能只发 close 不发 error：不挂这里会一直悬到 exec 超时才报错。
      const onClose = () => { cleanup(); reject(new Error("connection closed during handshake")); };
      const cleanup = () => {
        client.off("ready", onReady);
        client.off("error", onError);
        client.off("close", onClose);
      };
      client.on("ready", onReady);
      client.on("error", onError);
      client.on("close", onClose);
    });
  }

  /** 把当前 client 的握手记录为可复用的 connectPromise；防构造后无人 await 时失败报 unhandled。 */
  private trackHandshake(): Promise<void> {
    const ready = this.waitForReady(this.client);
    ready.catch(() => {});
    this.connectPromise = ready;
    return ready;
  }

  /**
   * 确保有一个 ready 的客户端；必要时重建并等待握手完成。
   * 复用在途握手（含构造函数发起的那次）——旧实现这里无条件 end() 掉重连，
   * 每次连接实际做两遍完整握手，被丢弃那遍的错误还被吞掉，首次连接失败无迹可查。
   */
  private async ensureConnected(): Promise<Client> {
    if (this.disposed) throw new Error("SshFileSource disposed");
    if (this.clientReady) return this.client;
    const pending = this.connectPromise;
    if (pending) {
      try {
        await pending;
        return this.client;
      } catch (e) {
        // 在途握手已失败：清掉让后续调用走重建分支，而不是永远撞同一个 rejected promise。
        if (this.connectPromise === pending) this.connectPromise = null;
        throw e;
      }
    }
    try {
      this.client.end();
    } catch {}
    this.client = this.buildClient();
    await this.trackHandshake();
    this.initPromise = null; // 新连接需要重新解析 $HOME
    return this.client;
  }

  /** 建立连接并解析远程 $HOME。并发调用共享同一次初始化。 */
  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const home = await this.exec('printf %s "$HOME"');
        if (!home) {
          throw new Error(`Could not determine $HOME on ${this.opts.host} (shell exec disabled?)`);
        }
        (this as { home: string }).home = home;
      })();
    }
    return this.initPromise;
  }

  /** 单引号转义路径，安全地拼进 shell 命令。 */
  private sh(p: string): string {
    return "'" + String(p).replace(/'/g, "'\\''") + "'";
  }

  private abs(p: string): string {
    return resolvePath(this, p);
  }

  /**
   * 运行一条远程命令，返回 stdout；非 0 退出码或超时则 reject。
   * timeoutMs 可选：全 home 扫描这类重命令传更长预算（默认 30s）。
   * 所有 exec 都经过并发限制器，避免打满 sshd 的 MaxSessions。
   */
  private async exec(cmd: string, timeoutMs = EXEC_TIMEOUT_MS): Promise<string> {
    return this.execLimiter.run(() => this.execUnlocked(cmd, timeoutMs));
  }

  private async execUnlocked(cmd: string, timeoutMs: number): Promise<string> {
    const attempt = (): Promise<string> =>
      new Promise((res, rej) => {
        let out = "";
        let err = "";
        let settled = false;
        const done = (fn: () => void) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            fn();
          }
        };
        const timer = setTimeout(
          () => done(() => rej(new Error(`remote command timed out after ${timeoutMs}ms: ${cmd.slice(0, 80)}`))),
          timeoutMs
        );
        // 非容器模式原样执行；容器模式下整条命令在容器内跑（$HOME 也解析成容器的）。
        const remoteCmd = wrapContainerCommand(
          cmd,
          this.opts.container,
          this.opts.containerUser,
          this.opts.containerSudo
        );
        this.client.exec(remoteCmd, (e, stream) => {
          if (e) return done(() => rej(e));
          stream.on("data", (d: Buffer) => (out += d.toString()));
          stream.stderr.on("data", (d: Buffer) => (err += d.toString()));
          stream.on("close", (code: number | null) => {
            done(() => {
              if (code === 0) res(out);
              else
                rej(
                  new RemoteCommandError(
                    `remote command failed (exit ${code}): ${cmd.slice(0, 80)}${
                      err ? " :: " + err.trim().slice(0, 200) : ""
                    }`
                  )
                );
            });
          });
        });
      });

    try {
      await this.ensureConnected();
      return await attempt();
    } catch (e) {
      // 命令正常执行但非零退出（如 test -e miss）：连接是健康的，
      // 不重连不重跑——exists()/detect 路径上的 miss 每个都要翻倍 RTT 太贵。
      if (e instanceof RemoteCommandError) throw e;
      // 连接级失败：客户端可能在两次调用之间被对端断开，重建一次再试。
      if (this.disposed) throw new Error("SshFileSource disposed");
      await this.ensureConnected();
      return attempt();
    }
  }

  async exists(p: string): Promise<boolean> {
    try {
      await this.exec(`test -e ${this.sh(this.abs(p))}`);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 批量存在性探测：N 条 test -e 拼进一条 shell 命令，echo 逐行打 0/1。
   * 把 N 个 RTT 压成 1 个——detect 阶段对全部 agent 的 detectPaths 一次探完。
   */
  async existsBatch(paths: string[]): Promise<boolean[]> {
    if (paths.length === 0) return [];
    const tests = paths.map((p) => {
      const abs = this.abs(p);
      return `( test -e ${this.sh(abs)} && echo 1 ) || echo 0`;
    });
    const out = await this.exec(tests.join(";"));
    const lines = out.split("\n").filter((l) => l !== "");
    // 命令拼接异常（截断/对端怪 shell）时行数对不上：保守回退逐个探，宁慢不假。
    if (lines.length !== paths.length) {
      return Promise.all(paths.map((p) => this.exists(p)));
    }
    return lines.map((l) => l.trim() === "1");
  }

  async readDir(p: string): Promise<DirEntry[]> {
    // GNU find：%y=类型(f/d/l...)，%f=basename。-mindepth 1 跳过目录自身。
    let out: string;
    try {
      out = await this.exec(`find ${this.sh(this.abs(p))} -mindepth 1 -maxdepth 1 -printf '%y\\t%f\\n'`);
    } catch {
      return []; // 目录不存在或不可读
    }
    const entries: DirEntry[] = [];
    for (const line of out.split("\n")) {
      if (!line) continue;
      const tab = line.indexOf("\t");
      if (tab < 0) continue;
      const type = line.slice(0, tab);
      const name = line.slice(tab + 1);
      if (!name) continue;
      entries.push({ name, isDirectory: type === "d" });
    }
    return entries;
  }

  async readFile(p: string): Promise<string> {
    return this.exec(`cat ${this.sh(this.abs(p))}`);
  }

  async readFileBatch(paths: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let i = 0; i < paths.length; i += BATCH_CHUNK) {
      const chunk = paths.slice(i, i + BATCH_CHUNK);
      // marker 含随机串：内容行理论上不可能撞上分帧行。
      const marker = `__AVFB_${process.pid}_${i}_${Math.random().toString(36).slice(2, 8)}__`;
      const body = chunk
        .map((p) => {
          const abs = this.abs(p);
          return `echo ${this.sh(marker + p)}; cat ${this.sh(abs)} 2>/dev/null; echo`;
        })
        .join("; ");
      // state.json 这类元数据都是小文件，但块数多，给足预算。
      const raw = await this.exec(body, 60_000);
      for (const [p, content] of parseFramedBatchOutput(raw, marker)) out.set(p, content);
    }
    return out;
  }

  async lineCountBatch(paths: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (let i = 0; i < paths.length; i += BATCH_CHUNK) {
      const chunk = paths.slice(i, i + BATCH_CHUNK);
      const body = chunk
        .map((p) => {
          const abs = this.abs(p);
          // n 为空（文件缺失）时 ${n:-0} 兜底；grep -c 计数为 0 时退出码非 0 但仍打印 0。
          // 打印调用方传入的 p（而非 abs）作 key，调用方按原路径查表。
          return `n=$(grep -cve '^$' ${this.sh(abs)} 2>/dev/null); printf '%s\\t%s\\n' ${this.sh(p)} "\${n:-0}"`;
        })
        .join("; ");
      // N 个 grep 顺序读完整个数据体（Kimi 千级会话 ≈ 数百 MB），预算放宽。
      const raw = await this.exec(body, 60_000);
      for (const [p, n] of parseCountBatchOutput(raw)) out.set(p, n);
    }
    return out;
  }

  async readFileBuffer(p: string): Promise<Buffer> {
    // OpenCode sqlite：base64 -w0 无换行整段输出，本地解码后写临时文件用 better-sqlite3 打开。
    // 这是唯一会落本地（临时）的数据；openDbFromBuffer 用完即删。
    const b64 = await this.exec(`base64 -w0 ${this.sh(this.abs(p))}`);
    return Buffer.from(b64.trim(), "base64");
  }

  async readHead(p: string, maxBytes: number): Promise<string> {
    return this.exec(`head -c ${Math.floor(maxBytes)} ${this.sh(this.abs(p))}`);
  }

  async lineCount(p: string): Promise<number> {
    const out = await this.exec(`grep -cve '^$' ${this.sh(this.abs(p))} || true`);
    return Number(out.trim()) || 0;
  }

  /**
   * 远端 sqlite 查询：整库 base64 拉回对 GB 级 db 不可行（内存/超时），
   * 改为在远端用 python3（stdlib sqlite3）执行，只把 rows JSON 拉回来。
   * 脚本/SQL/参数全部 base64 编码后拼进命令，天然 shell 安全。
   * 远端无 python3 时 exec 失败，由调用方（withSqliteDb）回退整库拷贝。
   */
  async querySqlite(rel: string, sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
    const b64 = (s: string) => Buffer.from(s, "utf-8").toString("base64");
    const scriptB64 = b64(REMOTE_PY_QUERY);
    const cmd = `echo ${scriptB64} | base64 -d | python3 - ${b64(this.abs(rel))} ${b64(sql)} ${b64(JSON.stringify(params))}`;
    const out = await this.exec(cmd);
    return JSON.parse(out);
  }

  async stat(p: string): Promise<FileStat> {
    // %W=birth(epoch,未知为0)，%Y=mtime(epoch)
    const out = await this.exec(`stat -c '%W %Y' ${this.sh(this.abs(p))}`);
    const parts = out.trim().split(/\s+/).map((n) => Number(n));
    const mtime = new Date((parts[1] ?? 0) * 1000);
    const birthtime = parts[0] && parts[0] > 0 ? new Date(parts[0] * 1000) : undefined;
    return { mtime, birthtime };
  }

  /**
   * 启发式 agent 发现的扫描：一条 GNU find 拿回 $HOME（含 .config/.local/share）下
   * 全部 sessions/projects/history 目录，单 RTT——逐目录 readDir 会是 N 个 RTT。
   * 输出绝对路径，本地按 home 前缀裁成相对路径。find 不可用/失败返回 []，
   * 该 source 不参与启发式发现（只显示已知注册表里的 agent）。
   */
  async scanAgentStorage(): Promise<string[]> {
    try {
      const home = this.abs(".");
      const homeNorm = home.endsWith("/") ? home.slice(0, -1) : home;
      const cmd = [
        `find ${this.sh(home)} ${this.sh(path.posix.join(home, ".config"))} ${this.sh(path.posix.join(home, ".local/share"))}`,
        "-mindepth 2 -maxdepth 2 -type d",
        `\\( -name sessions -o -name projects -o -name history \\) -printf '%p\\n'`,
      ].join(" ");
      const out = await this.exec(cmd);
      const rel: string[] = [];
      for (const line of out.split("\n")) {
        const p = line.trim();
        if (!p || !p.startsWith(homeNorm + "/")) continue;
        rel.push(p.slice(homeNorm.length + 1));
      }
      return rel;
    } catch {
      return [];
    }
  }

  /**
   * 文件驱动的发现（不依赖容器目录名）：一条 find 直接按扩展名找转录文件，
   * 输出 <mtime>\t<path>，本地反推 agent 根目录。剪枝在 find -prune 里做，单 RTT。
   *
   * 性能红线：这条命令跑在用户的整个 $HOME 上，必须快——
   * - maxdepth 5（extractTranscriptRoot 只认 ≤4 段路径，再深必属无效）；
   * - 剪枝表与 local 扫描共享（缓存/包管理器/构建目录全跳过）；
   * - 服务端 sort + head 截断，最多回传 2000 条。
   * 否则大 home（几十 GB 缓存）会在 30s exec 超时里死掉，SSH 端将永远发现不了。
   */
  async scanTranscriptFiles(): Promise<Array<{ rel: string; mtime: number }>> {
    try {
      const home = this.abs(".");
      const homeNorm = home.endsWith("/") ? home.slice(0, -1) : home;
      const prune = Array.from(TRANSCRIPT_PRUNE_DIRS)
        .map((d) => `-name ${this.sh(d)}`)
        .join(" -o ");
      const roots = [home, ".config", ".local/share", ".local/state"]
        .map((r) => this.sh(r === home ? r : path.posix.join(home, r)))
        .join(" ");
      const cmd = [
        `find ${roots} -maxdepth 5`,
        `\\( ${prune} \\) -prune -o`,
        "-type f \\( -name '*.jsonl' -o -name '*.json' \\)",
        "-printf '%T@\\t%p\\n' 2>/dev/null | sort -rn | head -2000",
      ].join(" ");
      // 全 home 扫描：剪枝后仍可能在大机器上耗时，给 60s 预算（普通命令仍 30s）。
      const out = await this.exec(cmd, 60_000);
      const files: Array<{ rel: string; mtime: number }> = [];
      for (const line of out.split("\n")) {
        const tab = line.indexOf("\t");
        if (tab <= 0) continue;
        const mtime = Number(line.slice(0, tab));
        const p = line.slice(tab + 1).trim();
        if (!Number.isFinite(mtime) || !p.startsWith(homeNorm + "/")) continue;
        files.push({ rel: p.slice(homeNorm.length + 1), mtime });
      }
      return files;
    } catch (e) {
      // 不静默：SSH 端发现失效时最常见的根因（find 缺失/超时/家目录不可读）必须能从日志看到。
      console.error("[ssh] scanTranscriptFiles failed:", e);
      return [];
    }
  }

  /**
   * 在 SSH 宿主机上列出运行中的 Docker 容器（不进容器）。
   * 只应在「没有配置 container」的 source 上调用——否则命令会被包进 docker exec。
   */
  async listDockerContainers(sudo = false): Promise<DockerContainer[]> {
    const docker = sudo ? "sudo -n docker" : "docker";
    const out = await this.exec(`${docker} ps --format '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}'`);
    return parseDockerPsOutput(out);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    try {
      this.client.end();
    } catch {}
  }
}
