"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import type {
  MachineConfig,
  DetectedTool,
  ConversationMessage,
  ToolSession,
  SessionSummary,
  SummarySettings,
  SummarySettingsInput,
} from "@/lib/types";
import { useT, getLocale, setLocale } from "@/components/i18n";
import MachineCards from "@/components/MachineCards";
import ToolCards from "@/components/ToolCards";
import SessionList from "@/components/SessionList";
import ConversationView from "@/components/ConversationView";
import AddMachineModal from "@/components/AddMachineModal";
import PasswordPromptModal from "@/components/PasswordPromptModal";
import SummarySettingsModal from "@/components/SummarySettingsModal";
import Sidebar from "@/components/Sidebar";
import LoadingSkeleton from "@/components/LoadingSkeleton";
import CommandPalette, { type CommandPaletteItem } from "@/components/CommandPalette";
import SessionTabs from "@/components/SessionTabs";
import { cycleThemeMode } from "@/components/theme";
import { sessionDisplayTitle, sessionProject } from "@/lib/session-project";

type View = "machines" | "tools" | "sessions" | "conversation";

interface OpenTab {
  key: string;
  machine: MachineConfig;
  tool: DetectedTool;
  session: ToolSession;
}

function tabKeyOf(machineId: string, toolId: string, sessionId: string): string {
  return `${machineId}:${toolId}:${sessionId}`;
}

const SIDEBAR_KEY = "agent-viewer-sidebar";
const SIDEBAR_MIN = 232;
const SIDEBAR_MAX = 420;
const SIDEBAR_DEFAULT = 288;

function machineIcon(type: MachineConfig["type"]): string {
  return type === "local" ? "🏠" : type === "wsl" ? "🐧" : "🖥️";
}

