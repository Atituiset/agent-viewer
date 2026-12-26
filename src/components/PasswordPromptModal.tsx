"use client";

import { useEffect, useRef, useState } from "react";
import type { MachineConfig } from "@/lib/types";
import { useT } from "@/components/i18n";

interface Props {
  machine: MachineConfig;
  /** 上一次尝试失败的原因（密码错误 / 连接错误）。 */
  error?: string | null;
  busy?: boolean;
  onSubmit: (password: string) => void;
  onClose: () => void;
}

/** SSH 认证失败后的补密码弹窗：密码只交给主进程内存，不落盘。 */
export default function PasswordPromptModal({ machine, error, busy, onSubmit, onClose }: Props) {
  const t = useT();
  const [password, setPassword] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Native modal owns focus, Esc and focus return. `closerequest` keeps the
  // dialog from being dismissed while an auth attempt is in flight.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const handleClose = () => {
      if (!busy) onClose();
    };
    const handleCancel = (event: Event) => {
      if (busy) event.preventDefault();
    };
    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
    };
  }, [onClose, busy]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    onSubmit(password);
  };

  const field =
    "w-full bg-surface-2 border border-line-strong rounded-lg px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus:outline-none focus:border-blue-500/60";

  return (
    <dialog
      ref={dialogRef}
      closedby="closerequest"
      aria-labelledby="auth-prompt-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line-strong bg-surface p-6 text-fg"
    >
        <h2 id="auth-prompt-title" className="text-lg font-semibold text-zinc-200 mb-1">
          {t("auth.title")}
        </h2>
        <p className="text-xs text-zinc-500 mb-4">
          {t("auth.body", { user: machine.user, host: machine.host })}
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="auth-password" className="text-xs text-zinc-500 block mb-1">
              {t("auth.password")}
            </label>
            <input
              id="auth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("auth.passwordPlaceholder")}
              autoComplete="current-password"
              disabled={busy}
              autoFocus
              className={field}
            />
            <p className="text-[11px] text-zinc-600 mt-1">{t("auth.passwordHint")}</p>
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
              disabled={busy}
              className="px-4 py-2 text-sm text-zinc-500 hover:text-zinc-300 transition-colors disabled:opacity-50"
            >
              {t("auth.cancel")}
            </button>
            <button
              type="submit"
              disabled={busy || !password}
              className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors disabled:opacity-50"
            >
              {busy ? t("auth.connecting") : t("auth.submit")}
            </button>
          </div>
        </form>
    </dialog>
  );
}