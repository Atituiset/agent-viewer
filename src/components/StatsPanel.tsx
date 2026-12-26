"use client";

import { useT } from "@/components/i18n";
import { KIND_EXPORT_LABEL } from "@/lib/trajectory-export";
import type { CountEntry, SessionStats } from "@/lib/session-stats";

function formatDuration(ms?: number): string {
  if (ms == null || ms < 0) return "—";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2">
      <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle">{label}</div>
      <div className="mt-0.5 truncate text-sm font-semibold text-fg" title={value}>
        {value}
      </div>
    </div>
  );
}

function Distribution({ entries, label }: { entries: CountEntry[]; label: (key: string) => string }) {
  const max = Math.max(1, ...entries.map((entry) => entry.count));
  return (
    <div className="space-y-1">
      {entries.map((entry) => (
        <div key={entry.key} className="flex items-center gap-2 text-[11px]">
          <span className="w-28 flex-shrink-0 truncate text-fg-muted" title={label(entry.key)}>
            {label(entry.key)}
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-[var(--accent)]"
              style={{ width: `${(entry.count / max) * 100}%` }}
            />
          </div>
          <span className="w-8 flex-shrink-0 text-right text-fg-subtle">{entry.count}</span>
        </div>
      ))}
    </div>
  );
}

export default function StatsPanel({ stats }: { stats: SessionStats }) {
  const t = useT();
  const kindLabel = (key: string) => KIND_EXPORT_LABEL[key as keyof typeof KIND_EXPORT_LABEL] ?? key;

  return (
    <div className="flex-shrink-0 border-b border-[var(--sidebar-border)] bg-surface/50 px-6 py-3">
      <div className="mx-auto max-w-5xl">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Card label={t("stats.messages")} value={stats.messages.toLocaleString()} />
          <Card label={t("stats.turns")} value={stats.turns.toLocaleString()} />
          <Card label={t("stats.compactions")} value={stats.compactions.toLocaleString()} />
          <Card label={t("stats.toolCalls")} value={stats.toolCalls.toLocaleString()} />
          <Card label={t("stats.errors")} value={stats.errors.toLocaleString()} />
          <Card
            label={t("stats.inputTokens")}
            value={stats.tokensInput != null ? stats.tokensInput.toLocaleString() : "—"}
          />
          <Card
            label={t("stats.outputTokens")}
            value={stats.tokensOutput != null ? stats.tokensOutput.toLocaleString() : "—"}
          />
          <Card
            label={t("stats.cost")}
            value={stats.cost != null && stats.cost > 0 ? `$${stats.cost.toFixed(4)}` : "—"}
          />
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-fg-subtle">
          <span>
            {t("stats.duration")}: <span className="text-fg-muted">{formatDuration(stats.durationMs)}</span>
          </span>
          <span>
            user {stats.roles.user} · assistant {stats.roles.assistant} · system {stats.roles.system} · tool{" "}
            {stats.roles.tool}
          </span>
          {stats.runtimeEvents > 0 && <span>runtime {stats.runtimeEvents}</span>}
        </div>

        {stats.kinds.length === 0 && stats.models.length === 0 && stats.events.length === 0 ? (
          <p className="mt-3 text-[11px] text-fg-subtle">{t("stats.empty")}</p>
        ) : (
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            {stats.kinds.length > 0 && (
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                  {t("stats.kinds")}
                </div>
                <Distribution entries={stats.kinds} label={kindLabel} />
              </div>
            )}
            {stats.models.length > 0 && (
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                  {t("stats.models")}
                </div>
                <Distribution entries={stats.models} label={(key) => key} />
              </div>
            )}
            {stats.events.length > 0 && (
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                  {t("stats.events")}
                </div>
                <Distribution entries={stats.events} label={kindLabel} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}