export default function Home() {
  const t = useT();
  const [view, setView] = useState<View>("machines");
  const [machines, setMachines] = useState<MachineConfig[]>([]);
  const [selectedMachine, setSelectedMachine] = useState<MachineConfig | null>(null);
  const [tools, setTools] = useState<DetectedTool[]>([]);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [selectedTool, setSelectedTool] = useState<DetectedTool | null>(null);
  const [sessions, setSessions] = useState<ToolSession[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [selectedSession, setSelectedSession] = useState<ToolSession | null>(null);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [sessionError, setSessionError] = useState<string | null>(null);
  // LIVE 轮询用的会话文件指纹；undefined=未初始化，null=工具无指纹（直接刷新）。
  const [lastStamp, setLastStamp] = useState<string | null | undefined>(undefined);
  // toolId -> requiresProjectPath，来自主进程 registry 元数据（避免硬编码 "claude-code"）。
  const toolMetaRef = useRef<Map<string, boolean>>(new Map());
  const [loading, setLoading] = useState(false);
  const [loadingView, setLoadingView] = useState<View>("machines");
  // Only draw a full skeleton for genuinely slow loads; fast local reads keep
  // a small spinner so the card grid does not flash on every tree click.
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [showAddMachine, setShowAddMachine] = useState(false);
  // 机器操作（添加/删除）失败可见化，不再静默吞掉。
  const [machinesError, setMachinesError] = useState<string | null>(null);
  const [addMachineError, setAddMachineError] = useState<string | null>(null);
  // SSH 认证失败时补密码的弹窗（自动发现机器没有持久化凭据）。
  const [authPrompt, setAuthPrompt] = useState<MachineConfig | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [summarySettings, setSummarySettings] = useState<SummarySettings | null>(null);
  const [showSummarySettings, setShowSummarySettings] = useState(false);
  const [summarySettingsBusy, setSummarySettingsBusy] = useState(false);
  const [summarySettingsError, setSummarySettingsError] = useState<string | null>(null);
  const [summaryBusyKeys, setSummaryBusyKeys] = useState<Set<string>>(new Set());
  const [summaryErrors, setSummaryErrors] = useState<Record<string, string>>({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT);
  const [sidebarReady, setSidebarReady] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabKey, setActiveTabKey] = useState<string | null>(null);
  const [splitKey, setSplitKey] = useState<string | null>(null);
  const [splitMessages, setSplitMessages] = useState<ConversationMessage[]>([]);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [splitLoading, setSplitLoading] = useState(false);
  const tabCacheRef = useRef(
    new Map<string, { messages: ConversationMessage[]; error: string | null; stamp: string | null | undefined }>()
  );
  const activeTabKeyRef = useRef<string | null>(null);
  const splitKeyRef = useRef<string | null>(null);
  const toastIdRef = useRef(0);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // LIVE 轮询在途标记：防止慢连接上 setInterval 重入。
  const pollInFlightRef = useRef(false);
  const summaryInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    window.api.machines.list().then((r) => { if (r.data) setMachines(r.data); }).catch(() => {});
    window.api.tools.meta().then((r) => {
      if (r.data) toolMetaRef.current = new Map(r.data.map((t) => [t.id, t.requiresProjectPath]));
    }).catch(() => {});
    window.api.app.meta().then((r) => { if (r.data) setAppVersion(r.data.version); }).catch(() => {});
    window.api.summaries.settings.get().then((r) => { if (r.data) setSummarySettings(r.data); }).catch(() => {});
  }, []);

  const showToast = useCallback((message: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(timer);
  }, [toast]);

  const openSummarySettings = useCallback(async () => {
    setSummarySettingsError(null);
    if (!summarySettings) {
      const result = await window.api.summaries.settings.get();
      if (result.data) setSummarySettings(result.data);
      else {
        showToast(result.error || "Failed to load summary settings.");
        return;
      }
    }
    setShowSummarySettings(true);
  }, [summarySettings, showToast]);

  const closeSummarySettings = useCallback(() => {
    if (!summarySettingsBusy) setShowSummarySettings(false);
  }, [summarySettingsBusy]);

  const handleSaveSummarySettings = useCallback(async (settings: SummarySettingsInput) => {
    setSummarySettingsBusy(true);
    setSummarySettingsError(null);
    try {
      const result = await window.api.summaries.settings.save(settings);
      if (result.error || !result.data) {
        setSummarySettingsError(result.error || "Failed to save summary settings.");
        return;
      }
      setSummarySettings(result.data);
      setShowSummarySettings(false);
      showToast(t("summary.saved"));
    } catch (error) {
      setSummarySettingsError(String(error));
    } finally {
      setSummarySettingsBusy(false);
    }
  }, [showToast, t]);

  useEffect(() => {
    if (!loading) {
      const timer = setTimeout(() => setShowSkeleton(false), 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => setShowSkeleton(true), 180);
    return () => clearTimeout(timer);
  }, [loading]);

  // Keep the active tab's rendered messages available for instant tab switches.
  useEffect(() => {
    if (!activeTabKey || view !== "conversation" || loading) return;
    tabCacheRef.current.set(activeTabKey, { messages, error: sessionError, stamp: lastStamp });
  }, [activeTabKey, view, loading, messages, sessionError, lastStamp]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (document.querySelector("dialog[open]")) return;
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Restore after mount so SSR/static HTML stays at the default layout.
  /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage; lazy init would desync hydration */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SIDEBAR_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { width?: unknown; collapsed?: unknown };
        if (typeof saved.width === "number") {
          setSidebarWidth(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, saved.width)));
        }
        if (typeof saved.collapsed === "boolean") setSidebarCollapsed(saved.collapsed);
        else if (window.innerWidth < 900) setSidebarCollapsed(true);
      } else if (window.innerWidth < 900) {
        setSidebarCollapsed(true);
      }
    } catch {}
    setSidebarReady(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!sidebarReady) return;
    try {
      localStorage.setItem(SIDEBAR_KEY, JSON.stringify({ width: sidebarWidth, collapsed: sidebarCollapsed }));
    } catch {}
  }, [sidebarWidth, sidebarCollapsed, sidebarReady]);

  const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    const onMove = (moveEvent: PointerEvent) => {
      setSidebarWidth(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startWidth + moveEvent.clientX - startX)));
    };
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
  }, [sidebarWidth]);

  const projectPathFor = useCallback((toolId: string, session: ToolSession): string | undefined =>
    toolMetaRef.current.get(toolId) ? session.projectPath : undefined, []);

  const applySessionSummary = useCallback((tab: OpenTab, summary: SessionSummary) => {
    const update = (session: ToolSession): ToolSession => ({
      ...session,
      generatedTitle: summary.title,
      summary: summary.summary,
      summaryGeneratedAt: summary.generatedAt,
    });
    setTabs((previous) => previous.map((item) => item.key === tab.key ? { ...item, session: update(item.session) } : item));
    if (selectedMachine?.id === tab.machine.id && selectedTool?.id === tab.tool.id) {
      setSessions((previous) => previous.map((session) =>
        session.id === tab.session.id && session.projectPath === tab.session.projectPath ? update(session) : session
      ));
    }
    setSelectedSession((previous) => previous && activeTabKeyRef.current === tab.key ? update(previous) : previous);
  }, [selectedMachine, selectedTool]);

  const generateSummary = useCallback(async (tab: OpenTab, sessionMessages: ConversationMessage[], force = false) => {
    if (!force && !summarySettings?.enabled) return;
    if (!summarySettings?.model) {
      if (force) void openSummarySettings();
      return;
    }
    if (summaryInFlightRef.current.has(tab.key)) return;
    summaryInFlightRef.current.add(tab.key);
    setSummaryBusyKeys((previous) => new Set(previous).add(tab.key));
    setSummaryErrors((previous) => {
      const next = { ...previous };
      delete next[tab.key];
      return next;
    });
    try {
      const result = await window.api.summaries.generate({
        machineId: tab.machine.id,
        toolId: tab.tool.id,
        sessionId: tab.session.id,
        projectPath: projectPathFor(tab.tool.id, tab.session),
      }, sessionMessages, force);
      if (result.error || !result.data) {
        setSummaryErrors((previous) => ({ ...previous, [tab.key]: result.error || "Failed to generate summary." }));
        return;
      }
      applySessionSummary(tab, result.data.summary);
      if (force && !result.data.cached) showToast(t("toast.summaryGenerated"));
    } catch (error) {
      setSummaryErrors((previous) => ({ ...previous, [tab.key]: String(error) }));
    } finally {
      summaryInFlightRef.current.delete(tab.key);
      setSummaryBusyKeys((previous) => {
        const next = new Set(previous);
        next.delete(tab.key);
        return next;
      });
    }
  }, [summarySettings, openSummarySettings, projectPathFor, applySessionSummary, showToast, t]);

  const resetTabs = useCallback(() => {
    tabCacheRef.current.clear();
    activeTabKeyRef.current = null;
    splitKeyRef.current = null;
    setTabs([]);
    setActiveTabKey(null);
    setSplitKey(null);
    setSplitMessages([]);
    setSplitError(null);
    setSplitLoading(false);
  }, []);

  const loadTools = useCallback(async (machine: MachineConfig) => {
    resetTabs();
    // 切换机器必须整体重置下游导航状态：否则旧机器的 tool/session id 残留，
    // 面包屑显示错乱，LIVE 轮询甚至可能拿新机器 + 旧会话 id 去读数据。
    setSelectedTool(null);
    setSelectedSession(null);
    setSelectedProject(null);
    setSessions([]);
    setSessionsError(null);
    setMessages([]);
    setSessionError(null);
    setLastStamp(undefined);
    setSelectedMachine(machine);
    setLoadingView("tools");
    setLoading(true);
    setToolsError(null);
    try {
      const r = await window.api.tools.detect(machine.id);
      // 认证失败不是普通连接错误：自动发现机器没有可用凭据，弹框让用户补密码。
      if (r.code === "auth-required") {
        setAuthError(null);
        setAuthPrompt(machine);
        setTools([]);
        return;
      }
      if (r.error) {
        setToolsError(r.error);
        setTools([]);
      } else {
        setTools(r.data || []);
      }
      setView("tools");
    } catch (e) {
      setToolsError(String(e));
      setTools([]);
      setView("tools");
    } finally {
      setLoading(false);
    }
  }, [resetTabs]);

  /** 密码弹窗提交：写入主进程内存后重试探测，成功才进工具页。 */
  const handleAuthSubmit = useCallback(async (password: string) => {
    const machine = authPrompt;
    if (!machine) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const saved = await window.api.machines.setPassword(machine.id, password);
      if (saved.error) {
        setAuthError(saved.error);
        return;
      }
      const r = await window.api.tools.detect(machine.id);
      if (r.code === "auth-required") {
        setAuthError(t("auth.failed"));
        return;
      }
      if (r.error) {
        setAuthError(r.error);
        return;
      }
      setTools(r.data || []);
      setToolsError(null);
      setAuthPrompt(null);
      setView("tools");
    } catch (e) {
      setAuthError(String(e));
    } finally {
      setAuthBusy(false);
    }
  }, [authPrompt, t]);

  const closeAuthPrompt = useCallback(() => {
    if (authBusy) return;
    setAuthPrompt(null);
    setAuthError(null);
  }, [authBusy]);

  const loadSessions = useCallback(async (tool: DetectedTool) => {
    if (!selectedMachine) return;
    resetTabs();
    setSelectedTool(tool);
    setSelectedSession(null);
    setSelectedProject(null);
    setMessages([]);
    setSessionError(null);
    setLastStamp(undefined);
    setLoadingView("sessions");
    setLoading(true);
    setSessionsError(null);
    try {
      const r = await window.api.sessions.list(selectedMachine.id, tool.id);
      if (r.error) {
        setSessionsError(r.error);
        setSessions([]); // 出错时清空旧列表，避免错误 banner 与过期数据并排显示
      } else {
        setSessions(r.data || []);
      }
      setView("sessions");
    } catch (e) {
      setSessionsError(String(e));
      setSessions([]);
      setView("sessions");
    }
    setLoading(false);
  }, [selectedMachine, resetTabs]);

  /** Point the primary pane at a tab, restoring cached messages when possible. */
  const openTab = useCallback(async (tab: OpenTab) => {
    // Never render the same session on both sides.
    if (splitKeyRef.current === tab.key) {
      splitKeyRef.current = null;
      setSplitKey(null);
      setSplitMessages([]);
      setSplitError(null);
    }
    activeTabKeyRef.current = tab.key;
    setSelectedMachine(tab.machine);
    setSelectedTool(tab.tool);
    setSelectedSession(tab.session);
    setSelectedProject(sessionProject(tab.session));
    setActiveTabKey(tab.key);
    setView("conversation");

    const cached = tabCacheRef.current.get(tab.key);
    if (cached) {
      setMessages(cached.messages);
      setSessionError(cached.error);
      setLastStamp(cached.stamp);
      setLoading(false);
      void generateSummary(tab, cached.messages);
      return;
    }

    setLoadingView("conversation");
    setLoading(true);
    setMessages([]);
    setSessionError(null);
    setLastStamp(undefined);
    try {
      const r = await window.api.sessions.read(
        tab.machine.id,
        tab.tool.id,
        tab.session.id,
        projectPathFor(tab.tool.id, tab.session)
      );
      // A faster tab click may have superseded this read.
      if (activeTabKeyRef.current !== tab.key) return;
      if (r.error) setSessionError(r.error);
      else {
        const loaded = r.data || [];
        setMessages(loaded);
        void generateSummary(tab, loaded);
      }
    } catch (e) {
      if (activeTabKeyRef.current === tab.key) setSessionError(String(e));
    } finally {
      if (activeTabKeyRef.current === tab.key) setLoading(false);
    }
  }, [projectPathFor, generateSummary]);

  const openSplit = useCallback(async (tab: OpenTab) => {
    splitKeyRef.current = tab.key;
    setSplitKey(tab.key);
    const cached = tabCacheRef.current.get(tab.key);
    if (cached) {
      setSplitMessages(cached.messages);
      setSplitError(cached.error);
      setSplitLoading(false);
      void generateSummary(tab, cached.messages);
      return;
    }

    setSplitLoading(true);
    setSplitMessages([]);
    setSplitError(null);
    try {
      const r = await window.api.sessions.read(
        tab.machine.id,
        tab.tool.id,
        tab.session.id,
        projectPathFor(tab.tool.id, tab.session)
      );
      if (splitKeyRef.current !== tab.key) return;
      if (r.error) setSplitError(r.error);
      else {
        const loaded = r.data || [];
        setSplitMessages(loaded);
        void generateSummary(tab, loaded);
      }
    } catch (e) {
      if (splitKeyRef.current === tab.key) setSplitError(String(e));
    } finally {
      if (splitKeyRef.current === tab.key) setSplitLoading(false);
    }
  }, [projectPathFor, generateSummary]);

  const loadSession = useCallback(async (session: ToolSession) => {
    if (!selectedTool || !selectedMachine) return;
    const key = tabKeyOf(selectedMachine.id, selectedTool.id, session.id);
    const existing = tabs.find((item) => item.key === key);
    const tab: OpenTab = existing ?? { key, machine: selectedMachine, tool: selectedTool, session };
    setTabs((prev) => (prev.some((item) => item.key === key) ? prev : [...prev, tab]));
    await openTab(tab);
  }, [selectedTool, selectedMachine, openTab, tabs]);

  const activateTab = useCallback((key: string) => {
    const tab = tabs.find((item) => item.key === key);
    if (!tab) return;
    // Activating the tab currently shown on the right swaps the panes instead
    // of duplicating the same session on both sides.
    if (splitKey === key && activeTabKey && activeTabKey !== key) {
      const previous = tabs.find((item) => item.key === activeTabKey);
      if (previous) void openSplit(previous);
    }
    void openTab(tab);
  }, [tabs, splitKey, activeTabKey, openTab, openSplit]);

  const closeTab = useCallback((key: string) => {
    const remaining = tabs.filter((item) => item.key !== key);
    setTabs(remaining);
    tabCacheRef.current.delete(key);
    if (splitKey === key) {
      splitKeyRef.current = null;
      setSplitKey(null);
      setSplitMessages([]);
      setSplitError(null);
    }
    if (activeTabKey !== key) return;

    const next = remaining[remaining.length - 1] ?? null;
    if (next) {
      void openTab(next);
      return;
    }
    activeTabKeyRef.current = null;
    setActiveTabKey(null);
    setSelectedSession(null);
    setMessages([]);
    setSessionError(null);
    setLastStamp(undefined);
    setLoading(false);
    setView("sessions");
  }, [tabs, splitKey, activeTabKey, openTab]);

  const toggleSplit = useCallback(() => {
    if (splitKey) {
      splitKeyRef.current = null;
      setSplitKey(null);
      setSplitMessages([]);
      setSplitError(null);
      return;
    }
    const other = tabs.find((item) => item.key !== activeTabKey) ?? tabs[0];
    if (other) void openSplit(other);
  }, [splitKey, tabs, activeTabKey, openSplit]);

  /** 点击侧边栏项目目录：右侧切换到该目录下的会话列表。 */
  const handleSelectProject = useCallback((project: string) => {
    setSelectedProject(project);
    setSelectedSession(null);
    setMessages([]);
    setSessionError(null);
    setLastStamp(undefined);
    setView("sessions");
  }, []);

  const refreshSession = useCallback(async (force = false) => {
    if (!selectedSession || !selectedTool || !selectedMachine) return;
    const key = activeTabKeyRef.current;
    if (!key) return;
    // 慢 SSH 上一次刷新可能还没完成：重叠轮询会让慢响应覆盖新数据，直接跳过本拍。
    if (pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    try {
      // LIVE 轮询：先比对文件指纹，没变就不重读全文。
      if (!force) {
        const s = await window.api.sessions.stamp(
          selectedMachine.id,
          selectedTool.id,
          selectedSession.id,
          projectPathFor(selectedTool.id, selectedSession)
        );
        const stamp = s.data ?? null;
        if (activeTabKeyRef.current !== key) return;
        if (stamp !== null && stamp === lastStamp) return;
        setLastStamp(stamp);
      }
      const r = await window.api.sessions.read(
        selectedMachine.id,
        selectedTool.id,
        selectedSession.id,
        projectPathFor(selectedTool.id, selectedSession)
      );
      if (activeTabKeyRef.current !== key) return;
      // 静默刷新（LIVE 轮询）：只在有数据时更新，错误不打断当前内容。
      if (r.error) console.error("refresh failed:", r.error);
      else {
        const loaded = r.data || [];
        setMessages(loaded);
        void generateSummary({ key, machine: selectedMachine, tool: selectedTool, session: selectedSession }, loaded);
      }
    } catch {} finally {
      pollInFlightRef.current = false;
    }
  }, [selectedSession, selectedTool, selectedMachine, projectPathFor, lastStamp, generateSummary]);

  useEffect(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (liveMode && selectedSession) {
      pollRef.current = setInterval(refreshSession, 3000);
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [liveMode, selectedSession, refreshSession]);

  const handleAddMachine = useCallback(async (m: {
    name: string;
    host: string;
    user: string;
    port: number;
    authMethod: "sshKey" | "password";
    sshKey?: string;
    password?: string;
    container?: string;
    containerUser?: string;
    containerSudo?: boolean;
  }) => {
    try {
      const r = await window.api.machines.add({ ...m, type: "ssh" });
      if (r.error) {
        setAddMachineError(r.error); // 弹窗保持打开，错误显示在弹窗内
        return;
      }
      if (r.data) setMachines((prev) => [...prev, r.data!]);
      setAddMachineError(null);
      setShowAddMachine(false);
      showToast(t("toast.machineAdded"));
    } catch (e) {
      setAddMachineError(String(e));
    }
  }, [showToast, t]);

  const handleRemoveMachine = useCallback(async (id: string) => {
    setMachinesError(null);
    try {
      const r = await window.api.machines.remove(id);
      if (r && r.error) {
        setMachinesError(r.error);
        return;
      }
      setMachines((prev) => prev.filter((m) => m.id !== id));
      if (selectedMachine?.id === id) {
        resetTabs();
        setSelectedMachine(null);
        setSelectedTool(null);
        setSelectedSession(null);
        setSelectedProject(null);
        setTools([]);
        setSessions([]);
        setMessages([]);
        setToolsError(null);
        setSessionsError(null);
        setSessionError(null);
        setView("machines");
      }
      showToast(t("toast.machineRemoved"));
    } catch (e) {
      setMachinesError(String(e));
    }
  }, [selectedMachine, showToast, t, resetTabs]);

  /* eslint-disable react-hooks/refs -- these run() callbacks fire on palette selection, never during render */
  const paletteItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [
      {
        id: "action:add-machine",
        label: t("palette.addMachine"),
        group: t("palette.actions"),
        icon: "+",
        run: () => {
          setAddMachineError(null);
          setShowAddMachine(true);
        },
      },
      {
        id: "action:theme",
        label: t("palette.cycleTheme"),
        group: t("palette.actions"),
        icon: "◐",
        run: () => cycleThemeMode(),
      },
      {
        id: "action:locale",
        label: t("palette.toggleLocale"),
        group: t("palette.actions"),
        icon: "文",
        run: () => setLocale(getLocale() === "zh" ? "en" : "zh"),
      },
      {
        id: "action:sidebar",
        label: t("palette.toggleSidebar"),
        group: t("palette.actions"),
        icon: "⇤",
        run: () => setSidebarCollapsed((value) => !value),
      },
      {
        id: "action:machines",
        label: t("palette.showMachines"),
        group: t("palette.actions"),
        icon: "▦",
        run: () => setView("machines"),
      },
    ];

    if (selectedSession) {
      items.push(
        {
          id: `action:refresh:${selectedSession.id}`,
          label: t("palette.refresh"),
          group: t("palette.actions"),
          icon: "↻",
          run: () => refreshSession(true),
        },
        {
          id: `action:live:${selectedSession.id}`,
          label: t("palette.toggleLive"),
          hint: liveMode ? "ON" : "OFF",
          group: t("palette.actions"),
          icon: "●",
          run: () => setLiveMode((value) => !value),
        }
      );
    }

    if (activeTabKey) {
      items.push({
        id: `action:close-tab:${activeTabKey}`,
        label: t("tabs.close"),
        group: t("palette.actions"),
        icon: "✕",
        run: () => closeTab(activeTabKey),
      });
    }

    if (tabs.length >= 2) {
      items.push({
        id: "action:compare",
        label: t("tabs.compare"),
        hint: splitKey ? "ON" : "OFF",
        group: t("palette.actions"),
        icon: "◫",
        run: toggleSplit,
      });
    }

    for (const machine of machines) {
      items.push({
        id: `machine:${machine.id}`,
        label: machine.name,
        hint: machine.type === "local" ? t("machines.local") : `${machine.user}@${machine.host}:${machine.port}`,
        group: t("palette.machines"),
        icon: machineIcon(machine.type),
        keywords: `${machine.host} ${machine.user}`,
        run: () => loadTools(machine),
      });
    }

    if (selectedMachine) {
      for (const tool of tools) {
        items.push({
          id: `tool:${tool.id}`,
          label: tool.name,
          hint: `${tool.sessionCount} ${t("tools.sessions")}`,
          group: t("palette.tools"),
          icon: tool.icon,
          keywords: tool.description,
          run: () => loadSessions(tool),
        });
      }
    }

    if (selectedTool) {
      for (const session of sessions.slice(0, 300)) {
        items.push({
          id: `session:${selectedTool.id}:${session.id}`,
          label: sessionDisplayTitle(session),
          hint: session.project || session.directory,
          group: t("palette.sessions"),
          icon: "›",
          keywords: `${session.id} ${session.title} ${session.generatedTitle ?? ""} ${session.summary ?? ""} ${session.project ?? ""} ${session.model ?? ""}`,
          run: () => loadSession(session),
        });
      }
    }

    return items;
  }, [t, machines, tools, sessions, selectedMachine, selectedTool, selectedSession, liveMode, loadTools, loadSessions, loadSession, refreshSession, tabs, activeTabKey, splitKey, closeTab, toggleSplit]);
  /* eslint-enable react-hooks/refs */

  const activeTab = activeTabKey ? tabs.find((item) => item.key === activeTabKey) ?? null : null;
  const splitTab = splitKey ? tabs.find((item) => item.key === splitKey) ?? null : null;

  return (
    <div
      className="flex h-full"
      style={
        selectedTool
          ? ({
              "--accent": selectedTool.color,
              "--accent-soft": `color-mix(in oklab, ${selectedTool.color} 16%, transparent)`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <Sidebar
        machines={machines}
        selectedMachine={selectedMachine}
        tools={tools}
        selectedTool={selectedTool}
        sessions={sessions}
        selectedSession={selectedSession}
        selectedProject={selectedProject}
        toolsError={toolsError}
        sessionsError={sessionsError}
        appVersion={appVersion}
        localeLabel={getLocale() === "zh" ? "EN" : "中文"}
        collapsed={sidebarCollapsed}
        width={sidebarWidth}
        onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
        onSelectMachine={loadTools}
        onSelectTool={loadSessions}
        onSelectSession={loadSession}
        onSelectProject={handleSelectProject}
        onAddMachine={() => { setAddMachineError(null); setShowAddMachine(true); }}
        onOpenSummarySettings={() => void openSummarySettings()}
        onRemoveMachine={handleRemoveMachine}
        onToggleLocale={() => setLocale(getLocale() === "zh" ? "en" : "zh")}
      />

      {!sidebarCollapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("sidebar.resize")}
          title={t("sidebar.resize")}
          tabIndex={0}
          onPointerDown={startResize}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              setSidebarWidth((w) => Math.max(SIDEBAR_MIN, w - 16));
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              setSidebarWidth((w) => Math.min(SIDEBAR_MAX, w + 16));
            }
          }}
          className="-ml-px w-1.5 flex-shrink-0 cursor-col-resize bg-transparent hover:bg-blue-500/40 focus-visible:bg-blue-500/40 focus-visible:outline-none"
        />
      )}

      <main className="flex flex-1 flex-col min-w-0 min-h-0">
        <SessionTabs
          tabs={tabs.map((tab) => ({
            key: tab.key,
            title: sessionDisplayTitle(tab.session),
            color: tab.tool.color,
          }))}
          activeKey={activeTabKey}
          splitKey={splitKey}
          onActivate={activateTab}
          onClose={closeTab}
          onToggleSplit={toggleSplit}
        />
        <div className="flex-1 min-h-0 overflow-hidden">
          {loading ? (
            showSkeleton && loadingView === "conversation" ? (
              <LoadingSkeleton variant="conversation" />
            ) : (
              <div className="flex h-full items-center justify-center text-fg-subtle" role="status" aria-busy="true">
                <div className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-line-strong border-t-fg" />
                <span className="text-sm">{t("nav.loading")}</span>
              </div>
            )
          ) : view === "machines" ? (
            <div className="h-full overflow-y-auto">
              {machinesError && (
                <div className="mx-6 mt-4 px-4 py-2.5 rounded-lg border border-red-800/60 bg-red-900/20 text-red-300 text-sm">
                  {machinesError}
                </div>
              )}
              <MachineCards machines={machines} onSelect={loadTools} onRemove={handleRemoveMachine} />
            </div>
          ) : view === "tools" ? (
            <ToolCards tools={tools} machine={selectedMachine!} onSelect={loadSessions} error={toolsError} />
          ) : view === "sessions" ? (
            <SessionList
              sessions={
                selectedProject
                  ? sessions.filter((session) => sessionProject(session) === selectedProject)
                  : sessions
              }
              tool={selectedTool!}
              onSelect={loadSession}
              error={sessionsError}
            />
          ) : splitTab ? (
            <div className="flex h-full min-h-0">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <ConversationView
                  messages={messages}
                  sessionMeta={selectedSession}
                  tool={selectedTool!}
                  error={sessionError}
                  liveMode={liveMode}
                  onToggleLive={() => setLiveMode((v) => !v)}
                  onRefresh={() => refreshSession(true)}
                  summaryBusy={!!activeTabKey && summaryBusyKeys.has(activeTabKey)}
                  summaryError={activeTabKey ? summaryErrors[activeTabKey] : null}
                  onGenerateSummary={activeTab ? () => void generateSummary(activeTab, messages, true) : undefined}
                />
              </div>
              <div className="w-px flex-shrink-0 bg-[var(--sidebar-border)]" aria-hidden="true" />
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {splitLoading ? (
                  <LoadingSkeleton variant="conversation" />
                ) : (
                  <ConversationView
                    messages={splitMessages}
                    sessionMeta={splitTab.session}
                    tool={splitTab.tool}
                    error={splitError}
                    liveMode={false}
                    summaryBusy={!!splitKey && summaryBusyKeys.has(splitKey)}
                    summaryError={splitKey ? summaryErrors[splitKey] : null}
                    onGenerateSummary={() => void generateSummary(splitTab, splitMessages, true)}
                  />
                )}
              </div>
            </div>
          ) : (
            <ConversationView
              messages={messages}
              sessionMeta={selectedSession}
              tool={selectedTool!}
              error={sessionError}
              liveMode={liveMode}
              onToggleLive={() => setLiveMode((v) => !v)}
              onRefresh={() => refreshSession(true)}
              summaryBusy={!!activeTabKey && summaryBusyKeys.has(activeTabKey)}
              summaryError={activeTabKey ? summaryErrors[activeTabKey] : null}
              onGenerateSummary={activeTab ? () => void generateSummary(activeTab, messages, true) : undefined}
            />
          )}
        </div>
      </main>

      {toast && (
        <div
          key={toast.id}
          role="status"
          className="toast fixed bottom-5 right-5 z-[60] rounded-lg border border-line-strong bg-surface-2 px-4 py-2 text-sm text-fg shadow-lg"
        >
          {toast.message}
        </div>
      )}

      {paletteOpen && <CommandPalette items={paletteItems} onClose={() => setPaletteOpen(false)} />}

      {showAddMachine && (
        <AddMachineModal error={addMachineError} onAdd={handleAddMachine} onClose={() => setShowAddMachine(false)} />
      )}

      {showSummarySettings && summarySettings && (
        <SummarySettingsModal
          settings={summarySettings}
          busy={summarySettingsBusy}
          error={summarySettingsError}
          onSave={handleSaveSummarySettings}
          onClose={closeSummarySettings}
        />
      )}

      {authPrompt && (
        <PasswordPromptModal
          machine={authPrompt}
          error={authError}
          busy={authBusy}
          onSubmit={handleAuthSubmit}
          onClose={closeAuthPrompt}
        />
      )}
    </div>
  );
}
