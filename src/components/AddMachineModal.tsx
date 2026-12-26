"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/i18n";
import type { DockerContainer } from "@/lib/types";

interface Props {
  /** 添加失败时显示的错误（保持弹窗打开）。 */
  error?: string | null;
  onAdd: (machine: {
    name: string;
    host: string;
    user: string;
    port: number;
    authMethod: "sshKey" | "password";
    sshKey?: string;
    password?: string;
    container?: string;
    containerUser?: string;
    containerSudo?: boolean;
  }) => void;
  onClose: () => void;
}

export default function AddMachineModal({ error, onAdd, onClose }: Props) {
  const t = useT();
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [user, setUser] = useState("");
  const [port, setPort] = useState("22");
  const [authMethod, setAuthMethod] = useState<"sshKey" | "password">("sshKey");
  const [sshKey, setSshKey] = useState("");
  const [password, setPassword] = useState("");
  // 可选：宿主机上没有 agent 数据、真正环境在 Docker 容器里时填容器名。
  const [container, setContainer] = useState("");
  const [containerUser, setContainerUser] = useState("");
  const [containerSudo, setContainerSudo] = useState(false);
  // 通过宿主机 `docker ps` 拉到的容器列表；null = 还没检测过。
  const [containers, setContainers] = useState<DockerContainer[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Native modal: the browser owns focus containment, Esc, the top layer and
  // returning focus to the trigger. We only mirror its close into React state.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const handleClose = () => onClose();
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose]);

  /** 临时用表单里的凭据连上宿主机，列出 docker ps，供用户点选。 */
  const scanContainers = async () => {
    if (!host || !user || scanning) return;
    setScanning(true);
    setScanError(null);
    try {
      const r = await window.api.machines.listContainers({
        host,
        user,
        port: parseInt(port) || 22,
        password: authMethod === "password" && password ? password : undefined,
        sshKey: authMethod === "sshKey" && sshKey ? sshKey : undefined,
        containerSudo,
      });
      if (r.error) {
        setScanError(r.error);
        setContainers([]);
        return;
      }
      const list = r.data || [];
      setContainers(list);
      if (list.length === 1) setContainer(list[0].name);
    } catch (e) {
      setScanError(String(e));
      setContainers([]);
    } finally {
      setScanning(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!host || !user) return;
    onAdd({
      name: name || host,
      host,
      user,
      port: parseInt(port) || 22,
      authMethod,
      sshKey: authMethod === "sshKey" && sshKey ? sshKey : undefined,
      password: authMethod === "password" && password ? password : undefined,
      container: container.trim() || undefined,
      containerUser: container.trim() && containerUser.trim() ? containerUser.trim() : undefined,
      containerSudo: container.trim() && containerSudo ? true : undefined,
    });
  };

  const field =
    "w-full bg-surface-2 border border-line-strong rounded-lg px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus:outline-none focus:border-blue-500/60";
  const labelCls = "text-xs text-fg-subtle block mb-1";

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="add-machine-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line-strong bg-surface p-6 text-fg"
    >
        <h2 id="add-machine-title" className="text-lg font-semibold text-zinc-200 mb-4">
          {t("add.title")}
        </h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="am-name" className={labelCls}>{t("add.name")}</label>
            <input
              id="am-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-server"
              autoFocus
              className={field}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="am-host" className={labelCls}>{t("add.host")}</label>
              <input
                id="am-host"
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="192.168.1.100"
                required
                className={field}
              />
            </div>
            <div>
              <label htmlFor="am-port" className={labelCls}>{t("add.port")}</label>
              <input
                id="am-port"
                type="text"
                inputMode="numeric"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className={field}
              />
            </div>
          </div>
          <div>
            <label htmlFor="am-user" className={labelCls}>{t("add.user")}</label>
            <input
              id="am-user"
              type="text"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="ubuntu"
              required
              className={field}
            />
          </div>
          <div>
            <span className={`${labelCls} mb-1.5`}>{t("add.auth")}</span>
            <div className="flex gap-2" role="radiogroup" aria-label={t("add.auth")}>
              <button
                type="button"
                role="radio"
                aria-checked={authMethod === "sshKey"}
                onClick={() => setAuthMethod("sshKey")}
                className={`flex-1 px-3 py-2 text-xs rounded-lg border transition-colors ${
                  authMethod === "sshKey"
                    ? "border-blue-500 bg-blue-500/10 text-blue-400"
                    : "border-zinc-700 bg-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
              >
                SSH Key
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={authMethod === "password"}
                onClick={() => setAuthMethod("password")}
                className={`flex-1 px-3 py-2 text-xs rounded-lg border transition-colors ${
                  authMethod === "password"
                    ? "border-blue-500 bg-blue-500/10 text-blue-400"
                    : "border-zinc-700 bg-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
              >
                Password
              </button>
            </div>
          </div>
          {authMethod === "sshKey" ? (
            <div>
              <label htmlFor="am-sshkey" className={labelCls}>{t("add.keyPath")}</label>
              <input
                id="am-sshkey"
                type="text"
                value={sshKey}
                onChange={(e) => setSshKey(e.target.value)}
                placeholder="~/.ssh/id_rsa"
                className={field}
              />
            </div>
          ) : (
            <div>
              <label htmlFor="am-password" className={labelCls}>{t("add.password")}</label>
              <input
                id="am-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("add.passwordPlaceholder")}
                className={field}
              />
              <p className="text-[11px] text-zinc-600 mt-1">{t("add.passwordHint")}</p>
            </div>
          )}
          <div className="border-t border-zinc-800 pt-3 space-y-3">
            <p className="text-[11px] text-zinc-600">{t("add.containerHint")}</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="am-container" className="text-xs text-zinc-500">
                    {t("add.container")}
                  </label>
                  <button
                    type="button"
                    onClick={scanContainers}
                    disabled={!host || !user || scanning}
                    className="text-[11px] px-2 py-0.5 rounded-md border border-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors disabled:opacity-50"
                  >
                    {scanning ? t("add.scanning") : t("add.scanContainers")}
                  </button>
                </div>
                <input
                  id="am-container"
                  type="text"
                  list="am-containers"
                  value={container}
                  onChange={(e) => setContainer(e.target.value)}
                  placeholder="dev-container"
                  className={field}
                />
                <datalist id="am-containers">
                  {containers?.map((c) => (
                    <option key={c.id} value={c.name}>{`${c.image} (${c.status})`}</option>
                  ))}
                </datalist>
                {containers !== null && containers.length === 0 && !scanError && (
                  <p className="text-[11px] text-amber-500/80 mt-1">{t("add.noContainers")}</p>
                )}
                {scanError && (
                  <p className="text-[11px] text-red-400 mt-1 break-words">{scanError}</p>
                )}
              </div>
              <div>
                <label htmlFor="am-container-user" className={labelCls}>{t("add.containerUser")}</label>
                <input
                  id="am-container-user"
                  type="text"
                  value={containerUser}
                  onChange={(e) => setContainerUser(e.target.value)}
                  placeholder={t("add.containerUserPlaceholder")}
                  className={field}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-500">
              <input
                type="checkbox"
                checked={containerSudo}
                onChange={(e) => setContainerSudo(e.target.checked)}
                className="accent-blue-600"
              />
              {t("add.containerSudo")}
            </label>
          </div>
          {error && (
            <div role="alert" className="px-3 py-2 rounded-lg border border-red-800/60 bg-red-900/20 text-red-300 text-xs break-words">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-3 pt-2">
<button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm text-fg-subtle hover:text-fg transition-colors"
              >
              {t("add.cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors"
            >
              {t("add.submit")}
            </button>
          </div>
        </form>
    </dialog>
  );
}
