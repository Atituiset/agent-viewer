"use client";

import type { MachineConfig } from "@/lib/types";
import { useT } from "@/components/i18n";

interface Props {
  machines: MachineConfig[];
  onSelect: (machine: MachineConfig) => void;
  onRemove: (id: string) => void;
}

export default function MachineCards({ machines, onSelect, onRemove }: Props) {
  const t = useT();
  if (machines.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-zinc-600">
        <div className="text-center">
          <div className="text-5xl mb-4">🖥️</div>
          <h2 className="text-lg font-medium text-zinc-400">{t("machines.empty.title")}</h2>
          <p className="text-sm mt-2">{t("machines.empty.body")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto scrollbar-thin p-8">
      <div className="max-w-5xl mx-auto">
        <h1 className="text-2xl font-bold text-zinc-100 mb-1">{t("machines.title")}</h1>
        <p className="text-sm text-zinc-500 mb-8">{t("machines.subtitle")}</p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {machines.map((m) => (
            <div
              key={m.id}
              className="group relative overflow-hidden rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface)] shadow-sm transition-all hover:bg-[var(--surface-2)] hover:border-line-strong focus-within:ring-2 focus-within:ring-blue-500/60"
            >
              <button
                type="button"
                onClick={() => onSelect(m)}
                aria-label={m.type === "wsl" ? `${m.name} (WSL)` : `${m.name} (${m.user}@${m.host}:${m.port})`}
                className="absolute inset-0 z-0 rounded-xl focus:outline-none"
              />
              <div className="pointer-events-none relative z-10 p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-lg ${
                      m.type === "local" ? "bg-emerald-900/30" : m.type === "wsl" ? "bg-amber-900/30" : "bg-blue-900/30"
                    }`}>
                      {m.type === "local" ? "🏠" : m.type === "wsl" ? "🐧" : "🖥️"}
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-zinc-200">{m.name}</h3>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        {m.type === "local" ? t("machines.local") : m.type === "wsl" ? `WSL · ${m.user}` : `${m.user}@${m.host}:${m.port}`}
                      </p>
                    </div>
                  </div>
                  <span className={`w-2.5 h-2.5 rounded-full mt-1.5 ${
                    m.status === "online" ? "bg-green-500" : m.status === "offline" ? "bg-red-500" : "bg-zinc-500"
                  }`} />
                </div>
                <div className="flex items-center gap-3 text-xs text-zinc-600">
                  <span className="px-2 py-0.5 rounded bg-zinc-800 uppercase tracking-wider font-medium">
                    {m.type}
                  </span>
                  {m.auto && (
                    <span
                      className="px-2 py-0.5 rounded bg-zinc-800/50 text-zinc-500 tracking-wider font-medium"
                      title={m.type === "wsl" ? t("machines.wslAutoHint") : t("machines.autoHint")}
                    >
                      auto
                    </span>
                  )}
                  <span>{m.type === "wsl" ? m.distro : m.host}</span>
                </div>
              </div>
              {m.type !== "local" && (
                <button
                  onClick={(e) => { e.stopPropagation(); onRemove(m.id); }}
                  className="absolute top-3 right-3 z-20 text-zinc-700 hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-sm"
                  title={t("machines.remove")}
                  aria-label={t("machines.remove")}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
