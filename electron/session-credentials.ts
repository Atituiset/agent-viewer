/**
 * 仅存在于主进程内存中的 SSH 密码缓存（按 machine id）。
 *
 * 用途：自动发现的 ~/.ssh/config 机器不落盘，认证失败时 UI 会弹框让用户补密码；
 * 密码只用于本次进程生命周期，绝不写入 machines.json，也不回传给渲染进程。
 * 手动机器的密码仍走 machines.json + safeStorage，不经过这里。
 */
const passwords = new Map<string, string>();

export function setSessionPassword(machineId: string, password: string): void {
  passwords.set(machineId, password);
}

export function getSessionPassword(machineId: string): string | undefined {
  return passwords.get(machineId);
}

export function clearSessionPassword(machineId: string): void {
  passwords.delete(machineId);
}