import type { BehaviorKind, TrajectoryAction, TrajectoryStep } from "./behavior";

export interface TrajectoryExportMeta {
  title?: string;
  sessionId?: string;
  tool?: string;
  model?: string;
  directory?: string;
  source?: string;
  exportedAt?: string;
}

/**
 * JSONL：一行一个事件。meta 固定第一行；group 会被拍平成独立 action 行
 * （保留 group/groupSize 字段），因为 JSONL 的消费者通常按事件流处理，
 * 嵌套的 group 对象反而增加了解析成本。
 */
export function buildTrajectoryJsonl(steps: readonly TrajectoryStep[], meta: TrajectoryExportMeta): string {
  const lines: string[] = [];
  lines.push(JSON.stringify({ type: "meta", ...meta, exportedAt: meta.exportedAt ?? new Date().toISOString() }));

  const actionEvent = (action: TrajectoryAction) => ({
    type: "action" as const,
    kind: action.info.kind,
    name: action.tool.name,
    label: action.info.label,
    summary: action.info.summary,
    input: action.tool.input,
    output: action.tool.output,
    status: action.tool.status,
    errorText: action.tool.errorText,
    timestamp: action.timestamp,
    agent: action.agent,
    agentLabel: action.agentLabel,
  });

  const emit = (list: readonly TrajectoryStep[], depth: number) => {
    for (const step of list) {
      const depthField = depth > 0 ? { depth } : {};
      if (step.type === "message") {
        const m = step.message;
        lines.push(
          JSON.stringify({
            type: "message",
            role: m.role,
            timestamp: m.timestamp,
            content: m.content,
            thinking: m.thinking,
            event: step.event,
            agent: m.agent,
            agentLabel: m.agentLabel,
            model: m.model,
            ...depthField,
          })
        );
      } else if (step.type === "action") {
        lines.push(JSON.stringify({ ...actionEvent(step.action), ...depthField }));
        if (step.children?.length) emit(step.children, depth + 1);
      } else {
        for (const action of step.actions) {
          lines.push(
            JSON.stringify({
              ...actionEvent(action),
              group: step.kind,
              groupSize: step.actions.length,
              ...depthField,
            })
          );
        }
      }
    }
  };
  emit(steps, 0);

  return lines.join("\n") + "\n";
}

function fence(text: string, lang = ""): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  const ticks = "`".repeat(Math.max(3, longest + 1));
  return `${ticks}${lang}\n${text}\n${ticks}`;
}

function looksJson(text: string): boolean {
  const t = text.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
}

function details(summary: string, body: string): string {
  return `<details><summary>${summary}</summary>\n\n${body}\n\n</details>`;
}

function actionMarkdown(action: TrajectoryAction, level: number): string {
  const heading = "#".repeat(level);
  const status = action.tool.status ? ` · ${action.tool.status}` : "";
  const lines = [`${heading} ${KIND_EXPORT_LABEL[action.info.kind]} · ${action.tool.name}${status}`];
  if (action.info.summary) lines.push("", `\`${action.info.summary}\``);
  if (action.agentLabel) lines.push("", `Agent: ${action.agentLabel}`);

  if (Object.keys(action.tool.input).length > 0) {
    const json = JSON.stringify(action.tool.input, null, 2);
    lines.push("", details("Input", fence(json, "json")));
  }
  if (action.tool.errorText) {
    lines.push("", details("Error", fence(action.tool.errorText, "text")));
  }
  if (action.tool.output) {
    lines.push(
      "",
      details("Output", fence(action.tool.output, looksJson(action.tool.output) ? "json" : "text"))
    );
  }
  return lines.join("\n");
}

