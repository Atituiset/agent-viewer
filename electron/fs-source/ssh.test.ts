import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  resolvePrivateKey,
  ConcurrencyLimiter,
  isAuthError,
  wrapContainerCommand,
  parseDockerPsOutput,
  parseFramedBatchOutput,
  parseCountBatchOutput,
  SshFileSource,
} from "./ssh";

// mock ssh2：FakeClient 复刻 SshFileSource 用到的事件面（on/off/emit/exec/end），
// connect() 异步发 ready/error，模拟真实 TCP 握手时序。全部状态挂在静态字段上便于断言。
const ssh2Mock = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void;
  class FakeClient {
    static connectCalls: unknown[] = [];
    static failAllConnects = false;
    private handlers: Record<string, Handler[]> = {};
    on(ev: string, fn: Handler) {
      (this.handlers[ev] ??= []).push(fn);
      return this;
    }
    off(ev: string, fn: Handler) {
      const list = this.handlers[ev];
      if (list) this.handlers[ev] = list.filter((f) => f !== fn);
      return this;
    }
    emit(ev: string, ...args: unknown[]) {
      for (const fn of [...(this.handlers[ev] ?? [])]) fn(...args);
      return this;
    }
    connect(opts: unknown) {
      FakeClient.connectCalls.push(opts);
      setImmediate(() => {
        if (FakeClient.failAllConnects) this.emit("error", new Error("connection failed"));
        else this.emit("ready");
      });
      return this;
    }
    exec(cmd: string, cb: (e: Error | null, stream: unknown) => void) {
      setImmediate(() => {
        const stream = {
          stderr: { on: () => {} },
          on: (ev: string, fn: Handler) => {
            if (ev === "data") setImmediate(() => fn(cmd.includes("HOME") ? Buffer.from("/root") : Buffer.from("")));
            else if (ev === "close") setImmediate(() => fn(0));
          },
        };
        cb(null, stream);
      });
      return this;
    }
    end() {}
  }
  return { FakeClient };
});

vi.mock("ssh2", () => ({ Client: ssh2Mock.FakeClient }));

function tmpHome(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "av-ssh-"));
}

describe("resolvePrivateKey", () => {
  it("treats the configured value as a path and reads the file", () => {
    const home = tmpHome();
    const keyPath = path.join(home, "mykey");
    fs.writeFileSync(keyPath, "KEY-DATA");
    expect(resolvePrivateKey(keyPath, home)?.toString()).toBe("KEY-DATA");
  });

  it("expands ~ against the given home", () => {
    const home = tmpHome();
    fs.mkdirSync(path.join(home, ".ssh"));
    fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "HOME-KEY");
    expect(resolvePrivateKey("~/.ssh/id_rsa", home)?.toString()).toBe("HOME-KEY");
  });

  it("falls back to inline key content when the path does not exist", () => {
    const home = tmpHome();
    expect(resolvePrivateKey("-----BEGIN KEY-----xyz", home)?.toString()).toBe("-----BEGIN KEY-----xyz");
  });

  it("uses default identity files when nothing is configured", () => {
    const home = tmpHome();
    fs.mkdirSync(path.join(home, ".ssh"));
    fs.writeFileSync(path.join(home, ".ssh", "id_ed25519"), "DEFAULT-KEY");
    expect(resolvePrivateKey(undefined, home)?.toString()).toBe("DEFAULT-KEY");
  });

  it("returns undefined when no key is available", () => {
    expect(resolvePrivateKey(undefined, tmpHome())).toBeUndefined();
  });

  it("expands ssh_config %d tokens and strips quotes", () => {
    const home = tmpHome();
    fs.mkdirSync(path.join(home, ".ssh"));
    fs.writeFileSync(path.join(home, ".ssh", "work_key"), "WORK-KEY");
    expect(resolvePrivateKey('"%d/.ssh/work_key"', home)?.toString()).toBe("WORK-KEY");
  });
});

describe("wrapContainerCommand", () => {
  it("leaves the command untouched without a container", () => {
    expect(wrapContainerCommand("printf ok")).toBe("printf ok");
  });

  it("wraps the command in docker exec with safe quoting", () => {
    const out = wrapContainerCommand("cat '/root/a b'", "dev box", "dev'user");
    expect(out).toBe(`docker exec -u 'dev'\\''user' 'dev box' sh -c 'cat '\\''/root/a b'\\'''`);
  });

  it("uses non-interactive sudo when requested", () => {
    expect(wrapContainerCommand("id", "dev", undefined, true)).toBe("sudo -n docker exec 'dev' sh -c 'id'");
  });
});

