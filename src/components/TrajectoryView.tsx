"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { ConversationMessage, DetectedTool, ToolCall, ToolSession } from "@/lib/types";
import { useT, type MsgKey } from "@/components/i18n";
import MarkdownContent from "./MarkdownContent";
import CopyButton from "./CopyButton";
import { ToolCallDetails, ToolStatusBadge } from "./ToolCallBlock";
import {
  buildTrajectory,
  type BehaviorKind,
  type TrajectoryAction,
  type TrajectoryStep,
} from "@/lib/behavior";
import { buildTrajectoryHtml, buildTrajectoryJsonl, buildTrajectoryMarkdown } from "@/lib/trajectory-export";

interface Props {
  messages: ConversationMessage[];
  sessionMeta?: ToolSession | null;
  tool?: DetectedTool | null;
  contentRef?: React.RefObject<HTMLDivElement | null>;
}

const KIND_KEY: Record<BehaviorKind, MsgKey> = {
  command: "traj.kind.command",
  read: "traj.kind.read",
  write: "traj.kind.write",
  edit: "traj.kind.edit",
  delete: "traj.kind.delete",
  list: "traj.kind.list",
  search: "traj.kind.search",
  web: "traj.kind.web",
  media: "traj.kind.media",
  skill: "traj.kind.skill",
  subagent: "traj.kind.subagent",
  task: "traj.kind.task",
  plan: "traj.kind.plan",
  goal: "traj.kind.goal",
  todo: "traj.kind.todo",
  memory: "traj.kind.memory",
  workflow: "traj.kind.workflow",
  agentctl: "traj.kind.agentctl",
  ask: "traj.kind.ask",
  structured: "traj.kind.structured",
  mcp: "traj.kind.mcp",
  notebook: "traj.kind.notebook",
  compaction: "traj.kind.compaction",
  permission: "traj.kind.permission",
  system: "traj.kind.system",
  error: "traj.kind.error",
  unknown: "traj.kind.unknown",
};

const KIND_ORDER: BehaviorKind[] = [
  "command",
  "read",
  "edit",
  "write",
  "delete",
  "list",
  "search",
  "web",
  "media",
  "skill",
  "subagent",
  "task",
  "plan",
  "goal",
  "todo",
  "memory",
  "workflow",
  "agentctl",
  "ask",
  "structured",
  "mcp",
  "notebook",
  "compaction",
  "permission",
  "system",
  "error",
  "unknown",
];

const KIND_STYLE: Record<BehaviorKind, { icon: string; dot: string; chip: string; text: string }> = {
  command: { icon: "$", dot: "bg-amber-400", chip: "border-amber-800/40 bg-amber-900/30 text-amber-300", text: "text-amber-400" },
  read: { icon: "▤", dot: "bg-sky-400", chip: "border-sky-800/40 bg-sky-900/30 text-sky-300", text: "text-sky-400" },
  write: { icon: "✚", dot: "bg-emerald-400", chip: "border-emerald-800/40 bg-emerald-900/30 text-emerald-300", text: "text-emerald-400" },
  edit: { icon: "✎", dot: "bg-emerald-400", chip: "border-emerald-800/40 bg-emerald-900/30 text-emerald-300", text: "text-emerald-400" },
  delete: { icon: "⌫", dot: "bg-red-400", chip: "border-red-800/40 bg-red-900/30 text-red-300", text: "text-red-400" },
  list: { icon: "≡", dot: "bg-sky-300", chip: "border-sky-800/40 bg-sky-900/20 text-sky-200", text: "text-sky-300" },
  search: { icon: "⌕", dot: "bg-violet-400", chip: "border-violet-800/40 bg-violet-900/30 text-violet-300", text: "text-violet-400" },
  web: { icon: "◎", dot: "bg-cyan-400", chip: "border-cyan-800/40 bg-cyan-900/30 text-cyan-300", text: "text-cyan-400" },
  media: { icon: "▧", dot: "bg-pink-400", chip: "border-pink-800/40 bg-pink-900/30 text-pink-300", text: "text-pink-400" },
  skill: { icon: "✦", dot: "bg-blue-400", chip: "border-blue-800/40 bg-blue-900/30 text-blue-300", text: "text-blue-400" },
  subagent: { icon: "⑂", dot: "bg-indigo-400", chip: "border-indigo-800/40 bg-indigo-900/30 text-indigo-300", text: "text-indigo-400" },
  task: { icon: "☐", dot: "bg-teal-400", chip: "border-teal-800/40 bg-teal-900/30 text-teal-300", text: "text-teal-400" },
  plan: { icon: "☰", dot: "bg-cyan-300", chip: "border-cyan-800/40 bg-cyan-900/20 text-cyan-200", text: "text-cyan-300" },
  goal: { icon: "◆", dot: "bg-emerald-400", chip: "border-emerald-800/40 bg-emerald-900/30 text-emerald-300", text: "text-emerald-400" },
  todo: { icon: "☑", dot: "bg-zinc-400", chip: "border-zinc-700/40 bg-zinc-800/60 text-zinc-300", text: "text-zinc-300" },
  memory: { icon: "◈", dot: "bg-fuchsia-400", chip: "border-fuchsia-800/40 bg-fuchsia-900/30 text-fuchsia-300", text: "text-fuchsia-400" },
  workflow: { icon: "⟳", dot: "bg-orange-400", chip: "border-orange-800/40 bg-orange-900/30 text-orange-300", text: "text-orange-400" },
  agentctl: { icon: "⇄", dot: "bg-indigo-300", chip: "border-indigo-800/40 bg-indigo-900/20 text-indigo-200", text: "text-indigo-300" },
  ask: { icon: "?", dot: "bg-rose-400", chip: "border-rose-800/40 bg-rose-900/30 text-rose-300", text: "text-rose-400" },
  structured: { icon: "{}", dot: "bg-slate-400", chip: "border-slate-700/40 bg-slate-800/60 text-slate-300", text: "text-slate-300" },
  mcp: { icon: "⬡", dot: "bg-purple-400", chip: "border-purple-800/40 bg-purple-900/30 text-purple-300", text: "text-purple-400" },
  notebook: { icon: "▦", dot: "bg-teal-400", chip: "border-teal-800/40 bg-teal-900/30 text-teal-300", text: "text-teal-400" },
  compaction: { icon: "⊟", dot: "bg-amber-300", chip: "border-amber-800/40 bg-amber-900/20 text-amber-200", text: "text-amber-300" },
  permission: { icon: "⚿", dot: "bg-yellow-400", chip: "border-yellow-800/40 bg-yellow-900/30 text-yellow-300", text: "text-yellow-400" },
  system: { icon: "•", dot: "bg-zinc-400", chip: "border-zinc-700/40 bg-zinc-800/60 text-zinc-300", text: "text-zinc-300" },
  error: { icon: "!", dot: "bg-red-500", chip: "border-red-800/40 bg-red-900/30 text-red-300", text: "text-red-400" },
  unknown: { icon: "•", dot: "bg-zinc-500", chip: "border-zinc-700/40 bg-zinc-800/60 text-zinc-300", text: "text-zinc-400" },
};

