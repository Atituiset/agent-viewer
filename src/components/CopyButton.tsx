"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/i18n";

interface Props {
  text: string;
  className?: string;
  title?: string;
}

async function writeClipboard(text: string): Promise<void> {
  try {
    await window.api?.clipboard?.writeText(text);
    return;
  } catch {}
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {}
  // 最后兜底：file:// + 老 Electron 下 navigator.clipboard 可能不可用。
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

/** 卡片/JSON 块共用的复制按钮，点击后短暂显示「已复制」。 */
export default function CopyButton({ text, className = "", title }: Props) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await writeClipboard(text);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? t("copy.copy")}
      aria-label={title ?? t("copy.copy")}
      className={`flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
        copied
          ? "border-green-800/60 bg-green-900/20 text-green-400"
          : "border-zinc-800 text-zinc-500 hover:text-zinc-200 hover:border-zinc-600"
      } ${className}`}
    >
      {copied ? t("copy.copied") : t("copy.copy")}
    </button>
  );
}