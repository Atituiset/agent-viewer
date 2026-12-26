import type { ConversationMessage, MessageEvent, ToolCall } from "./types";
import { classifyToolKind, type NirToolKind } from "agent-session-format";

/**
 * 工具调用 / 运行时事件 → 轨迹行为。不同 agent 的工具名各写各的
 * （Bash/exec_command/…），轨迹视图先把它们归一成有限的 kind，再按转录顺序展开。
 *
 * 未知工具不丢弃：落到 "unknown" 并保留原始 name/input 摘要，这样新 agent
 * 或新内置工具上线时不会从轨迹里静默消失。
 */
export type BehaviorKind = NirToolKind | MessageEvent;

export interface BehaviorInfo {
  kind: BehaviorKind;
  /** 展示名。MCP 会变成 server/tool，其余用工具原名的可读形式。 */
  label: string;
  /** 一行摘要：命令 / 路径 / pattern / skill 名 / subagent 描述。 */
  summary: string;
}

/** 与 agent-session-format 的 FILE_PATH_KEYS 同序：更具体的拼写优先。 */
const FILE_PATH_KEYS = [
  "filePath",
  "file_path",
  "notebook_path",
  "notebookPath",
  "target_file",
  "targetFile",
  "path",
  "file",
] as const;

const COMMAND_KEYS = ["command", "cmd", "script", "shell_command", "input"] as const;
const SEARCH_KEYS = ["pattern", "query", "glob", "path"] as const;
const WEB_KEYS = ["url", "query", "prompt"] as const;
const MEDIA_KEYS = ["file_path", "path", "url", "query", "description"] as const;
const SKILL_KEYS = ["skill", "name", "command"] as const;
const SUBAGENT_KEYS = ["description", "subagent_type", "agent", "prompt", "task"] as const;
const TASK_KEYS = ["description", "subject", "taskId", "task_id", "id", "status"] as const;
const PLAN_KEYS = ["plan", "description", "steps", "status"] as const;
const GOAL_KEYS = ["objective", "goal", "description", "status", "text"] as const;
const TODO_KEYS = ["description", "plan", "task", "status"] as const;
const MEMORY_KEYS = ["key", "content", "text", "query", "memory"] as const;
const WORKFLOW_KEYS = ["name", "cron", "schedule", "command", "description"] as const;
const AGENTCTL_KEYS = ["agentId", "agent_id", "target", "message", "taskId", "task_id", "description"] as const;
const ASK_KEYS = ["question", "questions", "prompt", "message", "description"] as const;
const STRUCTURED_KEYS = ["name", "description", "output", "schema"] as const;

function truncate(text: string, max = 100): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? oneLine.slice(0, max) + "…" : oneLine;
}

