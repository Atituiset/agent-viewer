"use client";

import { useMemo, useState } from "react";
import type { ConversationMessage } from "@/lib/types";
import { useT, type MsgKey } from "@/components/i18n";
import CopyButton from "./CopyButton";

interface Props {
  events: ConversationMessage[];
}

const KIND_KEY: Record<string, MsgKey> = {
  handshake: "runtime.handshake",
  "prompt-change": "runtime.promptChange",
  "mcp-register": "runtime.mcpRegister",
  "mcp-unregister": "runtime.mcpUnregister",
  "skill-discover": "runtime.skillDiscover",
  "tool-register": "runtime.toolRegister",
  "tool-unregister": "runtime.toolUnregister",
  mode: "runtime.mode",
};

const KIND_ICON: Record<string, string> = {
  handshake: "⚙",
  "prompt-change": "✎",
  "mcp-register": "⬡",
  "mcp-unregister": "⬡",
  "skill-discover": "✦",
  "tool-register": "✚",
  "tool-unregister": "✚",
  mode: "◐",
};

function displayValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function shortHash(value: string): string {
  return value.length > 14 ? value.slice(0, 12) + "…" : value;
}

function eventText(event: ConversationMessage): string {
  const detail = event.runtime?.detail ?? {};
  return [event.content, Object.keys(detail).length ? JSON.stringify(detail, null, 2) : ""]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * LLM 握手 / 运行时事实的独立面板。默认折叠；不和主轨迹抢空间，
 * 也不参与轨迹的筛选/搜索。
 */
export default function RuntimePanel({ events }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);

  const sorted = useMemo(
    () => [...events].sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
    [events]
  );

  return (
    <div className="flex-shrink-0 border-b border-[var(--sidebar-border)] bg-zinc-900/20">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-6 py-2 text-left text-[11px] text-zinc-400 hover:bg-zinc-800/30"
      >
        <span className="text-sm text-amber-400">⚙</span>
        <span className="font-medium">{t("runtime.title")}</span>
        <span className="text-zinc-500">{sorted.length}</span>
        <span className="ml-auto text-[10px] text-zinc-500">{open ? "▾" : "▸"}</span>
      </button>

      {open && (
        <div className="max-h-80 overflow-y-auto scrollbar-thin px-6 pb-3">
          <div className="space-y-2">
            {sorted.map((event) => {
              const kind = event.runtime?.kind ?? "mode";
              const label = t(KIND_KEY[kind] ?? "runtime.mode");
              const icon = KIND_ICON[kind] ?? "•";
              const detail = event.runtime?.detail ?? {};
              const meta = Object.entries(detail)
                .filter(([, value]) => value !== null && value !== undefined && value !== "")
                .slice(0, 12);
              const isPrompt = kind === "handshake" || kind === "prompt-change";

              return (
                <div
                  key={event.id}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2"
                >
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-amber-400">{icon}</span>
                    <span className="font-medium text-zinc-300">{label}</span>
                    {event.agentLabel && (
                      <span className="rounded border border-indigo-800/40 bg-indigo-900/30 px-1.5 py-0.5 text-[10px] text-indigo-300">
                        {event.agentLabel}
                      </span>
                    )}
                    <span className="ml-auto text-[10px] text-zinc-500">
                      {new Date(event.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                    <CopyButton text={eventText(event)} />
                  </div>

                  {meta.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-zinc-500">
                      {meta.map(([key, value]) => {
                        const text = typeof value === "string" ? value : displayValue(value);
                        const shown =
                          key.toLowerCase().includes("hash") && typeof value === "string"
                            ? shortHash(value)
                            : text.length > 120
                              ? text.slice(0, 120) + "…"
                              : text;
                        return (
                          <span key={key} title={`${key}: ${text}`}>
                            {key}: <span className="font-mono text-zinc-400">{shown}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {isPrompt && event.content && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[11px] text-zinc-400 hover:text-zinc-200">
                        {t("runtime.promptText", { n: event.content.length.toLocaleString() })}
                      </summary>
                      <pre className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-wrap break-all scrollbar-thin rounded border border-zinc-800 bg-zinc-950/60 p-2 font-mono text-[11px] text-zinc-300">
                        {event.content}
                      </pre>
                    </details>
                  )}

                  {!isPrompt && event.content && (
                    <div className="mt-1 truncate text-[11px] text-zinc-400" title={event.content}>
                      {event.content}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}