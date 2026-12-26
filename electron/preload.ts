import { contextBridge, ipcRenderer, clipboard } from "electron";
import type {
  MachineConfig,
  DetectedTool,
  ToolSession,
  ConversationMessage,
  DockerContainer,
  SessionIdentity,
  SummaryGenerationResult,
  SummarySettings,
  SummarySettingsInput,
} from "../src/lib/types";

/** 主进程统一返回形状。code = "auth-required" 时渲染层弹密码框。 */
type IpcResult<T> = { data?: T; error?: string; code?: string };

const api = {
  app: {
    /** 应用自身信息（版本号等），导航栏角落展示用。 */
    meta: (): Promise<IpcResult<{ version: string; packaged: boolean }>> =>
      ipcRenderer.invoke("app:meta"),
  },
  clipboard: {
    /** 用主进程/Electron 的剪贴板写入，file:// 下也比 navigator.clipboard 可靠。 */
    writeText: (text: string): Promise<void> => Promise.resolve(clipboard.writeText(text)),
  },
  export: {
    /** 弹保存对话框并写文件；默认文件名由渲染层给出。 */
    save: (
      defaultName: string,
      content: string,
      format: "jsonl" | "markdown" | "html"
    ): Promise<IpcResult<{ canceled: boolean; path?: string }>> =>
      ipcRenderer.invoke("export:save", defaultName, content, format),
  },
  machines: {
    list: (): Promise<IpcResult<MachineConfig[]>> => ipcRenderer.invoke("machines:list"),
    add: (cfg: Omit<MachineConfig, "id" | "status">): Promise<IpcResult<MachineConfig>> =>
      ipcRenderer.invoke("machines:add", cfg),
    /** 认证失败后补密码；仅本次进程内存有效，不落盘。 */
    setPassword: (id: string, password: string): Promise<IpcResult<{ ok: boolean }>> =>
      ipcRenderer.invoke("machines:setPassword", id, password),
    /** 用表单凭据临时连上宿主机，列出运行中的 Docker 容器供用户选择。 */
    listContainers: (cfg: {
      host: string;
      user: string;
      port: number;
      password?: string;
      sshKey?: string;
      containerSudo?: boolean;
    }): Promise<IpcResult<DockerContainer[]>> => ipcRenderer.invoke("machines:listContainers", cfg),
    remove: (id: string) => ipcRenderer.invoke("machines:remove", id),
  },
  tools: {
    detect: (machineId: string): Promise<IpcResult<DetectedTool[]>> =>
      ipcRenderer.invoke("tools:detect", machineId),
    /** 各工具的元数据（requiresProjectPath 等），UI 不再硬编码 toolId。 */
    meta: (): Promise<IpcResult<{ id: string; name: string; requiresProjectPath: boolean }[]>> =>
      ipcRenderer.invoke("tools:meta"),
  },
  summaries: {
    settings: {
      get: (): Promise<IpcResult<SummarySettings>> => ipcRenderer.invoke("summaries:settings:get"),
      save: (settings: SummarySettingsInput): Promise<IpcResult<SummarySettings>> =>
        ipcRenderer.invoke("summaries:settings:save", settings),
    },
    generate: (
      identity: SessionIdentity,
      messages: ConversationMessage[],
      force?: boolean
    ): Promise<IpcResult<SummaryGenerationResult>> =>
      ipcRenderer.invoke("summaries:generate", identity, messages, force),
  },
  sessions: {
    list: (machineId: string, toolId: string): Promise<IpcResult<ToolSession[]>> =>
      ipcRenderer.invoke("sessions:list", machineId, toolId),
    read: (
      machineId: string,
      toolId: string,
      sessionId: string,
      projectPath?: string
    ): Promise<IpcResult<ConversationMessage[]>> =>
      ipcRenderer.invoke("sessions:read", machineId, toolId, sessionId, projectPath),
    /** 会话文件指纹（mtime），LIVE 轮询先比对再决定是否重读；null = 直接刷新。 */
    stamp: (
      machineId: string,
      toolId: string,
      sessionId: string,
      projectPath?: string
    ): Promise<IpcResult<string | null>> =>
      ipcRenderer.invoke("sessions:stamp", machineId, toolId, sessionId, projectPath),
  },
};

contextBridge.exposeInMainWorld("api", api);

export type AgentViewerApi = typeof api;
