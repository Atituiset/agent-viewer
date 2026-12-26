"use client";

import { useMemo, useState } from "react";
import type { DetectedTool, MachineConfig, ToolSession } from "@/lib/types";
import { useT } from "@/components/i18n";
import {
  displayProjectPath,
  OTHER_PROJECT,
  sessionDisplayTitle,
  sessionMetaText,
  sessionProject,
  shortSessionId,
} from "@/lib/session-project";
import CopyButton from "@/components/CopyButton";
import { cycleThemeMode, useTheme } from "@/components/theme";

interface Props {
  machines: MachineConfig[];
  selectedMachine: MachineConfig | null;
  tools: DetectedTool[];
  selectedTool: DetectedTool | null;
  sessions: ToolSession[];
  selectedSession: ToolSession | null;
  selectedProject: string | null;
  toolsError?: string | null;
  sessionsError?: string | null;
  appVersion: string | null;
  localeLabel: string;
  collapsed: boolean;
  width: number;
  onToggleCollapsed: () => void;
  onSelectMachine: (machine: MachineConfig) => void;
  onSelectTool: (tool: DetectedTool) => void;
  onSelectSession: (session: ToolSession) => void;
  onSelectProject: (project: string) => void;
  onAddMachine: () => void;
  onOpenSummarySettings: () => void;
  onRemoveMachine: (id: string) => void;
  onToggleLocale: () => void;
}

function machineIcon(type: MachineConfig["type"]): string {
  return type === "local" ? "🏠" : type === "wsl" ? "🐧" : "🖥️";
}

/**
 * 左侧文件树式导航：机器 → 工具 → 会话。选中路径自动展开；
 * 主区域只负责当前层级的内容/对话，不再用顶部面包屑。
 */