/** Markdown：面向人阅读的轨迹，长输入/输出折叠进 <details>。 */
export function buildTrajectoryMarkdown(steps: readonly TrajectoryStep[], meta: TrajectoryExportMeta): string {
  const title = meta.title || meta.sessionId || "Trajectory";
  const out: string[] = [`# ${title}`];

  const metaLines: string[] = [];
  if (meta.tool) metaLines.push(`- **Tool:** ${meta.tool}`);
  if (meta.sessionId) metaLines.push(`- **Session:** ${meta.sessionId}`);
  if (meta.model) metaLines.push(`- **Model:** ${meta.model}`);
  if (meta.directory) metaLines.push(`- **Directory:** ${meta.directory}`);
  metaLines.push(`- **Exported:** ${meta.exportedAt ?? new Date().toISOString()}`);
  out.push("", ...metaLines, "", "---");

  const renderSteps = (list: readonly TrajectoryStep[], level: number) => {
    for (const step of list) {
      const heading = "#".repeat(Math.min(level, 6));
      if (step.type === "message") {
        const m = step.message;
        out.push("", `${heading} ${m.role} · ${m.timestamp}`);
        if (step.event) out.push("", `Event: ${KIND_EXPORT_LABEL[step.event]}`);
        if (m.agentLabel) out.push("", `Agent: ${m.agentLabel}`);
        if (m.model && m.role === "assistant") out.push("", `Model: ${m.model}`);
        if (m.thinking) {
          out.push("", details(`Thinking (${m.thinking.length.toLocaleString()} chars)`, m.thinking));
        }
        if (m.content) out.push("", m.content);
      } else if (step.type === "action") {
        out.push("", actionMarkdown(step.action, level));
        if (step.children?.length) {
          out.push(
            "",
            `${"#".repeat(Math.min(level + 1, 6))} Subagent session (${step.children.length} steps)`
          );
          renderSteps(step.children, level + 2);
        }
      } else {
        out.push("", `${heading} ${KIND_EXPORT_LABEL[step.kind]} ×${step.actions.length}`);
        if (step.agentLabel) out.push("", `Agent: ${step.agentLabel}`);
        for (const action of step.actions) out.push("", actionMarkdown(action, level + 1));
      }
    }
  };
  renderSteps(steps, 2);

  return out.join("\n") + "\n";
}

/** kind 的静态英文名，供导出时不需要依赖 UI 语言。 */
export const KIND_EXPORT_LABEL: Record<BehaviorKind, string> = {
  command: "Command",
  read: "Read",
  write: "Write",
  edit: "Edit",
  delete: "Delete",
  list: "List",
  search: "Search",
  web: "Web",
  media: "Media",
  skill: "Skill",
  subagent: "Subagent",
  task: "Task",
  plan: "Plan",
  goal: "Goal",
  todo: "Todo",
  memory: "Memory",
  workflow: "Workflow",
  agentctl: "Agent control",
  ask: "Ask",
  structured: "Structured output",
  mcp: "MCP",
  notebook: "Notebook",
  compaction: "Compaction",
  permission: "Permission",
  system: "System",
  error: "Error",
  unknown: "Tool",
};
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function preBlock(value: string, className = ""): string {
  return `<pre${className ? ` class="${className}"` : ""}>${escapeHtml(value)}</pre>`;
}

function actionHtml(action: TrajectoryAction, depth: number): string {
  const kind = escapeHtml(KIND_EXPORT_LABEL[action.info.kind]);
  const status = action.tool.status ? `<span class="status">${escapeHtml(action.tool.status)}</span>` : "";
  const agent = action.agentLabel ? `<span class="agent">${escapeHtml(action.agentLabel)}</span>` : "";
  const summary = action.info.summary ? `<p class="summary">${escapeHtml(action.info.summary)}</p>` : "";
  const input =
    Object.keys(action.tool.input).length > 0
      ? `<details><summary>Input</summary>${preBlock(JSON.stringify(action.tool.input, null, 2), "code")}</details>`
      : "";
  const output = action.tool.output
    ? `<details><summary>Output</summary>${preBlock(action.tool.output, "code")}</details>`
    : "";
  const error = action.tool.errorText
    ? `<details open><summary>Error</summary>${preBlock(action.tool.errorText, "code error-text")}</details>`
    : "";

  return `<article class="card action${action.tool.status === "error" ? " is-error" : ""}" style="--depth:${depth}">
  <div class="row"><span class="badge">${kind}</span><span class="name">${escapeHtml(action.info.label)}</span>${status}${agent}<time>${escapeHtml(action.timestamp)}</time></div>
  ${summary}${input}${error}${output}
</article>`;
}

