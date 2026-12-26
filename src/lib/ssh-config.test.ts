import { describe, it, expect } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { parseSshConfig, discoverSshConfigMachines } from "./ssh-config";

describe("parseSshConfig", () => {
  it("parses host blocks with hostname/user/port/identityfile", () => {
    const hosts = parseSshConfig(
      [
        "# comment",
        "Host dev",
        "  HostName 192.168.1.10",
        "  User ubuntu",
        "  Port 2222",
        "  IdentityFile ~/.ssh/id_ed25519",
        "",
        "Host nas",
        "  HostName nas.local",
      ].join("\n")
    );
    expect(hosts).toHaveLength(2);
    expect(hosts[0]).toEqual({
      name: "dev",
      host: "192.168.1.10",
      user: "ubuntu",
      port: 2222,
      identityFile: "~/.ssh/id_ed25519",
    });
    expect(hosts[1]).toEqual({ name: "nas", host: "nas.local" });
  });

  it("skips wildcard and negated hosts, expands multiple aliases", () => {
    const hosts = parseSshConfig(
      ["Host *.internal", "  User root", "Host !banned a b", "  User deploy"].join("\n")
    );
    expect(hosts.map((h) => h.name)).toEqual(["a", "b"]);
    expect(hosts[0].user).toBe("deploy");
  });

  it("supports key=value syntax and keeps only the first IdentityFile", () => {
    const hosts = parseSshConfig(
      ["Host=box", "HostName=10.0.0.2", "IdentityFile=~/k1", "IdentityFile=~/k2"].join("\n")
    );
    expect(hosts[0].host).toBe("10.0.0.2");
    expect(hosts[0].identityFile).toBe("~/k1");
  });

  it("applies global directives as fallbacks, with host blocks taking precedence", () => {
    const hosts = parseSshConfig(
      [
        "User globaluser",
        "Port 2200",
        "IdentityFile ~/.ssh/global_key",
        "Host dev",
        "  HostName 192.168.1.10",
        "  User devuser",
        "",
        "Host nas",
        "  HostName nas.local",
      ].join("\n")
    );
    expect(hosts[0]).toMatchObject({
      name: "dev",
      user: "devuser",
      port: 2200,
      identityFile: "~/.ssh/global_key",
    });
    expect(hosts[1]).toMatchObject({ name: "nas", user: "globaluser", port: 2200 });
  });

  it("treats a literal Host * block as defaults but not conditional wildcards", () => {
    const hosts = parseSshConfig(
      [
        "Host *.internal",
        "  User internal",
        "  IdentityFile ~/.ssh/internal_key",
        "Host dev",
        "  HostName 10.0.0.1",
        "Host *",
        "  User fallback",
        "  IdentityFile ~/.ssh/work_key",
      ].join("\n")
    );
    expect(hosts).toHaveLength(1);
    expect(hosts[0]).toMatchObject({
      name: "dev",
      user: "fallback",
      identityFile: "~/.ssh/work_key",
    });
  });

  it("stops applying directives after an unevaluable Match block", () => {
    const hosts = parseSshConfig(
      ["Host dev", "  HostName 10.0.0.1", "Match host other", "  User matched", "Host nas"].join("\n")
    );
    expect(hosts.map((h) => h.name)).toEqual(["dev", "nas"]);
    expect(hosts[0].user).toBeUndefined();
    expect(hosts[1].user).toBeUndefined();
  });

  it("strips quotes around IdentityFile paths", () => {
    const hosts = parseSshConfig('Host dev\n  IdentityFile "~/.ssh/my key"');
    expect(hosts[0].identityFile).toBe("~/.ssh/my key");
  });
});

describe("discoverSshConfigMachines", () => {
  it("returns [] when ~/.ssh/config does not exist", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "av-sshcfg-"));
    expect(discoverSshConfigMachines(home)).toEqual([]);
  });

  it("maps hosts to auto machines with defaults", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "av-sshcfg-"));
    fs.mkdirSync(path.join(home, ".ssh"));
    fs.writeFileSync(path.join(home, ".ssh", "config"), "Host dev\n  HostName 192.168.1.10\n");
    const machines = discoverSshConfigMachines(home);
    expect(machines).toHaveLength(1);
    expect(machines[0].id).toBe("sshcfg-dev");
    expect(machines[0].type).toBe("ssh");
    expect(machines[0].port).toBe(22);
    expect(machines[0].auto).toBe(true);
    expect(machines[0].user).toBe(os.userInfo().username);
  });

  it("expands Include globs relative to ~/.ssh", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "av-sshcfg-"));
    const sshDir = path.join(home, ".ssh");
    fs.mkdirSync(path.join(sshDir, "config.d"), { recursive: true });
    fs.writeFileSync(
      path.join(sshDir, "config"),
      ["Include config.d/*", "Host local", "  HostName local.example"].join("\n")
    );
    fs.writeFileSync(
      path.join(sshDir, "config.d", "work"),
      ["Host work-linux", "  HostName 192.168.9.128", "  User zhx", "  IdentityFile ~/.ssh/work_key"].join("\n")
    );
    const machines = discoverSshConfigMachines(home);
    expect(machines.map((m) => m.name)).toEqual(["work-linux", "local"]);
    expect(machines[0]).toMatchObject({
      host: "192.168.9.128",
      user: "zhx",
      sshKey: "~/.ssh/work_key",
    });
  });

  it("does not loop on recursive Includes", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "av-sshcfg-"));
    const sshDir = path.join(home, ".ssh");
    fs.mkdirSync(sshDir);
    fs.writeFileSync(path.join(sshDir, "config"), "Include config\nHost dev\n  HostName 1.2.3.4\n");
    expect(discoverSshConfigMachines(home).map((m) => m.name)).toEqual(["dev"]);
  });
});
