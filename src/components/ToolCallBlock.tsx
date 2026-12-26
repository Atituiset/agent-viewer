"use client";

import { useMemo } from "react";
import type { ToolCall } from "@/lib/types";
import { useT } from "@/components/i18n";
import CopyButton from "./CopyButton";
import JsonBlock from "./JsonBlock";

interface Props {
  tool: ToolCall;
}

/**
 * 结局徽章。source 没报告结局时 tool.status 为 undefined，此时不渲染徽章——
 * 「未报告」和「成功」是两件事，补一个默认值等于凭空造成功率。
 */
export function ToolStatusBadge({ tool }: Props) {
  const t = useT();
  if (!tool.status) return null;
  const color =
    tool.status === "success"
      ? "text-green-500"
      : tool.status === "error"
      ? "text-red-500"
      : tool.status === "cancelled"
      ? "text-zinc-500"
      : "text-yellow-500";
  const isDerived = tool.verdictMethod === "derived";
  return (
    <span
      className={`flex items-center gap-1 text-[10px] ${color}`}
      title={
        isDerived
          ? t("tool.statusDerivedHint")
          : tool.status === "cancelled"
          ? t("tool.statusCancelledHint")
          : undefined
      }
    >
      {isDerived && <span className="text-zinc-600">~</span>}
      {t(`tool.status.${tool.status}`)}
    </span>
  );
}

/** output 是 JSON 时给树状预览，否则按普通文本展示。 */
function tryParseJson(text: string): { value: unknown } | null {
  const t = text.trim();
  if (!t || (!t.startsWith("{") && !t.startsWith("["))) return null;
  try {
    return { value: JSON.parse(t) };
  } catch {
    return null;
  }
}

/** 工具的输入/错误/输出详情，轨迹视图内统一使用。 */
export function ToolCallDetails({ tool }: Props) {
  const t = useT();
  const inputJson = useMemo(
    () => (tool.input && Object.keys(tool.input).length > 0 ? JSON.stringify(tool.input, null, 2) : ""),
    [tool.input]
  );
  const outputJson = useMemo(() => (tool.output ? tryParseJson(tool.output) : null), [tool.output]);

  return (
    <>
      {inputJson && (
        <div className="border-t border-zinc-800 px-4 py-2.5">
          <JsonBlock label={t("tool.input")} value={tool.input} raw={inputJson} />
        </div>
      )}

      {/* 源报告的错误原文：比 output 顶部那几行结论更可信，也更短。
          只有 error 才显示——成功的调用没有"错误原文"可言。 */}
      {tool.errorText && (
        <div className="border-t border-zinc-800 px-4 py-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-600">{t("tool.errorText")}</div>
            <CopyButton text={tool.errorText} />
          </div>
          <pre className="text-xs text-red-400/90 whitespace-pre-wrap break-all font-mono max-h-32 overflow-y-auto scrollbar-thin">
            {tool.errorText.length > 2000
              ? tool.errorText.slice(0, 2000) + "\n" + t("tool.truncated")
              : tool.errorText}
          </pre>
        </div>
      )}

      {tool.output && (
        <div className="border-t border-zinc-800 px-4 py-2.5">
          {outputJson ? (
            <JsonBlock label={t("tool.output")} value={outputJson.value} raw={tool.output} />
          ) : (
            <>
              <div className="flex items-center justify-between mb-1.5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-600">{t("tool.output")}</div>
                <CopyButton text={tool.output} />
              </div>
              <pre className="text-xs text-zinc-400 whitespace-pre-wrap break-all font-mono max-h-96 overflow-y-auto scrollbar-thin">
                {tool.output.length > 8000
                  ? tool.output.slice(0, 8000) + "\n" + t("tool.truncated")
                  : tool.output}
              </pre>
            </>
          )}
        </div>
      )}
    </>
  );
}