const ROLE_KEY: Record<ConversationMessage["role"], MsgKey> = {
  user: "role.user",
  assistant: "role.assistant",
  system: "role.system",
  tool: "role.tool",
};

const ROLE_DOT: Record<ConversationMessage["role"], string> = {
  user: "bg-blue-400",
  assistant: "bg-zinc-500",
  system: "bg-yellow-500",
  tool: "bg-amber-500",
};

const SUMMARY_CHARS = 220;

/**
 * 渲染步数预算：初次只挂载最近的 ~INITIAL_STEP_BUDGET 步。
 * 两万条消息的会话一次性全挂会把渲染器淹死（每步都是组件 + 卡片 DOM）；
 * 「加载更早」按页放大预算。搜索/筛选在预算之前生效，搜索结果仍覆盖全量。
 */
const INITIAL_STEP_BUDGET = 600;
const STEP_PAGE = 2000;

/** 折叠态的一行摘要：压掉换行，超长截断。 */
function summarize(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > SUMMARY_CHARS ? oneLine.slice(0, SUMMARY_CHARS) + "…" : oneLine;
}

function isError(tool: ToolCall): boolean {
  return tool.status === "error";
}

interface TurnGroup {
  key: string;
  kind: "turn" | "start" | "compaction";
  index: number;
  steps: TrajectoryStep[];
}

/** A turn is one top-level user message plus everything the agent did until the next one. */
function buildTurnGroups(steps: readonly TrajectoryStep[]): TurnGroup[] {
  const groups: TurnGroup[] = [];
  let current: TurnGroup | null = null;
  let turnIndex = 0;

  for (const step of steps) {
    const isTopLevelUser =
      step.type === "message" &&
      step.message.role === "user" &&
      !step.message.agent &&
      step.event !== "compaction";
    const isCompaction = step.type === "message" && step.event === "compaction";

    if (isTopLevelUser) {
      turnIndex += 1;
      current = { key: step.key, kind: "turn", index: turnIndex, steps: [step] };
      groups.push(current);
      continue;
    }
    if (isCompaction) {
      current = { key: step.key, kind: "compaction", index: turnIndex, steps: [step] };
      groups.push(current);
      continue;
    }
    if (!current) {
      current = { key: step.key, kind: "start", index: 0, steps: [] };
      groups.push(current);
    }
    current.steps.push(step);
  }

  return groups.filter((group) => group.steps.length > 0);
}

function turnStats(group: TurnGroup): { messages: number; tools: number; errors: number } {
  let messages = 0;
  let tools = 0;
  let errors = 0;

  const walk = (steps: readonly TrajectoryStep[]) => {
    for (const step of steps) {
      if (step.type === "message") {
        messages += 1;
        if (step.event === "error") errors += 1;
      } else if (step.type === "action") {
        tools += 1;
        if (isError(step.action.tool)) errors += 1;
        if (step.children?.length) walk(step.children);
      } else {
        tools += step.actions.length;
        errors += step.actions.filter((action) => isError(action.tool)).length;
      }
    }
  };
  walk(group.steps);
  return { messages, tools, errors };
}

