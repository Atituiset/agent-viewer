import type { ToolSession } from "./types";

/** 没有 project/directory 的会话归到这个分组（与 SessionList/Sidebar 共用）。 */
export const OTHER_PROJECT = "__other__";

/** 会话所属的项目目录 key；没有则归入 Other。 */
export function sessionProject(session: ToolSession): string {
  return session.project || session.directory || OTHER_PROJECT;
}

/** 展示用路径：把 /home/<user> 缩成 ~；Other 分组由调用方翻译。 */
export function displayProjectPath(project: string): string {
  return project === OTHER_PROJECT ? "" : project.replace(/^\/home\/[^/]+/, "~");
}

/** 会话 id 太长时截断显示，完整值放 title。 */
export function shortSessionId(id: string, max = 22): string {
  return id.length > max ? id.slice(0, max) + "…" : id;
}

export function sessionDisplayTitle(session: ToolSession): string {
  return session.generatedTitle || session.title || "Untitled";
}

/** 一键复制用的会话元信息（纯文本，一行一个字段）。 */
export function sessionMetaText(session: ToolSession, toolName?: string): string {
  return [
    `title: ${session.title || "Untitled"}`,
    session.generatedTitle ? `generated title: ${session.generatedTitle}` : "",
    session.summary ? `summary: ${session.summary}` : "",
    `id: ${session.id}`,
    `project: ${session.project || session.directory || ""}`,
    `created: ${session.createdAt}`,
    `messages: ${session.messageCount}`,
    session.model ? `model: ${session.model}` : "",
    toolName ? `tool: ${toolName}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}