export default function Sidebar({
  machines,
  selectedMachine,
  tools,
  selectedTool,
  sessions,
  selectedSession,
  selectedProject,
  toolsError,
  sessionsError,
  appVersion,
  localeLabel,
  collapsed,
  width,
  onToggleCollapsed,
  onSelectMachine,
  onSelectTool,
  onSelectSession,
  onSelectProject,
  onAddMachine,
  onOpenSummarySettings,
  onRemoveMachine,
  onToggleLocale,
}: Props) {
  const t = useT();
  const theme = useTheme();
  const themeLabel =
    theme.mode === "system" ? t("theme.system") : theme.mode === "light" ? t("theme.light") : t("theme.dark");
  const themeIcon = theme.mode === "system" ? "🖥" : theme.mode === "light" ? "☀" : "☾";
  const selectedToolId = selectedTool?.id ?? "";
  const [openProjects, setOpenProjects] = useState<Set<string>>(new Set());
  const [closedProjects, setClosedProjects] = useState<Set<string>>(new Set());

  const grouped = useMemo(() => {
    const map = new Map<string, ToolSession[]>();
    for (const session of sessions) {
      const project = sessionProject(session);
      const list = map.get(project);
      if (list) list.push(session);
      else map.set(project, [session]);
    }
    return [...map.entries()];
  }, [sessions]);

  const selectedSessionProject = selectedSession ? sessionProject(selectedSession) : null;

  /** Roving arrow-key focus over the machine → tool → project → session tree. */
  const onNavKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-nav-item]"));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();

    if (event.key === "ArrowDown") items[Math.min(items.length - 1, index + 1)]?.focus();
    else if (event.key === "ArrowUp") items[Math.max(0, index - 1)]?.focus();
    else if (event.key === "Home") items[0]?.focus();
    else if (event.key === "End") items[items.length - 1]?.focus();
    else if (event.key === "ArrowRight") {
      const level = Number(items[index].dataset.navLevel ?? 0);
      items
        .slice(index + 1)
        .find((item) => Number(item.dataset.navLevel ?? 0) > level)
        ?.focus();
    } else if (event.key === "ArrowLeft") {
      const level = Number(items[index].dataset.navLevel ?? 0);
      for (let i = index - 1; i >= 0; i--) {
        if (Number(items[i].dataset.navLevel ?? 0) < level) {
          items[i].focus();
          break;
        }
      }
    }
  };

  const toggleProject = (key: string, open: boolean) => {
    if (open) {
      setOpenProjects((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setClosedProjects((prev) => new Set(prev).add(key));
    } else {
      setClosedProjects((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setOpenProjects((prev) => new Set(prev).add(key));
    }
  };

  if (collapsed) {
    return (
      <aside className="flex w-14 flex-shrink-0 flex-col items-center border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)]">
        <button
          type="button"
          onClick={onToggleCollapsed}
          title={t("sidebar.expand")}
          aria-label={t("sidebar.expand")}
          className="mt-3 flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 text-sm text-zinc-400 hover:border-blue-500/60 hover:bg-blue-500/10 hover:text-blue-300"
        >
          »
        </button>
        <span className="mt-4 text-[10px] font-semibold tracking-[0.16em] text-zinc-500">AV</span>
        <button
          type="button"
          onClick={onOpenSummarySettings}
          title={t("summary.settings")}
          aria-label={t("summary.settings")}
          className="mt-auto mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 text-sm text-zinc-400 hover:border-blue-500/60 hover:text-blue-300"
        >
          ✦
        </button>
      </aside>
    );
  }

  return (
    <aside
      style={{ width }}
      className="flex flex-shrink-0 flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)]"
    >
      <div className="flex flex-shrink-0 items-center justify-between border-b border-[var(--sidebar-border)] px-4 py-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Agent Viewer</span>
          <span className="mt-0.5 text-xs font-medium text-zinc-300">{t("nav.machines")}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleCollapsed}
            title={t("sidebar.collapse")}
            aria-label={t("sidebar.collapse")}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-transparent text-sm leading-none text-zinc-500 hover:border-zinc-700 hover:bg-zinc-800/60 hover:text-zinc-300"
          >
            «
          </button>
          <button
            type="button"
            onClick={onAddMachine}
            title={t("nav.addMachine")}
            aria-label={t("nav.addMachine")}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-700 text-sm leading-none text-zinc-400 hover:border-blue-500/60 hover:bg-blue-500/10 hover:text-blue-300"
          >
            +
          </button>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto scrollbar-thin px-2 py-2" onKeyDown={onNavKeyDown}>
        {machines.map((machine) => {
          const machineSelected = selectedMachine?.id === machine.id;
          return (
            <div key={machine.id} className="mb-0.5">
              <div
                className={`group flex items-center rounded-lg ${
                  machineSelected
                    ? "bg-[var(--accent-soft)] text-zinc-100 ring-1 ring-inset ring-blue-500/20"
                    : "text-zinc-400 hover:bg-zinc-800/50"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectMachine(machine)}
                  data-nav-item
                  data-nav-level={1}
                  aria-current={machineSelected ? "true" : undefined}
                  title={`${machine.user}@${machine.host}:${machine.port}`}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-[13px]"
                >
                  <span className="w-3 flex-shrink-0 text-[10px] text-zinc-500">
                    {machineSelected ? "▾" : "▸"}
                  </span>
                  <span className="flex-shrink-0">{machineIcon(machine.type)}</span>
                  <span className="truncate">{machine.name}</span>
                </button>
                {machine.type !== "local" && (
                  <button
                    type="button"
                    onClick={() => onRemoveMachine(machine.id)}
                    title={t("machines.remove")}
                    aria-label={t("machines.remove")}
                    className="mr-1 flex-shrink-0 rounded px-1 text-xs text-zinc-600 opacity-0 transition-colors hover:text-red-400 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    ✕
                  </button>
                )}
              </div>

              {machineSelected && (
                <div className="ml-4 border-l border-zinc-800 pl-2">
                  {toolsError && (
                    <div className="px-2 py-1 text-[10px] text-red-400 truncate" title={toolsError}>
                      {t("tools.error.title")}
                    </div>
                  )}
                  {tools.map((tool) => {
                    const toolSelected = selectedTool?.id === tool.id;
                    return (
                      <div key={tool.id}>
                        <button
                          type="button"
                          onClick={() => onSelectTool(tool)}
                          data-nav-item
                          data-nav-level={2}
                          aria-current={toolSelected ? "true" : undefined}
                          className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] ${
                            toolSelected
                              ? "bg-[var(--accent-soft)] text-zinc-100 ring-1 ring-inset ring-blue-500/15"
                              : "text-zinc-400 hover:bg-zinc-800/50"
                          }`}
                          title={tool.name}
                        >
                          <span className="w-3 flex-shrink-0 text-[10px] text-zinc-500">
                            {toolSelected ? "▾" : "▸"}
                          </span>
                          <span className="flex-shrink-0" style={{ color: tool.color }}>
                            {tool.icon}
                          </span>
                          <span className="truncate">{tool.name}</span>
                          <span className="ml-auto flex-shrink-0 rounded-full bg-zinc-800/80 px-1.5 text-[9px] text-zinc-400">
                            {tool.sessionCount}
                          </span>
                        </button>

                        {toolSelected && (
                          <div className="ml-3 border-l border-zinc-800 pl-2">
                            {sessionsError && (
                              <div className="px-2 py-1 text-[10px] text-red-400 truncate" title={sessionsError}>
                                {t("sessions.error")}
                              </div>
                            )}
                            {grouped.map(([project, projectSessions]) => {
                              const key = `${tool.id}:${project}`;
                              const open =
                                openProjects.has(key) ||
                                (selectedToolId === tool.id &&
                                  (selectedProject === project ||
                                    selectedSessionProject === project ||
                                    (grouped.length === 1 && !closedProjects.has(key))));
                              const label = project === OTHER_PROJECT ? t("sessions.other") : displayProjectPath(project);
                              return (
                                <div key={key}>
                                  <div
                                    className={`group flex w-full min-w-0 items-center gap-1 rounded-md text-[11px] ${
                                      selectedProject === project
                                        ? "bg-[var(--accent-soft)] text-zinc-100 ring-1 ring-inset ring-blue-500/15"
                                        : "text-zinc-400 hover:bg-zinc-800/50"
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => toggleProject(key, open)}
                                      aria-label={open ? "collapse" : "expand"}
                                      className="w-4 flex-shrink-0 px-1 text-[10px] text-zinc-500 hover:text-zinc-300"
                                    >
                                      {open ? "▾" : "▸"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onSelectProject(project)}
                                      data-nav-item
                                      data-nav-level={3}
                                      aria-current={selectedProject === project ? "true" : undefined}
                                      className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1 pr-2 text-left"
                                      title={project === OTHER_PROJECT ? t("sessions.other") : project}
                                    >
                                      <span className="flex-shrink-0">📁</span>
                                      <span className="truncate">{label}</span>
                                      <span className="ml-auto flex-shrink-0 rounded-full bg-zinc-800/80 px-1.5 text-[9px] text-zinc-400">
                                        {projectSessions.length}
                                      </span>
                                    </button>
                                    <CopyButton
                                      text={project === OTHER_PROJECT ? t("sessions.other") : project}
                                      className="mr-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                    />
                                  </div>
                                  {open && (
                                    <div className="ml-3 border-l border-zinc-800 pl-2">
                                      {projectSessions.map((session) => {
                                        const sessionSelected = selectedSession?.id === session.id;
                                        return (
                                          <div
                                            key={`${session.id}:${session.projectPath ?? ""}`}
                                            className={`group flex min-w-0 items-start rounded-md ${
                                              sessionSelected
                                                ? "bg-[var(--accent-soft)] text-zinc-100 ring-1 ring-inset ring-blue-500/15"
                                                : "text-zinc-400 hover:bg-zinc-800/50"
                                            }`}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => onSelectSession(session)}
                                              data-nav-item
                                              data-nav-level={4}
                                              aria-current={sessionSelected ? "true" : undefined}
                                              className="flex min-w-0 flex-1 flex-col items-start px-2 py-1 text-left"
                                              title={sessionDisplayTitle(session)}
                                            >
                                              <span className="w-full truncate text-[11px]">{sessionDisplayTitle(session)}</span>
                                              <span
                                                className="w-full truncate font-mono text-[9px] text-zinc-500"
                                                title={session.id}
                                              >
                                                id: {shortSessionId(session.id)}
                                              </span>
                                              <span className="w-full truncate text-[9px] text-zinc-500">
                                                {new Date(session.createdAt).toLocaleDateString()} · {session.messageCount}
                                              </span>
                                            </button>
                                            <CopyButton
                                              text={sessionMetaText(session, tool.name)}
                                              className="mr-1 mt-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                            />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="flex flex-shrink-0 items-center justify-between border-t border-[var(--sidebar-border)] px-4 py-2.5 text-[10px] text-zinc-400">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={cycleThemeMode}
            title={`${t("theme.label")}: ${themeLabel}`}
            aria-label={`${t("theme.label")}: ${themeLabel}`}
            className="rounded border border-zinc-800 px-1.5 py-0.5 hover:text-zinc-200"
          >
            {themeIcon}
          </button>
          <button
            type="button"
            onClick={onToggleLocale}
            title={t("lang.label")}
            className="rounded border border-zinc-800 px-1.5 py-0.5 hover:text-zinc-200"
          >
            {localeLabel}
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenSummarySettings}
          title={t("summary.settings")}
          aria-label={t("summary.settings")}
          className="ml-auto mr-2 rounded border border-zinc-800 px-1.5 py-0.5 hover:text-zinc-200"
        >
          ✦
        </button>
        {appVersion && (
          <span className="select-none" title={t("nav.version")}>
            v{appVersion}
          </span>
        )}
      </div>
    </aside>
  );
}