function stepTimestamp(step: TrajectoryStep): string | undefined {
  if (step.type === "message") return step.message.timestamp;
  if (step.type === "action") return step.action.timestamp;
  return step.timestamp;
}

function actionCopyText(action: TrajectoryAction): string {
  const lines = [`${action.info.kind} · ${action.tool.name}`];
  if (action.info.summary) lines.push(`summary: ${action.info.summary}`);
  if (action.tool.status) lines.push(`status: ${action.tool.status}`);
  if (Object.keys(action.tool.input).length > 0) {
    lines.push(`input:\n${JSON.stringify(action.tool.input, null, 2)}`);
  }
  if (action.tool.output) lines.push(`output:\n${action.tool.output}`);
  if (action.tool.errorText) lines.push(`error:\n${action.tool.errorText}`);
  return lines.join("\n\n");
}

function groupCopyText(step: Extract<TrajectoryStep, { type: "group" }>): string {
  return step.actions.map(actionCopyText).join("\n\n---\n\n");
}

function fileSafe(text: string): string {
  const safe = text.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return safe || "trajectory";
}

function dotOf(step: TrajectoryStep): string {
  if (step.type === "message") {
    return step.event ? KIND_STYLE[step.event].dot : ROLE_DOT[step.message.role];
  }
  if (step.type === "action") return KIND_STYLE[step.action.info.kind].dot;
  return KIND_STYLE[step.kind].dot;
}

/** 该步骤是否运行在派生出来的 runtime（subagent 转录）里。 */
function branchOf(step: TrajectoryStep): { agent: string; agentLabel?: string } | null {
  if (step.type === "message") {
    return step.message.agent ? { agent: step.message.agent, agentLabel: step.message.agentLabel } : null;
  }
  if (step.type === "action") {
    return step.action.agent ? { agent: step.action.agent, agentLabel: step.action.agentLabel } : null;
  }
  return step.agent ? { agent: step.agent, agentLabel: step.agentLabel } : null;
}

