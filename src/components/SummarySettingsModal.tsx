"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/i18n";
import type { SummarySettings, SummarySettingsInput } from "@/lib/types";

interface Props {
  settings: SummarySettings;
  busy?: boolean;
  error?: string | null;
  onSave: (settings: SummarySettingsInput) => void;
  onClose: () => void;
}

function isExternal(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

export default function SummarySettingsModal({ settings, busy, error, onSave, onClose }: Props) {
  const t = useT();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [model, setModel] = useState(settings.model);
  const [apiKey, setApiKey] = useState<string | undefined>(undefined);
  const [hasSavedKey, setHasSavedKey] = useState(settings.hasApiKey);
  const [allowExternal, setAllowExternal] = useState(settings.allowExternal);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const endpointRef = useRef<HTMLInputElement>(null);
  const modelRef = useRef<HTMLInputElement>(null);
  const external = isExternal(baseUrl);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const handleClose = () => onClose();
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!baseUrl.trim() || !model.trim()) {
      setValidationError(t("summary.required"));
      (baseUrl.trim() ? modelRef : endpointRef).current?.focus();
      return;
    }
    setValidationError(null);
    onSave({ enabled, baseUrl, model, allowExternal, apiKey });
  };

  const field = "w-full rounded-lg border border-line-strong bg-surface-2 px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus:border-blue-500/60 focus:outline-none";
  const label = "mb-1 block text-xs text-fg-subtle";
  const shownError = validationError || error;

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="summary-settings-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line-strong bg-surface p-6 text-fg"
    >
      <h2 id="summary-settings-title" className="mb-4 text-lg font-semibold text-zinc-200">
        {t("summary.settings")}
      </h2>
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          {t("summary.enabled")}
        </label>
        <div>
          <label htmlFor="summary-endpoint" className={label}>{t("summary.endpoint")}</label>
          <input
            ref={endpointRef}
            id="summary-endpoint"
            type="url"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="http://127.0.0.1:11434/v1"
            aria-invalid={submitted && !baseUrl.trim()}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="summary-model" className={label}>{t("summary.model")}</label>
          <input
            ref={modelRef}
            id="summary-model"
            type="text"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder="qwen2.5:3b"
            aria-invalid={submitted && !model.trim()}
            className={field}
          />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="summary-api-key" className={label}>{t("summary.apiKey")}</label>
            {hasSavedKey && (
              <button
                type="button"
                onClick={() => { setApiKey(""); setHasSavedKey(false); }}
                className="mb-1 text-[11px] text-zinc-500 hover:text-zinc-300"
              >
                {t("summary.apiKeyClear")}
              </button>
            )}
          </div>
          <input
            id="summary-api-key"
            type="password"
            value={apiKey ?? ""}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={hasSavedKey ? t("summary.apiKeySaved") : "sk-…"}
            autoComplete="off"
            className={field}
          />
        </div>
        {external && (
          <div className="rounded-lg border border-amber-800/60 bg-amber-900/10 p-3">
            <p className="mb-2 text-xs text-amber-300">{t("summary.externalWarning")}</p>
            <label className="flex cursor-pointer items-start gap-2 text-xs text-amber-200">
              <input
                type="checkbox"
                checked={allowExternal}
                onChange={(event) => setAllowExternal(event.target.checked)}
                className="mt-0.5"
              />
              {t("summary.allowExternal")}
            </label>
          </div>
        )}
        <p className="text-[11px] leading-relaxed text-zinc-500">{t("summary.privacy")}</p>
        {shownError && <div role="alert" className="rounded-lg bg-red-900/20 px-3 py-2 text-xs text-red-300">{shownError}</div>}
        <div className="flex justify-end gap-2 border-t border-zinc-800 pt-4">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            disabled={busy}
            className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
          >
            {t("summary.cancel")}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {busy ? t("summary.saving") : t("summary.save")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
