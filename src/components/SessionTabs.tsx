"use client";

import { useT } from "@/components/i18n";

export interface SessionTabInfo {
  key: string;
  title: string;
  color: string;
}

interface Props {
  tabs: SessionTabInfo[];
  activeKey: string | null;
  splitKey: string | null;
  onActivate: (key: string) => void;
  onClose: (key: string) => void;
  onToggleSplit: () => void;
}

export default function SessionTabs({ tabs, activeKey, splitKey, onActivate, onClose, onToggleSplit }: Props) {
  const t = useT();
  if (tabs.length === 0) return null;

  return (
    <div className="flex flex-shrink-0 items-center gap-1 overflow-x-auto scrollbar-thin border-b border-[var(--sidebar-border)] bg-surface px-2 py-1.5">
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        const split = tab.key === splitKey;
        return (
          <div
            key={tab.key}
            className={`group flex min-w-0 flex-shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] ${
              active
                ? "border-line-strong bg-[var(--accent-soft)] text-fg"
                : "border-transparent text-fg-muted hover:bg-surface-2"
            }`}
          >
            <button
              type="button"
              onClick={() => onActivate(tab.key)}
              aria-current={active ? "true" : undefined}
              className="flex min-w-0 max-w-[220px] items-center gap-1.5 text-left"
              title={tab.title}
            >
              <span
                className="h-1.5 w-1.5 flex-shrink-0 rounded-full"
                style={{ backgroundColor: tab.color }}
                aria-hidden="true"
              />
              <span className="truncate">{tab.title}</span>
            </button>
            {split && (
              <span className="text-[9px] text-blue-400" title={t("tabs.splitActive")} aria-label={t("tabs.splitActive")}>
                ▣
              </span>
            )}
            <button
              type="button"
              onClick={() => onClose(tab.key)}
              title={t("tabs.close")}
              aria-label={t("tabs.close")}
              className="rounded px-0.5 text-fg-subtle opacity-0 transition-opacity hover:text-fg group-hover:opacity-100 focus-visible:opacity-100"
            >
              ✕
            </button>
          </div>
        );
      })}

      <button
        type="button"
        onClick={onToggleSplit}
        disabled={tabs.length < 2}
        aria-pressed={!!splitKey}
        title={t("tabs.compareHint")}
        aria-label={t("tabs.compare")}
        className={`ml-auto flex-shrink-0 rounded-md border px-2 py-1 text-[11px] transition-colors disabled:opacity-40 ${
          splitKey
            ? "border-blue-500/50 bg-blue-500/10 text-blue-300"
            : "border-line text-fg-subtle hover:text-fg"
        }`}
      >
        {t("tabs.compare")}
      </button>
    </div>
  );
}