const MessageStep = memo(function MessageStep({
  message,
  event,
}: {
  message: ConversationMessage;
  event?: BehaviorKind;
}) {
  const t = useT();
  const [showThinking, setShowThinking] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const isUser = message.role === "user";
  const isSystem = message.role === "system";
  const summary = summarize(message.content || message.thinking || "");

  const eventStyle = event ? KIND_STYLE[event] : null;
  return (
    <div
      className={`rounded-xl border px-4 py-3.5 transition-colors ${
        event === "error"
          ? "border-red-900/60 bg-red-950/10"
          : event === "compaction"
          ? "border-amber-900/40 bg-amber-950/10"
          : event === "goal"
          ? "border-emerald-900/40 bg-emerald-950/10"
          : isUser
          ? "border-blue-900/30 bg-[var(--user-bg)]"
          : isSystem
          ? "border-yellow-900/25 bg-yellow-950/10"
          : "border-[var(--sidebar-border)] bg-[var(--assistant-bg)] hover:border-zinc-700"
      }`}
    >
      <div className="flex items-center gap-2 mb-1.5">
        <span
          className={`text-[10px] font-semibold uppercase tracking-wider ${
            isUser ? "text-blue-400" : isSystem ? "text-yellow-500" : "text-zinc-400"
          }`}
        >
          {t(ROLE_KEY[message.role])}
        </span>
        {message.agentLabel && (
          <span
            title={t("traj.subagentRuntime")}
            className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-900/30 text-indigo-300 border border-indigo-800/40 truncate"
          >
            ⑂ {message.agentLabel}
          </span>
        )}
        {event && eventStyle && (
          <span className={`text-[10px] px-1.5 py-0.5 rounded border ${eventStyle.chip}`}>
            {eventStyle.icon} {t(KIND_KEY[event])}
          </span>
        )}
        {message.role === "assistant" && message.model && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800/60 text-zinc-400 border border-zinc-700/40 truncate">
            {message.model}
          </span>
        )}
        <span className="ml-auto flex flex-shrink-0 items-center gap-2">
          <span className="text-[10px] text-zinc-600">
            {new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="text-[10px] text-zinc-500 hover:text-zinc-300"
          >
            {expanded ? "▾" : "▸"}
          </button>
          <CopyButton text={message.content || message.thinking || ""} />
        </span>
      </div>

      {expanded ? (
        <>
          {message.thinking && (
            <div className="mb-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowThinking(!showThinking)}
                  className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  <span className={`transition-transform ${showThinking ? "rotate-90" : ""}`}>▶</span>
                  {t("msg.thinking", { n: message.thinking.length.toLocaleString() })}
                </button>
                <CopyButton text={message.thinking} />
              </div>
              {showThinking && (
                <div className="thinking-block mt-1.5 text-xs text-zinc-400 whitespace-pre-wrap max-h-80 overflow-y-auto scrollbar-thin">
                  {message.thinking}
                </div>
              )}
            </div>
          )}

          {message.content && (
            <div className="text-sm">
              <MarkdownContent content={message.content} />
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="text-[11px] text-zinc-500 hover:text-zinc-300 mt-1"
          >
            {t("msg.collapse")}
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="mt-1 w-full text-left"
        >
          <span className="flex items-center gap-2">
            <span className="min-w-0 truncate text-sm text-zinc-300">{summary || t("msg.empty")}</span>
            {message.thinking && (
              <span className="flex-shrink-0 text-[10px] text-indigo-400" title={t("msg.thinkingTitle")}>
                {t("msg.thinking", { n: message.thinking.length.toLocaleString() })}
              </span>
            )}
            <span className="ml-auto flex-shrink-0 text-[10px] text-zinc-500">▸</span>
          </span>
        </button>
      )}
    </div>
  );
});

function ActionCard({
  action,
  nested,
  nestedSteps,
}: {
  action: TrajectoryAction;
  nested?: boolean;
  nestedSteps?: TrajectoryStep[];
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const style = KIND_STYLE[action.info.kind];
  const error = isError(action.tool);
  const raised = raisedCardClass(action.info.kind);

  return (
    <div
      className={`rounded-lg border transition-colors ${
        raised ??
        (error
          ? "border-red-900/60 bg-red-950/10"
          : "border-[var(--sidebar-border)] bg-[var(--surface)] hover:border-zinc-700")
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-800/40 rounded-lg">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {nested ? (
            <span className={`flex-shrink-0 font-mono text-xs ${style.text}`}>{style.icon}</span>
          ) : (
            <span className={`flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border ${style.chip}`}>
              {style.icon} {t(KIND_KEY[action.info.kind])}
            </span>
          )}
          <span className="flex-shrink-0 font-mono text-[12px] text-zinc-300">{action.info.label}</span>
          {action.info.summary && (
            <span className="min-w-0 truncate text-[11px] text-zinc-500">{action.info.summary}</span>
          )}
          {nestedSteps && nestedSteps.length > 0 && (
            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-indigo-800/40 bg-indigo-900/20 text-indigo-300">
              {t("traj.subagentSession", { n: nestedSteps.length })}
            </span>
          )}
          {action.info.kind === "mcp" && (
            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-purple-800/40 bg-purple-900/20 text-purple-300">
              {t("traj.externalRuntime")}
            </span>
          )}
          {action.info.kind === "subagent" && (
            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-indigo-800/40 bg-indigo-900/20 text-indigo-300">
              {t("traj.spawnsSubagent")}
            </span>
          )}
          {action.agentLabel && (
            <span
              title={t("traj.subagentRuntime")}
              className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-indigo-900/30 text-indigo-300 border border-indigo-800/40 truncate"
            >
              ⑂ {action.agentLabel}
            </span>
          )}
          <span className="ml-auto flex-shrink-0 text-[10px] text-zinc-600">{expanded ? "▾" : "▸"}</span>
        </button>
        <ToolStatusBadge tool={action.tool} />
        <CopyButton text={actionCopyText(action)} />
      </div>
      {expanded && (
        <>
          <ToolCallDetails tool={action.tool} />
          {nestedSteps && nestedSteps.length > 0 && <NestedTimeline steps={nestedSteps} />}
        </>
      )}
    </div>
  );
}

function GroupCard({ step }: { step: Extract<TrajectoryStep, { type: "group" }> }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const style = KIND_STYLE[step.kind];
  const errors = step.actions.filter((a) => isError(a.tool)).length;
  const raised = raisedCardClass(step.kind);
  const summaries = Array.from(
    new Set(step.actions.map((a) => a.info.summary).filter(Boolean))
  ).join(" · ");

  return (
    <div
      className={`rounded-lg border transition-colors ${
        raised ??
        (errors > 0
          ? "border-red-900/50 bg-red-950/10"
          : "border-[var(--sidebar-border)] bg-[var(--surface)] hover:border-zinc-700")
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-800/40 rounded-lg">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className={`flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border ${style.chip}`}>
            {style.icon} {t(KIND_KEY[step.kind])} ×{step.actions.length}
          </span>
          {summaries && <span className="min-w-0 truncate text-[11px] text-zinc-500">{summaries}</span>}
          {step.kind === "mcp" && (
            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-purple-800/40 bg-purple-900/20 text-purple-300">
              {t("traj.externalRuntime")}
            </span>
          )}
          {step.kind === "subagent" && (
            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-indigo-800/40 bg-indigo-900/20 text-indigo-300">
              {t("traj.spawnsSubagent")}
            </span>
          )}
          {step.agentLabel && (
            <span
              title={t("traj.subagentRuntime")}
              className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-indigo-900/30 text-indigo-300 border border-indigo-800/40 truncate"
            >
              ⑂ {step.agentLabel}
            </span>
          )}
          <span className="ml-auto flex-shrink-0 text-[10px] text-zinc-600">{expanded ? "▾" : "▸"}</span>
        </button>
        {errors > 0 && <span className="text-[10px] text-red-400">✕ {errors}</span>}
        <CopyButton text={groupCopyText(step)} />
      </div>
      {expanded && (
        <div className="space-y-1.5 border-t border-zinc-800 px-2.5 py-2">
          {step.actions.map((action, i) => (
            <ActionCard key={`${action.tool.id ?? action.info.label}-${i}`} action={action} nested />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Skill / subagent 调用的突起卡片样式：更强的描边 + 着色投影 + 底色，
 * 模拟 CLI 里「醒目块」的观感（从页面表面抬起）。
 */
function raisedCardClass(kind: BehaviorKind): string | null {
  if (kind === "skill")
    return "border-blue-500/70 bg-blue-950/30 shadow-lg shadow-blue-800/40 ring-1 ring-blue-700/40 hover:border-blue-400/80";
  if (kind === "subagent")
    return "border-indigo-500/70 bg-indigo-950/30 shadow-lg shadow-indigo-800/40 ring-1 ring-indigo-700/40 hover:border-indigo-400/80";
  return null;
}

/** Subagent 分支的突起面板：一段连续的子代理步骤合成一个视觉块（带分支头与步数）。 */
function SubagentPanel({
  agent,
  steps,
  children,
}: {
  agent: { agent: string; agentLabel?: string } | null;
  steps: TrajectoryStep[];
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="rounded-xl border border-indigo-500/60 bg-indigo-950/20 shadow-lg shadow-indigo-800/30 ring-1 ring-indigo-700/40 px-3.5 py-3">
      <div className="mb-2.5 flex min-w-0 items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
        <span className="flex-shrink-0">⑂</span>
        <span className="min-w-0 truncate" title={agent?.agentLabel ?? agent?.agent}>
          {agent?.agentLabel ?? agent?.agent ?? t("traj.subagentRuntime")}
        </span>
        <span className="flex-shrink-0 font-normal normal-case tracking-normal text-indigo-400/70">
          {t("traj.subagentSession", { n: steps.length })}
        </span>
      </div>
      <div className="space-y-2.5 border-l border-indigo-800/40 pl-3.5">{children}</div>
    </div>
  );
}

function NestedTimeline({ steps }: { steps: TrajectoryStep[] }) {
  const t = useT();
  return (
    <div className="border-t border-indigo-900/40 bg-indigo-950/10 px-3.5 py-3 shadow-md shadow-indigo-950/40">
      <div className="mb-1.5 text-[10px] uppercase tracking-wider text-indigo-300">
        {t("traj.subagentSession", { n: steps.length })}
      </div>
      <div className="space-y-2 border-l-2 border-indigo-800/50 pl-3">
        {steps.map((step) =>
          step.type === "message" ? (
            <MessageStep key={step.key} message={step.message} event={step.event} />
          ) : step.type === "action" ? (
            <ActionCard key={step.key} action={step.action} nested nestedSteps={step.children} />
          ) : (
            <GroupCard key={step.key} step={step} />
          )
        )}
      </div>
    </div>
  );
}

export default function TrajectoryView({ messages, sessionMeta, tool, contentRef }: Props) {
  const t = useT();
  const steps = useMemo(() => buildTrajectory(messages), [messages]);
  const [activeKinds, setActiveKinds] = useState<Set<BehaviorKind>>(new Set());
  const [errorsOnly, setErrorsOnly] = useState(false);
  // 每加一次就通知所有可折叠块收回默认折叠状态。
  const [collapseVersion, setCollapseVersion] = useState(0);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [activeOutlineKey, setActiveOutlineKey] = useState<string | null>(null);
  const [collapsedTurns, setCollapsedTurns] = useState<Set<string>>(new Set());
  // 渲染预算：null = 不限制（用户点了「显示全部」）。切换会话时在渲染期重置。
  const [stepBudget, setStepBudget] = useState<number | null>(INITIAL_STEP_BUDGET);
  const [prevSessionId, setPrevSessionId] = useState(sessionMeta?.id);
  if (sessionMeta?.id !== prevSessionId) {
    setPrevSessionId(sessionMeta?.id);
    setStepBudget(INITIAL_STEP_BUDGET);
  }
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);

  const counts = useMemo(() => {
    const map = new Map<BehaviorKind, number>();
    for (const step of steps) {
      if (step.type === "action") map.set(step.action.info.kind, (map.get(step.action.info.kind) ?? 0) + 1);
      else if (step.type === "group") map.set(step.kind, (map.get(step.kind) ?? 0) + step.actions.length);
      else if (step.event) map.set(step.event, (map.get(step.event) ?? 0) + 1);
    }
    return map;
  }, [steps]);

  const totalActions = useMemo(() => Array.from(counts.values()).reduce((a, b) => a + b, 0), [counts]);

  const filteredSteps = useMemo(() => {
    const kindFilter = activeKinds.size > 0;
    const filtering = kindFilter || errorsOnly;
    return steps.filter((step) => {
      if (step.type === "message") {
        if (!filtering) return true;
        if (!step.event) return false;
        const matchesKind = !kindFilter || activeKinds.has(step.event);
        return matchesKind && (!errorsOnly || step.event === "error");
      }
      if (step.type === "action") {
        const matchesKind = !kindFilter || activeKinds.has(step.action.info.kind);
        return matchesKind && (!errorsOnly || isError(step.action.tool));
      }
      const matchesKind = !kindFilter || activeKinds.has(step.kind);
      return matchesKind && (!errorsOnly || step.actions.some((a) => isError(a.tool)));
    });
  }, [steps, activeKinds, errorsOnly]);

  // 每个连续的 subagent runtime 片段的第一条：画一条从主轨分叉出去的横向连接线。
  const turnGroups = useMemo(() => buildTurnGroups(filteredSteps), [filteredSteps]);

  // 预算窗口：从尾部往前累计步数直到预算；单轮超预算也至少显示该轮。
  const { visibleGroups, hiddenSteps } = useMemo(() => {
    if (stepBudget == null) return { visibleGroups: turnGroups, hiddenSteps: 0 };
    let steps = 0;
    let cut = turnGroups.length;
    for (let i = turnGroups.length - 1; i >= 0; i--) {
      if (steps >= stepBudget) break;
      steps += turnGroups[i].steps.length;
      cut = i;
    }
    let hidden = 0;
    for (let i = 0; i < cut; i++) hidden += turnGroups[i].steps.length;
    return { visibleGroups: turnGroups.slice(cut), hiddenSteps: hidden };
  }, [turnGroups, stepBudget]);

  useEffect(() => {
    // scrollTo 在 jsdom 里不存在；直接改 scrollTop，浏览器/jsdom 都支持。
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeKinds, errorsOnly]);

  const toggleKind = (kind: BehaviorKind) => {
    setActiveKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  const filtering = activeKinds.size > 0 || errorsOnly;

  const outline = useMemo(() => {
    const entries: { key: string; label: string; time: string; marker: string; compaction: boolean }[] = [];
    for (const group of turnGroups) {
      const first = group.steps[0];
      const compaction = group.kind === "compaction";
      const turnMessage =
        group.kind === "turn" ? group.steps.find((step) => step.type === "message") : undefined;
      const label = compaction
        ? t("traj.kind.compaction")
        : group.kind === "start"
          ? t("turns.start")
          : turnMessage?.type === "message"
            ? summarize(turnMessage.message.content) || t("msg.empty")
            : t("msg.empty");
      const timestamp = stepTimestamp(first);
      entries.push({
        key: group.key,
        label,
        time: timestamp
          ? new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "",
        marker: compaction ? KIND_STYLE.compaction.icon : "›",
        compaction,
      });
    }
    return entries;
  }, [turnGroups, t]);

  const jumpToTurn = (key: string) => {
    setCollapsedTurns((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    const container = scrollRef.current;
    if (!container) return;
    const target = Array.from(container.querySelectorAll<HTMLElement>("[data-turn-id]")).find(
      (node) => node.dataset.turnId === key
    );
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "start", behavior: "smooth" });
    } else {
      // 目标轮在渲染预算之外：放开预算，下一拍再定位。
      setStepBudget(null);
      setTimeout(() => {
        const node = Array.from(
          scrollRef.current?.querySelectorAll<HTMLElement>("[data-turn-id]") ?? []
        ).find((n) => n.dataset.turnId === key);
        node?.scrollIntoView({ block: "start", behavior: "smooth" });
      }, 120);
    }
    setActiveOutlineKey(key);
  };

  const handleScroll = () => {
    if (scrollRafRef.current != null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollRef.current;
      if (!container || outline.length === 0) return;
      const byKey = new Map<string, HTMLElement>();
      for (const node of container.querySelectorAll<HTMLElement>("[data-turn-id]")) {
        if (node.dataset.turnId) byKey.set(node.dataset.turnId, node);
      }
      const threshold = container.getBoundingClientRect().top + 24;
      let current: string | null = outline[0]?.key ?? null;
      for (const entry of outline) {
        const node = byKey.get(entry.key);
        if (!node) continue;
        if (node.getBoundingClientRect().top <= threshold) current = entry.key;
        else break;
      }
      if (current) setActiveOutlineKey(current);
    });
  };

  const exportTrajectory = async (format: "jsonl" | "markdown" | "html") => {
    const meta = {
      title: sessionMeta?.title,
      sessionId: sessionMeta?.id,
      tool: tool?.name,
      model: sessionMeta?.model,
      directory: sessionMeta?.directory,
      exportedAt: new Date().toISOString(),
    };
    const content =
      format === "jsonl"
        ? buildTrajectoryJsonl(filteredSteps, meta)
        : format === "html"
          ? buildTrajectoryHtml(filteredSteps, meta)
          : buildTrajectoryMarkdown(filteredSteps, meta);
    const base = fileSafe(`${tool?.name ?? "agent"}-${sessionMeta?.id ?? "session"}`);
    const extension = format === "jsonl" ? "jsonl" : format === "html" ? "html" : "md";
    const defaultName = `${base}-trajectory.${extension}`;
    try {
      await window.api?.export?.save(defaultName, content, format);
    } catch {
      // 用户取消/写盘失败都不打断视图。
    }
  };

  const toggleTurn = (key: string) => {
    setCollapsedTurns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderStep = (step: TrajectoryStep, inBranchPanel = false) => {
    return (
      <div
        key={`${collapseVersion}:${step.key}`}
        data-step-key={step.key}
        data-step-id={step.key}
        data-step-type={step.type}
        className={`relative ${filteredSteps.length > 60 && !inBranchPanel ? "cv-step" : ""}`}
        style={{ paddingLeft: 28 }}
      >
        <span
          className={`absolute rounded-full ring-2 ring-zinc-950 ${dotOf(step)}`}
          style={{ left: 3, top: 14, width: 9, height: 9 }}
        />
        {step.type === "message" ? (
          <MessageStep message={step.message} event={step.event} />
        ) : step.type === "action" ? (
          <ActionCard action={step.action} nestedSteps={step.children} />
        ) : (
          <GroupCard step={step} />
        )}
      </div>
    );
  };

  /**
   * 渲染一个 turn 内的步骤：连续同 agent 的 subagent 分支步骤合并成一个
   * SubagentPanel 突起块（面板本身即分支的视觉载体，取代旧的单步分叉线）。
   */
  const renderTurnSteps = (steps: readonly TrajectoryStep[]) => {
    const nodes: React.ReactNode[] = [];
    let panelSteps: TrajectoryStep[] = [];
    let panelAgent: { agent: string; agentLabel?: string } | null = null;
    const flushPanel = () => {
      if (panelSteps.length === 0) return;
      nodes.push(
        <SubagentPanel key={`panel:${panelSteps[0].key}`} agent={panelAgent} steps={panelSteps}>
          {panelSteps.map((s) => renderStep(s, true))}
        </SubagentPanel>
      );
      panelSteps = [];
      panelAgent = null;
    };
    for (const step of steps) {
      const branch = branchOf(step);
      if (branch) {
        if (panelAgent && branch.agent !== panelAgent.agent) flushPanel();
        if (panelSteps.length === 0) panelAgent = branch;
        panelSteps.push(step);
      } else {
        flushPanel();
        nodes.push(renderStep(step));
      }
    }
    flushPanel();
    return nodes;
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-shrink-0 border-b border-[var(--sidebar-border)] bg-zinc-900/20 px-6 py-2">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-1.5">
          {totalActions > 0 && (
            <div className="mb-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              {KIND_ORDER.filter((kind) => counts.has(kind)).map((kind) => (
                <span
                  key={kind}
                  className={KIND_STYLE[kind].dot}
                  style={{ width: `${((counts.get(kind) ?? 0) / totalActions) * 100}%` }}
                />
              ))}
            </div>
          )}
          {totalActions > 0 && (
            <>
              <button
                type="button"
                aria-pressed={!filtering}
                onClick={() => {
                  setActiveKinds(new Set());
                  setErrorsOnly(false);
                }}
                className={`text-[11px] px-2 py-1 rounded-md border transition-colors ${
                  !filtering
                    ? "border-zinc-500 bg-zinc-800 text-zinc-200"
                    : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {t("traj.all")}
              </button>
              {KIND_ORDER.filter((kind) => counts.has(kind)).map((kind) => {
                const style = KIND_STYLE[kind];
                const active = activeKinds.has(kind);
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleKind(kind)}
                    className={`text-[11px] px-2 py-1 rounded-md border transition-colors ${
                      active ? style.chip : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    <span className={active ? "" : style.text}>{style.icon}</span> {t(KIND_KEY[kind])}{" "}
                    <span className="text-zinc-600">{counts.get(kind)}</span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={errorsOnly}
                onClick={() => setErrorsOnly((v) => !v)}
                className={`text-[11px] px-2 py-1 rounded-md border transition-colors ${
                  errorsOnly
                    ? "border-red-800 bg-red-900/30 text-red-300"
                    : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {t("traj.errorsOnly")}
              </button>
            </>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {outline.length > 0 && (
              <button
                type="button"
                aria-pressed={outlineOpen}
                onClick={() => setOutlineOpen((value) => !value)}
                title={t("traj.outlineHint")}
                className={`text-[11px] px-2 py-1 rounded-md border transition-colors ${
                  outlineOpen
                    ? "border-zinc-500 bg-zinc-800 text-zinc-200"
                    : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {t("traj.outline")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCollapsedTurns(new Set())}
              title={t("traj.expandAllHint")}
              className="text-[11px] px-2 py-1 rounded-md border border-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors"
            >
              {t("traj.expandAll")}
            </button>
            <button
              type="button"
              onClick={() => {
                setCollapseVersion((v) => v + 1);
                setCollapsedTurns(new Set(turnGroups.map((group) => group.key)));
              }}
              title={t("traj.collapseAllHint")}
              className="text-[11px] px-2 py-1 rounded-md border border-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors"
            >
              {t("traj.collapseAll")}
            </button>
            <button
              type="button"
              onClick={() => exportTrajectory("jsonl")}
              title={t("traj.exportJsonl")}
              className="text-[11px] px-2 py-1 rounded-md border border-zinc-800 text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              JSONL
            </button>
            <button
              type="button"
              onClick={() => exportTrajectory("markdown")}
              title={t("traj.exportMarkdown")}
              className="text-[11px] px-2 py-1 rounded-md border border-zinc-800 text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              Markdown
            </button>
            <button
              type="button"
              onClick={() => exportTrajectory("html")}
              title={t("traj.exportHtml")}
              className="text-[11px] px-2 py-1 rounded-md border border-zinc-800 text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              HTML
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-6 py-6"
        >
        <div ref={contentRef} className="mx-auto max-w-5xl">
          {filteredSteps.length === 0 ? (
            <div className="py-16 text-center text-zinc-400">
              <p>{t("traj.empty")}</p>
            </div>
          ) : (
            <div className="relative">
              {/* 主轨：贯穿整条轨迹。每行走正常文档流，不再用绝对定位虚拟列表——
                  避免动态测量把底部内容/滚动条算丢。块默认折叠，全部 169 行也很轻。 */}
              <div className="absolute top-0 bottom-0 w-px bg-zinc-800" style={{ left: 7 }} />
              <div className="space-y-4">
                {hiddenSteps > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-3 rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setStepBudget((b) => (b == null ? b : b + STEP_PAGE))}
                      className="rounded-md border border-zinc-700 px-2.5 py-1 text-zinc-300 hover:border-zinc-600 hover:text-zinc-200 transition-colors"
                    >
                      {t("traj.loadEarlier")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStepBudget(null)}
                      className="rounded-md border border-zinc-800 px-2.5 py-1 text-zinc-500 hover:text-zinc-300 transition-colors"
                    >
                      {t("traj.showAll")}
                    </button>
                    <span className="text-zinc-600">{t("traj.hiddenSteps", { n: hiddenSteps })}</span>
                  </div>
                )}
                {visibleGroups.map((group) => {
                  const collapsed = collapsedTurns.has(group.key);
                  const meta = turnStats(group);
                  const timestamp = stepTimestamp(group.steps[0]);
                  const time = timestamp
                    ? new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                    : "";

                  return (
                    <section key={group.key} data-turn-id={group.key} className="relative scroll-mt-2">
                      <div className="mb-2 ml-7 flex items-center rounded-lg border border-line bg-surface-2/50 px-3 py-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => toggleTurn(group.key)}
                          aria-expanded={!collapsed}
                          title={t("turns.toggle")}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className="flex-shrink-0 text-fg-subtle">{collapsed ? "▸" : "▾"}</span>
                          {group.kind === "compaction" ? (
                            <span className="flex flex-shrink-0 items-center gap-1.5 text-amber-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                              {t("traj.kind.compaction")}
                            </span>
                          ) : (
                            <span className="flex-shrink-0 font-semibold text-fg">
                              {group.kind === "turn" ? t("turns.label", { n: group.index }) : t("turns.start")}
                            </span>
                          )}
                          <span className="flex-shrink-0 text-[10px] text-fg-subtle">{time}</span>
                          <span className="ml-auto min-w-0 truncate text-[10px] text-fg-subtle">
                            {t("turns.meta", { messages: meta.messages, tools: meta.tools, errors: meta.errors })}
                          </span>
                        </button>
                      </div>
                      {!collapsed && <div className="space-y-3">{renderTurnSteps(group.steps)}</div>}
                    </section>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {outlineOpen && outline.length > 0 && (
          <aside className="w-56 flex-shrink-0 overflow-y-auto scrollbar-thin border-l border-[var(--sidebar-border)] bg-surface/60 px-2 py-3">
            <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
              {t("traj.outline")}
            </div>
            <div className="space-y-0.5">
              {outline.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => jumpToTurn(entry.key)}
                  className={`flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left ${
                    activeOutlineKey === entry.key
                      ? "bg-[var(--accent-soft)] text-fg"
                      : "text-fg-muted hover:bg-surface-2"
                  }`}
                >
                  <span
                    className={`w-full truncate text-[11px] ${entry.compaction ? "text-amber-400" : ""}`}
                    title={entry.label}
                  >
                    <span className="mr-1 text-[10px]">{entry.marker}</span>
                    {entry.label}
                  </span>
                  <span className="text-[9px] text-fg-subtle">{entry.time}</span>
                </button>
              ))}
            </div>
          </aside>
        )}
        </div>
      </div>
    </div>
  );
}