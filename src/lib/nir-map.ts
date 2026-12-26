import type { NirMessage, NirSession } from "agent-session-format";
import type { ConversationMessage, ToolCall } from "./types";
import { attachToolOutput, pairToolOutputInMessages, type ToolVerdict } from "./tool-pairing";

/**
 * NIR（agent-session-format 的一事件一消息模型）→ 查看器视图模型。
 *
 * 两个模型的差异：
 * - NIR 把每条 text / thinking / tool_use / tool_result 都拆成独立消息，
 *   工具调用与结果靠 toolCallId 关联；
 * - 查看器的 ConversationMessage 是「一个气泡」：content + thinking + toolCalls[]，
 *   工具结果内联进对应 ToolCall.output（轨迹视图按这个渲染）。
 *
 * 映射规则：
 * - 相邻同 role 同泳道的 NIR 消息合并成一个气泡（text 块用 \n 拼接）；
 * - role:"tool" 的结果按 toolCallId 配回 ToolCall（先当前气泡，再向前找），
 *   配不上才落成一个独立的 tool 气泡（不丢数据）；
 * - NIR 消息 id 不下发，这里按顺序生成稳定 id（React key 用）。
 */
/** NIR 的 session-level runtime 事件 → 不进入主轨迹的 ConversationMessage。 */
export function nirRuntimeMessages(session: NirSession, source: string, idPrefix = ""): ConversationMessage[] {
  return (session.runtime ?? []).map((event, index) => ({
    id: `${idPrefix}${source}-runtime-${index}`,
    role: "system",
    content: event.text ?? "",
    timestamp: event.timestamp ?? session.startedAt ?? new Date().toISOString(),
    source,
    agent: event.agent ?? undefined,
    agentLabel: event.agentLabel ?? undefined,
    runtime: { kind: event.type, detail: event.detail },
  }));
}

export function nirToConversation(
  session: NirSession,
  source: string,
  /**
   * 多文件合并时用来隔离 id：主文件与每个 subagent 文件各自从 `source-0` 开始，
   * 不传前缀会生成重复 id，React 列表会渲染出重复的 key（表现为卡片重叠）。
   */
  idPrefix = ""
): ConversationMessage[] {
  const out: ConversationMessage[] = [];
  // 当前可继续合并的气泡：role 或泳道一变就封口。
  let cur: ConversationMessage | null = null;

  const laneOf = (m: NirMessage): string | null => m.agent ?? null;
  const laneProps = (m: NirMessage): Pick<ConversationMessage, "agent" | "agentLabel"> =>
    m.agent ? { agent: m.agent, ...(m.agentLabel ? { agentLabel: m.agentLabel } : {}) } : {};

  const startGroup = (m: NirMessage): ConversationMessage => {
    cur = {
      id: `${idPrefix}${source}-${out.length}`,
      role: m.role as ConversationMessage["role"],
      content: "",
      timestamp: m.timestamp ?? new Date().toISOString(),
      source,
      model: m.model ?? null,
      event: m.event ?? undefined,
      parentToolCallId: m.parentToolCallId ?? undefined,
      ...laneProps(m),
    };
    out.push(cur);
    return cur;
  };

  // 模型变化与 role/泳道变化同级：封口气泡另起新泡，让切换点落在气泡边界上。
  const mergeable = (m: NirMessage): boolean =>
    !!cur &&
    cur.role === m.role &&
    (cur.agent ?? null) === laneOf(m) &&
    (cur.model ?? null) === (m.model ?? null) &&
    // 运行时事件是独立事实，不能和相邻消息/另一个事件合并。
    !cur.event &&
    !m.event;

  for (const m of session.messages) {
    if (m.role === "tool") {
      const output = m.content;
      const callId = m.toolCallId ?? undefined;
      // NIR 0.5+ 的结构化结局。此前的实现只取 m.content，把 toolResult 整个丢掉，
      // 于是「一次失败的调用」和「一次成功的长输出」在 UI 上完全一样——而失败率恰恰是
      // 看轨迹时最先要看的东西。source 没给结局时 verdict 为 undefined，不补默认值：
      // 「没报告」不等于「成功」，补一个 success 会凭空造出成功率。
      const verdict: ToolVerdict | undefined = m.toolResult
        ? {
            status: m.toolResult.status,
            errorText: m.toolResult.errorText ?? undefined,
            method: m.toolResult.method,
          }
        : undefined;
      const group = cur as ConversationMessage | null;
      const link = {
        spawnedAgentId: m.spawnedAgentId ?? undefined,
        spawnedTaskName: m.spawnedTaskName ?? undefined,
      };
      const paired =
        (group?.toolCalls ? attachToolOutput(group.toolCalls, output, callId, verdict, link) : false) ||
        pairToolOutputInMessages(out, output, callId, verdict, link);
      if (!paired && output) {
        // 配不上的工具结果独立成泡，并封掉当前组合并（防止后面的内容错序合并）。
        cur = null;
        out.push({
          id: `${idPrefix}${source}-${out.length}`,
          role: "tool",
          content: output,
          timestamp: m.timestamp ?? new Date().toISOString(),
          source,
          ...laneProps(m),
        });
      }
      continue;
    }

    if (m.role !== "user" && m.role !== "assistant" && m.role !== "system") continue;

    // 工具调用事件：并入当前 assistant 气泡的 toolCalls。
    if (m.role === "assistant" && m.toolName) {
      const group = mergeable(m) ? cur! : startGroup(m);
      const call: ToolCall = {
        id: m.toolCallId ?? undefined,
        name: m.toolName,
        kind: m.toolKind ?? undefined,
        spawnedAgentId: m.spawnedAgentId ?? undefined,
        spawnedTaskName: m.spawnedTaskName ?? undefined,
        input: toInputRecord(m.toolInput),
      };
      group.toolCalls = [...(group.toolCalls ?? []), call];
      if (m.content) group.content = joinText(group.content, m.content);
      continue;
    }

    if (!m.content && !m.thinking) continue; // 空气泡不产出
    const group = mergeable(m) ? cur! : startGroup(m);
    if (m.content) group.content = joinText(group.content, m.content);
    if (m.thinking) group.thinking = joinText(group.thinking ?? "", m.thinking);
  }
  return out;
}

function joinText(a: string, b: string): string {
  return a ? a + "\n" + b : b;
}

/** NIR toolInput 是 unknown；视图模型的 ToolCall.input 必须是 Record。 */
function toInputRecord(input: unknown): Record<string, unknown> {
  if (input && typeof input === "object" && !Array.isArray(input)) return input as Record<string, unknown>;
  if (input === null || input === undefined) return {};
  return { input };
}
