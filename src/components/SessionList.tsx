"use client";

import { useState } from "react";
import type { ToolSession, DetectedTool } from "@/lib/types";
import { useT, type MsgKey } from "@/components/i18n";
import { displayProjectPath, OTHER_PROJECT, sessionDisplayTitle, sessionMetaText, sessionProject } from "@/lib/session-project";
import CopyButton from "@/components/CopyButton";
import SearchField from "@/components/SearchField";

interface Props {
  sessions: ToolSession[];
  tool: DetectedTool;
  onSelect: (session: ToolSession) => void;
  error?: string | null;
}

export default function SessionList({ sessions, tool, onSelect, error }: Props) {
  const t = useT();
  const [search, setSearch] = useState("");

  const timeAgo = (ts: string | number): string => {
    const d = typeof ts === "number" ? new Date(ts) : new Date(ts);
    // eslint-disable-next-line react-hooks/purity -- 相对时间本质上就需要“当下时刻”；本组件任何状态变化都会重渲染刷新它
    const diff = Date.now() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return t("time.minAgo", { n: mins });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t("time.hourAgo", { n: hours });
    const days = Math.floor(hours / 24);
    if (days < 30) return t("time.dayAgo", { n: days });
    return d.toLocaleDateString();
  };

  const filtered = search
    ? sessions.filter((s) => {
        const q = search.toLowerCase();
        return (
          (s.title || "").toLowerCase().includes(q) ||
          (s.generatedTitle || "").toLowerCase().includes(q) ||
          (s.summary || "").toLowerCase().includes(q) ||
          (s.project || "").toLowerCase().includes(q) ||
          (s.directory || "").toLowerCase().includes(q) ||
          (s.model || "").toLowerCase().includes(q)
        );
      })
    : sessions;

  const grouped = filtered.reduce<Record<string, ToolSession[]>>((acc, s) => {
    const key = sessionProject(s);
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});

  const msgCountKey = (n: number): MsgKey => (n === 1 ? "sessions.countOne" : "sessions.count");

  const highlight = (text: string) => {
    if (!search) return text;
    const index = text.toLowerCase().indexOf(search.toLowerCase());
    if (index < 0) return text;
    return (
      <>
        {text.slice(0, index)}
        <mark className="rounded bg-blue-500/30 px-0.5 text-fg">{text.slice(index, index + search.length)}</mark>
        {text.slice(index + search.length)}
      </>
    );
  };

  return (
    <div className="h-full overflow-y-auto scrollbar-thin p-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center gap-3 mb-1">
          <span
            className="w-8 h-8 rounded-lg flex items-center justify-center text-lg"
            style={{ backgroundColor: tool.color + "18" }}
          >
            {tool.icon}
          </span>
          <h1 className="text-2xl font-bold text-zinc-100">{t("sessions.title", { tool: tool.name })}</h1>
        </div>
        <p className="text-sm text-zinc-500 mb-6">
          {t(msgCountKey(filtered.length), { n: filtered.length })}
          {search && filtered.length !== sessions.length && ` (${t("sessions.filteredFrom", { n: sessions.length })})`}
        </p>

        {error && (
          <div className="mb-6 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
            <span className="font-medium">{t("sessions.error")}</span> {error}
          </div>
        )}

        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={t("sessions.searchPlaceholder")}
          clearLabel={t("sessions.clear")}
          className="mb-6"
        />

        {Object.entries(grouped).map(([group, groupSessions]) => (
          <div key={group} className="mb-6">
            <h2
              className={`mb-3 px-1 text-xs font-semibold tracking-wider text-zinc-400 ${
                group === OTHER_PROJECT ? "uppercase" : "font-mono normal-case"
              }`}
              title={group === OTHER_PROJECT ? undefined : group}
            >
              {group === OTHER_PROJECT ? t("sessions.other") : displayProjectPath(group)}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {groupSessions.map((s) => (
                <div
                  key={s.id}
                  className="group relative rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface)] shadow-sm hover:bg-[var(--surface-2)] hover:border-line-strong transition-all focus-within:ring-2 focus-within:ring-blue-500/60"
                >
                  <button
                    type="button"
                    onClick={() => onSelect(s)}
                    aria-label={sessionDisplayTitle(s)}
                    className="absolute inset-0 z-0 rounded-xl focus:outline-none"
                  />
                  <div className="pointer-events-none relative z-10 p-4">
                    <div className="flex items-start gap-2 pr-14">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-zinc-200 truncate leading-snug">
                          {highlight(sessionDisplayTitle(s))}
                        </div>
                        {s.summary && (
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-500">{s.summary}</p>
                        )}
                        <div className="mt-1 truncate font-mono text-[10px] text-zinc-500" title={s.id}>
                          id: {s.id}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 mt-2 text-xs text-zinc-600">
                      <span>{timeAgo(s.createdAt)}</span>
                      <span>·</span>
                      <span>{t("sessions.msgs", { n: s.messageCount })}</span>
                      {s.model && (
                        <>
                          <span>·</span>
                          <span className="truncate">{s.model}</span>
                        </>
                      )}
                      {s.cost != null && s.cost > 0 && (
                        <>
                          <span>·</span>
                          <span>${s.cost.toFixed(4)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <CopyButton
                    text={sessionMetaText(s, tool.name)}
                    className="absolute right-3 top-3 z-20 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  />
                </div>
              ))}
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="text-center text-zinc-600 py-20">
            <div className="text-4xl mb-3">📭</div>
            <p>{search ? t("sessions.emptySearch") : t("sessions.empty")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