function firstString(input: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

/** input 里没有任何已知字符串参数时，退化成 JSON 摘要，至少让用户看到调了什么。 */
function jsonSummary(input: Record<string, unknown>): string {
  const raw = JSON.stringify(input);
  if (!raw || raw === "{}") return "";
  return truncate(raw);
}

function filePathOf(input: Record<string, unknown>): string | undefined {
  return firstString(input, FILE_PATH_KEYS);
}

/** 把工具名归一成 kind 并生成一行摘要；kind 优先用 NIR 已经算好的 toolKind。 */
export function classifyTool(
  name: string,
  input: Record<string, unknown> = {},
  toolKind?: NirToolKind
): BehaviorInfo {
  const kind: NirToolKind = toolKind ?? classifyToolKind(name);
  if (kind === "mcp") {
    const [, server, tool] = name.split("__");
    return {
      kind,
      label: tool ? `${server}/${tool}` : name,
      summary: firstString(input, ["query", "prompt", "path", "url"]) ?? jsonSummary(input),
    };
  }

  let summary: string | undefined;

  switch (kind) {
    case "command":
      summary = firstString(input, COMMAND_KEYS);
      break;
    case "read":
    case "write":
    case "edit":
    case "delete":
    case "list":
    case "notebook":
      summary = filePathOf(input);
      break;
    case "search":
      summary = firstString(input, SEARCH_KEYS);
      break;
    case "web":
      summary = firstString(input, WEB_KEYS);
      break;
    case "media":
      summary = firstString(input, MEDIA_KEYS) ?? filePathOf(input);
      break;
    case "skill":
      summary = firstString(input, SKILL_KEYS);
      break;
    case "subagent":
      summary = firstString(input, SUBAGENT_KEYS);
      break;
    case "task":
      summary = firstString(input, TASK_KEYS);
      break;
    case "plan":
      summary = firstString(input, PLAN_KEYS);
      break;
    case "goal":
      summary = firstString(input, GOAL_KEYS);
      break;
    case "todo":
      summary = firstString(input, TODO_KEYS);
      break;
    case "memory":
      summary = firstString(input, MEMORY_KEYS);
      break;
    case "workflow":
      summary = firstString(input, WORKFLOW_KEYS);
      break;
    case "agentctl":
      summary = firstString(input, AGENTCTL_KEYS);
      break;
    case "ask":
      summary = firstString(input, ASK_KEYS);
      break;
    case "structured":
      summary = firstString(input, STRUCTURED_KEYS);
      break;
    default:
      summary = firstString(input, [...FILE_PATH_KEYS]);
      break;
  }

  return { kind, label: name, summary: summary ? truncate(summary) : jsonSummary(input) };
}

/**
 * 消息级运行时事件。解析器能精确标记的（Claude compaction、Codex goal）优先；
 * 其余按保守的 system/user 文本特征识别，识别不出就保持普通消息。
 */
export function messageEvent(message: ConversationMessage): BehaviorKind | undefined {
  if (message.event) return message.event;

  if (
    message.role === "user" &&
    /^This session is being continued from a previous conversation/i.test(message.content.trim())
  ) {
    return "compaction";
  }
  if (message.role !== "system") return undefined;

  const text = message.content.trim();
  const lower = text.toLowerCase();
  if (lower.includes("conversation compacted") || lower.includes("context compacted") || lower.includes("ran out of context")) {
    return "compaction";
  }
  if (/(^|\n)\s*(goal|objective|目标)\s*[:：]/i.test(text) || /<goal[\s>]/i.test(text)) return "goal";
  if (lower.includes("permission") || lower.includes("approval") || lower.includes("denied")) return "permission";
  if (
    /(^|\n)\s*(error|api error)\s*[:：]/i.test(text) ||
    lower.includes("api_error") ||
    lower.includes("failed with") ||
    lower.includes("exception")
  ) {
    return "error";
  }
  return "system";
}

export interface TrajectoryAction {
  tool: ToolCall;
  info: BehaviorInfo;
  timestamp: string;
  agent?: string;
  agentLabel?: string;
}

export type TrajectoryStep =
  | { key: string; type: "message"; message: ConversationMessage; event?: BehaviorKind }
  | { key: string; type: "action"; action: TrajectoryAction; children?: TrajectoryStep[] }
  | {
      key: string;
      type: "group";
      kind: BehaviorKind;
      agent?: string;
      agentLabel?: string;
      timestamp: string;
      actions: TrajectoryAction[];
    };

function sameLane(a: { agent?: string; agentLabel?: string }, b: { agent?: string; agentLabel?: string }): boolean {
  return (a.agent ?? null) === (b.agent ?? null) && (a.agentLabel ?? null) === (b.agentLabel ?? null);
}

function agentOfStep(step: TrajectoryStep): string | undefined {
  if (step.type === "message") return step.message.agent;
  if (step.type === "action") return step.action.agent;
  return step.agent;
}

function toolIdToAgent(messages: readonly ConversationMessage[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const message of messages) {
    if (message.agent && message.parentToolCallId) map.set(message.parentToolCallId, message.agent);
  }
  return map;
}

/**
 * 把能可靠关联到父 spawn 调用的 subagent 步骤从顶层摘下来，挂到 spawn action 的
 * children 上。关联不上的（Codex 目前）原样保留为独立的 runtime 分支。
 */
function nestSubagentSteps(
  steps: TrajectoryStep[],
  parentByToolId: Map<string, string>
): TrajectoryStep[] {
  const spawnByAgent = new Map<string, number>();
  steps.forEach((step, index) => {
    if (step.type !== "action" || step.action.info.kind !== "subagent") return;
    const fromToolId = step.action.tool.id ? parentByToolId.get(step.action.tool.id) : undefined;
    const agent =
      fromToolId ?? step.action.tool.spawnedAgentId ?? step.action.tool.spawnedTaskName ?? undefined;
    if (agent && !spawnByAgent.has(agent)) spawnByAgent.set(agent, index);
  });
  if (spawnByAgent.size === 0) return steps;

  const consumed = new Set<number>();
  const children = new Map<number, TrajectoryStep[]>();
  steps.forEach((step, index) => {
    const agent = agentOfStep(step);
    if (!agent) return;
    const spawnAt = spawnByAgent.get(agent);
    if (spawnAt === undefined || spawnAt === index) return;
    consumed.add(index);
    const list = children.get(spawnAt);
    if (list) list.push(step);
    else children.set(spawnAt, [step]);
  });

  const out: TrajectoryStep[] = [];
  steps.forEach((step, index) => {
    if (consumed.has(index)) return;
    if (step.type === "action" && children.has(index)) {
      out.push({ ...step, children: nestSubagentSteps(children.get(index)!, parentByToolId) });
    } else {
      out.push(step);
    }
  });
  return out;
}

/**
 * 把消息流展开成按顺序的轨迹步骤：消息（user/assistant 叙述/system）与工具行为
 * 交错出现；连续同类、同 agent 分支的行为折叠成一个 group（单条不折叠）。
 *
 * 注意：工具调用没有自己的 timestamp，沿用所在消息的 timestamp；顺序以 transcript
 * 的书写顺序为准。不要根据时间戳重新排序，否则同一气泡里的多次调用会被打乱。
 */
export function buildTrajectory(messages: readonly ConversationMessage[]): TrajectoryStep[] {
  const steps: TrajectoryStep[] = [];

  for (const message of messages) {
    // LLM 握手/运行时事件走独立面板，不进入主轨迹。
    if (message.runtime) continue;
    // assistant 的纯工具消息（没有正文/thinking）不单独立卡，只产出行为步骤。
    if (message.role !== "assistant" || message.content || message.thinking) {
      steps.push({ key: `${message.id}:msg`, type: "message", message, event: messageEvent(message) });
    }

    const calls = message.toolCalls ?? [];
    calls.forEach((tool, i) => {
      const action: TrajectoryAction = {
        tool,
        info: classifyTool(tool.name, tool.input, tool.kind),
        timestamp: message.timestamp,
        agent: message.agent,
        agentLabel: message.agentLabel,
      };
      const last = steps[steps.length - 1];
      const lane = { agent: message.agent, agentLabel: message.agentLabel };
      // subagent spawn 必须独立成卡，才能把子会话嵌进去。
      const groupable = action.info.kind !== "subagent";

      if (groupable && last?.type === "group" && last.kind === action.info.kind && sameLane(last, lane)) {
        last.actions.push(action);
        return;
      }
      if (groupable && last?.type === "action" && last.action.info.kind === action.info.kind && sameLane(last.action, lane)) {
        steps[steps.length - 1] = {
          key: last.key,
          type: "group",
          kind: action.info.kind,
          agent: action.agent,
          agentLabel: action.agentLabel,
          timestamp: last.action.timestamp,
          actions: [last.action, action],
        };
        return;
      }
      steps.push({ key: `${message.id}:tool:${i}`, type: "action", action });
    });
  }

  return nestSubagentSteps(steps, toolIdToAgent(messages));
}