describe("parseDockerPsOutput", () => {
  it("parses id/name/image/status lines", () => {
    const out = "39069bbb8f22\tzhx-dev\tzhx-dev-all:latest\tUp 42 hours\n";
    expect(parseDockerPsOutput(out)).toEqual([
      { id: "39069bbb8f22", name: "zhx-dev", image: "zhx-dev-all:latest", status: "Up 42 hours" },
    ]);
  });

  it("ignores blank and malformed lines", () => {
    expect(parseDockerPsOutput("\n\tname-only\nabc\tname\n")).toEqual([
      { id: "abc", name: "name", image: "", status: "" },
    ]);
  });
});

describe("isAuthError", () => {
  it("recognizes ssh2 client-authentication failures", () => {
    const e = Object.assign(new Error("All configured authentication methods failed"), {
      level: "client-authentication",
    });
    expect(isAuthError(e)).toBe(true);
  });

  it("does not treat transport or host-key failures as auth failures", () => {
    expect(isAuthError(new Error("Timed out while waiting for handshake"))).toBe(false);
    expect(isAuthError(new Error("Host key verification failed"))).toBe(false);
    expect(isAuthError(undefined)).toBe(false);
  });
});

describe("batch output parsers", () => {
  it("parseFramedBatchOutput splits file contents by marker lines", () => {
    const marker = "__AVFB_42_0_abc123__";
    // 脚本形态：echo marker<path>; cat <path>; echo —— cat 后的 echo 保证下一个 marker 独占一行。
    const raw = `${marker}a/state.json\n{"a":1}\n\n${marker}b/state.json\n{"b":\n2}\n\n`;
    const m = parseFramedBatchOutput(raw, marker);
    expect(JSON.parse(m.get("a/state.json")!)).toEqual({ a: 1 });
    expect(JSON.parse(m.get("b/state.json")!)).toEqual({ b: 2 });
    expect(m.size).toBe(2);
  });

  it("parseCountBatchOutput parses path<TAB>count lines and rejects garbage", () => {
    const m = parseCountBatchOutput("a/wire.jsonl\t12\nb/wire.jsonl\t0\ngarbage-line\nc/wire.jsonl\tnotanumber\n");
    expect(m.get("a/wire.jsonl")).toBe(12);
    expect(m.get("b/wire.jsonl")).toBe(0);
    expect(m.has("c/wire.jsonl")).toBe(false);
    expect(m.size).toBe(2);
  });
});

describe("SshFileSource handshake reuse", () => {
  beforeEach(() => {
    ssh2Mock.FakeClient.connectCalls.length = 0;
    ssh2Mock.FakeClient.failAllConnects = false;
  });

  // 回归：旧实现 ensureConnected 无条件掐掉构造函数发起的握手再重连，
  // 每次连接实际做两遍完整握手，慢链路上第一遍还常被 15s readyTimeout 拖死。
  it("init reuses the constructor's handshake and connects exactly once", async () => {
    const src = new SshFileSource({ host: "h", port: 22, username: "u", privateKey: "/nonexistent" });
    await src.init();
    expect(ssh2Mock.FakeClient.connectCalls).toHaveLength(1);
    expect(src.home).toBe("/root");
    await src.dispose();
  });

  it("lazily reconnects once after the connection drops", async () => {
    const src = new SshFileSource({ host: "h", port: 22, username: "u", privateKey: "/nonexistent" });
    await src.init();
    expect(ssh2Mock.FakeClient.connectCalls).toHaveLength(1);
    (src as unknown as { client: InstanceType<typeof ssh2Mock.FakeClient> }).client.emit("close");
    await src.exists("/x");
    expect(ssh2Mock.FakeClient.connectCalls).toHaveLength(2);
    await src.dispose();
  });

  it("propagates handshake failure to the caller after one retry", async () => {
    ssh2Mock.FakeClient.failAllConnects = true;
    const src = new SshFileSource({ host: "h", port: 22, username: "u", privateKey: "/nonexistent" });
    await expect(src.init()).rejects.toThrow("connection failed");
    // 初次握手 + execUnlocked 的一次重连重试。
    expect(ssh2Mock.FakeClient.connectCalls).toHaveLength(2);
    await src.dispose();
  });
});

describe("ConcurrencyLimiter", () => {
  it("never runs more than the configured number of jobs", async () => {
    const limiter = new ConcurrencyLimiter(2);
    let active = 0;
    let peak = 0;
    const jobs = Array.from({ length: 10 }, () =>
      limiter.run(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 2));
        active--;
      })
    );
    await Promise.all(jobs);
    expect(peak).toBe(2);
  });

  it("releases the slot when a job throws", async () => {
    const limiter = new ConcurrencyLimiter(1);
    await expect(limiter.run(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(limiter.run(async () => "ok")).resolves.toBe("ok");
  });
});
