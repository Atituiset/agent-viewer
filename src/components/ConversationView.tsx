"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ConversationMessage, ToolSession, DetectedTool } from "@/lib/types";
import { useT } from "@/components/i18n";
import TrajectoryView from "./TrajectoryView";
import CopyButton from "./CopyButton";
import RuntimePanel from "./RuntimePanel";
import SearchField from "./SearchField";
import StatsPanel from "./StatsPanel";
import { computeSessionStats } from "@/lib/session-stats";
import { sessionDisplayTitle, sessionMetaText } from "@/lib/session-project";

interface Props {
  messages: ConversationMessage[];
  sessionMeta?: ToolSession | null;
  tool?: DetectedTool | null;
  error?: string | null;
  liveMode?: boolean;
  onToggleLive?: () => void;
  onRefresh?: () => void;
  summaryBusy?: boolean;
  summaryError?: string | null;
  onGenerateSummary?: () => void;
}

export default function ConversationView({
  messages,
  sessionMeta,
  tool,
  error,
  liveMode,
  onToggleLive,
  onRefresh,
  summaryBusy,
  summaryError,
  onGenerateSummary,
}: Props) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [showStats, setShowStats] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const stats = useMemo(() => computeSessionStats(messages, sessionMeta), [messages, sessionMeta]);

  // LLM 握手/动态 MCP/Skill 是独立运行时事实，不进入主轨迹或搜索。
  const runtimeMessages = useMemo(() => messages.filter((message) => message.runtime), [messages]);
  const timelineMessages = useMemo(() => messages.filter((message) => !message.runtime), [messages]);

  // 搜索 haystack 预计算：每条消息只 lower 一次，不随搜索词变化重复做
  // （大会话内容几 MB，每次按键全量 toLowerCase 会卡输入）。
  const haystacks = useMemo(
    () =>
      timelineMessages.map((msg) => {
        const parts = [msg.role, msg.content];
        if (msg.thinking) parts.push(msg.thinking);
        if (msg.toolCalls) parts.push(msg.toolCalls.map((tc) => tc.name).join(" "));
        return parts.join("\n").toLowerCase();
      }),
    [timelineMessages]
  );

  const filtered = useMemo(() => {
    if (!search) return timelineMessages;
    const q = search.toLowerCase();
    return timelineMessages.filter((_, i) => haystacks[i].includes(q));
  }, [timelineMessages, search, haystacks]);

  // 会话级模型：从消息聚合 distinct model（保持出现顺序），中途切换显示为 m1 → m2。
  const sessionModels = useMemo(() => {
    const models: string[] = [];
    for (const m of timelineMessages) {
      if (m.role === "assistant" && m.model && !models.includes(m.model)) models.push(m.model);
    }
    return models;
  }, [timelineMessages]);

  // Paint search hits with the CSS Custom Highlight API: no DOM wrapping, so
  // markdown/tool output keeps its structure and event handlers.
  useEffect(() => {
    const root = contentRef.current;
    if (!root || typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") return;
    CSS.highlights.delete("search-results");
    const query = search.trim().toLowerCase();
    if (!query) return;

    const ranges: Range[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && ranges.length < 500) {
      const text = node.textContent ?? "";
      const haystack = text.toLowerCase();
      let index = haystack.indexOf(query);
      while (index !== -1 && ranges.length < 500) {
        const range = new Range();
        range.setStart(node, index);
        range.setEnd(node, index + query.length);
        ranges.push(range);
        index = haystack.indexOf(query, index + query.length);
      }
      node = walker.nextNode();
    }
    if (ranges.length > 0) CSS.highlights.set("search-results", new Highlight(...ranges));
    return () => {
      CSS.highlights.delete("search-results");
    };
  }, [search, filtered]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Kept out of globals.css because the current CSS parser warns on the
          Custom Highlight pseudo-element even though it emits it correctly. */}
      <style>{`::highlight(search-results) {
  background-color: rgba(79, 140, 255, 0.35);
  color: inherit;
  text-decoration: underline;
}`}</style>
      {sessionMeta && (
        <div className="flex-shrink-0 border-b border-[var(--sidebar-border)] bg-[var(--surface)]/70 px-6 py-3.5">
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-zinc-200">
                {tool && (
                  <>
                    <span className="flex-shrink-0" style={{ color: tool.color }}>
                      {tool.icon}
                    </span>
                    <span className="flex-shrink-0 text-zinc-300">{tool.name}</span>
                    <span className="flex-shrink-0 text-zinc-600">/</span>
                  </>
                )}
                <span
                  className="truncate"
                  title={sessionMeta.generatedTitle ? t("summary.showOriginal", { title: sessionMeta.title }) : undefined}
                >
                  {sessionDisplayTitle(sessionMeta)}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
                {(sessionModels.length > 0 || sessionMeta.model) && (
                  <span>
                    {t("conv.meta.model")}{" "}
                    <span className="text-zinc-400">
                      {sessionModels.length > 0 ? sessionModels.join(" → ") : sessionMeta.model}
                    </span>
                  </span>
                )}
                {stats.turns > 0 && (
                  <span>
                    {t("stats.turns")} <span className="text-zinc-400">{stats.turns}</span>
                  </span>
                )}
                {stats.compactions > 0 && (
                  <span>
                    {t("stats.compactions")} <span className="text-zinc-400">{stats.compactions}</span>
                  </span>
                )}
                {sessionMeta.id && (
                  <span className="max-w-[300px] truncate font-mono" title={sessionMeta.id}>
                    {t("conv.meta.id")} <span className="text-zinc-400">{sessionMeta.id}</span>
                  </span>
                )}
                {(sessionMeta.directory || sessionMeta.project) && (
                  <span className="max-w-[360px] truncate" title={sessionMeta.directory || sessionMeta.project}>
                    {t("conv.meta.dir")}{" "}
                    <span className="text-zinc-400">{sessionMeta.directory || sessionMeta.project}</span>
                  </span>
                )}
                {sessionMeta.tokensInput != null && (
                  <span>
                    {t("conv.meta.input")} <span className="text-zinc-400">{sessionMeta.tokensInput.toLocaleString()}</span>
                  </span>
                )}
                {sessionMeta.tokensOutput != null && (
                  <span>
                    {t("conv.meta.output")} <span className="text-zinc-400">{sessionMeta.tokensOutput.toLocaleString()}</span>
                  </span>
                )}
                {sessionMeta.cost != null && sessionMeta.cost > 0 && (
                  <span>
                    {t("conv.meta.cost")} <span className="text-zinc-400">${sessionMeta.cost.toFixed(4)}</span>
                  </span>
                )}
              </div>
              {sessionMeta.summary && (
                <div className="mt-3 max-w-4xl rounded-lg border border-blue-900/40 bg-blue-950/10 px-3 py-2">
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-400">{sessionMeta.summary}</p>
                  {sessionMeta.summaryGeneratedAt && (
                    <p className="mt-1 text-[10px] text-zinc-600">
                      {new Date(sessionMeta.summaryGeneratedAt).toLocaleString()}
                    </p>
                  )}
                </div>
              )}
              {summaryBusy && (
                <p role="status" className="mt-2 text-xs text-blue-400">{t("summary.generating")}</p>
              )}
              {summaryError && (
                <p role="alert" className="mt-2 text-xs text-red-400">{summaryError}</p>
              )}
            </div>
            <div className="flex flex-shrink-0 items-center gap-1">
              {onGenerateSummary && (
                <button
                  type="button"
                  onClick={onGenerateSummary}
                  disabled={summaryBusy}
                  className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 hover:border-blue-500/60 hover:text-zinc-200 disabled:opacity-50"
                >
                  {summaryBusy
                    ? t("summary.generating")
                    : sessionMeta.summary
                      ? t("summary.regenerate")
                      : t("summary.generate")}
                </button>
              )}
              <CopyButton text={sessionMetaText(sessionMeta, tool?.name)} />
            </div>
          </div>
        </div>
      )}

      {showStats && <StatsPanel stats={stats} />}

      {runtimeMessages.length > 0 && <RuntimePanel events={runtimeMessages} />}

      <div className="flex-shrink-0 px-6 py-2 border-b border-[var(--sidebar-border)] bg-zinc-900/20">
        <div className="max-w-5xl mx-auto flex items-center gap-3">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder={t("conv.filterPlaceholder")}
            clearLabel={t("conv.clearFilter")}
            className="flex-1"
            trailing={<span className="text-[11px] text-zinc-500">{filtered.length}/{messages.length}</span>}
          />
          <div className="flex gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => setShowStats((value) => !value)}
              aria-pressed={showStats}
              className={`text-[11px] px-3 py-1.5 rounded-md border transition-colors ${
                showStats
                  ? "border-zinc-500 bg-zinc-800 text-zinc-200"
                  : "border-zinc-700 text-zinc-400 hover:text-zinc-300"
              }`}
            >
              {t("stats.title")}
            </button>
            {onToggleLive && onRefresh && (
              <>
                <button
                  onClick={onToggleLive}
                  aria-pressed={!!liveMode}
                  className={`text-[11px] px-3 py-1.5 rounded-md border transition-colors font-medium ${
                    liveMode
                      ? "border-green-600 text-green-400 bg-green-900/20"
                      : "border-zinc-700 text-zinc-400 hover:text-zinc-300"
                  }`}
                >
                  {liveMode ? "● LIVE" : "○ LIVE"}
                </button>
                <button
                  onClick={onRefresh}
                  title={t("nav.refresh")}
                  aria-label={t("nav.refresh")}
                  className="text-sm px-2.5 py-1.5 rounded-md border border-zinc-700 text-zinc-400 hover:text-zinc-300 transition-colors"
                >
                  ↻
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="flex-shrink-0 px-6 pt-4">
          <div className="mx-auto max-w-5xl rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
            <span className="font-medium">{t("conv.error")}</span> {error}
          </div>
        </div>
      )}

      <TrajectoryView messages={filtered} sessionMeta={sessionMeta} tool={tool} contentRef={contentRef} />
    </div>
  );
}