function renderHtmlSteps(steps: readonly TrajectoryStep[], depth: number): string {
  const out: string[] = [];
  for (const step of steps) {
    if (step.type === "message") {
      const message = step.message;
      const event = step.event ? `<span class="badge">${escapeHtml(KIND_EXPORT_LABEL[step.event])}</span>` : "";
      const thinking = message.thinking
        ? `<details><summary>Thinking (${message.thinking.length.toLocaleString()} chars)</summary>${preBlock(message.thinking, "code")}</details>`
        : "";
      const agent = message.agentLabel ? `<span class="agent">${escapeHtml(message.agentLabel)}</span>` : "";
      out.push(`<article class="card message role-${escapeHtml(message.role)}" style="--depth:${depth}">
  <div class="row"><span class="badge">${escapeHtml(message.role)}</span>${event}${agent}<time>${escapeHtml(message.timestamp)}</time></div>
  ${message.content ? preBlock(message.content, "content") : ""}${thinking}
</article>`);
    } else if (step.type === "action") {
      out.push(actionHtml(step.action, depth));
      if (step.children?.length) {
        out.push(`<div class="nested">${renderHtmlSteps(step.children, depth + 1)}</div>`);
      }
    } else {
      const label = escapeHtml(KIND_EXPORT_LABEL[step.kind]);
      const agent = step.agentLabel ? `<span class="agent">${escapeHtml(step.agentLabel)}</span>` : "";
      out.push(`<section class="group" style="--depth:${depth}">
  <div class="row"><span class="badge">${label}</span><span class="name">×${step.actions.length}</span>${agent}</div>
  ${step.actions.map((action) => actionHtml(action, depth + 1)).join("\n")}
</section>`);
    }
  }
  return out.join("\n");
}

/** Self-contained HTML: no scripts, no external assets, opens straight from disk. */
export function buildTrajectoryHtml(steps: readonly TrajectoryStep[], meta: TrajectoryExportMeta): string {
  const title = escapeHtml(meta.title || meta.sessionId || "Trajectory");
  const exportedAt = meta.exportedAt ?? new Date().toISOString();
  const metaItems = [
    meta.tool ? `<span><b>Tool</b> ${escapeHtml(meta.tool)}</span>` : "",
    meta.sessionId ? `<span><b>Session</b> ${escapeHtml(meta.sessionId)}</span>` : "",
    meta.model ? `<span><b>Model</b> ${escapeHtml(meta.model)}</span>` : "",
    meta.directory ? `<span><b>Directory</b> ${escapeHtml(meta.directory)}</span>` : "",
    `<span><b>Exported</b> ${escapeHtml(exportedAt)}</span>`,
  ]
    .filter(Boolean)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>
:root{color-scheme:light dark;--bg:#0a0c10;--fg:#e8eaee;--muted:#a1a1aa;--surface:#111419;--surface-2:#161b22;--line:#262c35;--accent:#4f8cff;--danger:#f87171}
@media (prefers-color-scheme: light){:root{--bg:#f6f7f9;--fg:#1b1f24;--muted:#5f6b7a;--surface:#fff;--surface-2:#f1f3f6;--line:#d9dee5;--accent:#2f6fed;--danger:#b91c1c}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header,main,footer{max-width:960px;margin:0 auto;padding:0 24px}
header{padding-top:40px}
h1{margin:0 0 8px;font-size:24px}
.meta{display:flex;flex-wrap:wrap;gap:6px 18px;color:var(--muted);font-size:12px}
.meta b{color:var(--fg);font-weight:600;margin-right:4px}
main{padding-top:24px;padding-bottom:40px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:10px 0;margin-left:calc(var(--depth,0) * 14px)}
.card.is-error{border-color:color-mix(in oklab,var(--danger) 50%,var(--line))}
.row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px}
.badge{background:var(--surface-2);border:1px solid var(--line);border-radius:999px;padding:1px 8px;font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.name{font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.status,.agent{font-size:10px;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:1px 7px}
time{margin-left:auto;color:var(--muted);font-size:10px}
.summary{margin:8px 0 0;color:var(--muted);font-size:12px;word-break:break-word}
pre{margin:8px 0 0;padding:10px 12px;background:var(--surface-2);border:1px solid var(--line);border-radius:8px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
pre.error-text{color:var(--danger)}
pre.content{background:transparent;border:0;padding:6px 0 0;white-space:pre-wrap}
details{margin-top:8px;font-size:12px}
summary{cursor:pointer;color:var(--muted)}
.group{margin:18px 0 8px;margin-left:calc(var(--depth,0) * 14px)}
.group>.row{padding:4px 2px}
.nested{border-left:1px dashed var(--line);padding-left:10px;margin-left:calc(var(--depth,0) * 14px + 6px)}
footer{border-top:1px solid var(--line);padding-top:14px;padding-bottom:30px;color:var(--muted);font-size:11px}
</style>
</head>
<body>
<header>
  <h1>${title}</h1>
  <div class="meta">${metaItems}</div>
</header>
<main>
${renderHtmlSteps(steps, 0)}
</main>
<footer>Exported with Agent Viewer · ${escapeHtml(exportedAt)}</footer>
</body>
</html>
`;
}
