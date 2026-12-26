"use client";

import { useMemo, useState } from "react";
import { useT } from "@/components/i18n";
import CopyButton from "./CopyButton";

interface Props {
  value: unknown;
  label: string;
  /** 原始文本；不传时用 JSON.stringify(value, null, 2)。 */
  raw?: string;
}

const MAX_ITEMS = 200;
const MAX_STRING = 400;
const PREVIEW_LIMIT = 20_000;

function Primitive({ value }: { value: unknown }) {
  if (value === null) return <span className="text-zinc-500">null</span>;
  if (typeof value === "string") {
    const text = value.length > MAX_STRING ? value.slice(0, MAX_STRING) + "…" : value;
    return <span className="text-emerald-300 whitespace-pre-wrap break-all">{JSON.stringify(text)}</span>;
  }
  if (typeof value === "number") return <span className="text-amber-300">{String(value)}</span>;
  if (typeof value === "boolean") return <span className="text-blue-300">{String(value)}</span>;
  if (value === undefined) return <span className="text-zinc-500">undefined</span>;
  return <span className="text-zinc-400">{String(value)}</span>;
}

function JsonNode({ name, value, depth }: { name?: string; value: unknown; depth: number }) {
  const [open, setOpen] = useState(depth < 2);
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === "object";

  if (!isArray && !isObject) {
    return (
      <div className="leading-5">
        {name !== undefined && <span className="text-zinc-500">{name}: </span>}
        <Primitive value={value} />
      </div>
    );
  }

  const entries: Array<[string, unknown]> = isArray
    ? value.map((v, i) => [String(i), v])
    : Object.entries(value as Record<string, unknown>);
  const shown = entries.slice(0, MAX_ITEMS);
  const summary = isArray ? `[${entries.length}]` : `{${entries.length}}`;

  return (
    <div className="leading-5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-left hover:text-zinc-200"
      >
        <span className="text-zinc-600">{open ? "▾" : "▸"}</span>
        {name !== undefined && <span className="text-zinc-500"> {name}:</span>}
        <span className="text-zinc-600"> {summary}</span>
      </button>
      {open && (
        <div className="ml-4 border-l border-zinc-800/80 pl-2">
          {shown.map(([key, child]) => (
            <JsonNode key={key} name={isArray ? `[${key}]` : key} value={child} depth={depth + 1} />
          ))}
          {entries.length > shown.length && (
            <div className="text-zinc-600">… {entries.length - shown.length} more</div>
          )}
        </div>
      )}
    </div>
  );
}

/** JSON 块：默认树状预览，可切回原始文本，复制整段 JSON。 */
export default function JsonBlock({ value, label, raw }: Props) {
  const t = useT();
  const rawText = useMemo(() => raw ?? JSON.stringify(value, null, 2), [raw, value]);
  const [mode, setMode] = useState<"preview" | "raw">(rawText.length > PREVIEW_LIMIT ? "raw" : "preview");

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-[10px] uppercase tracking-wider text-zinc-600">{label}</div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode((m) => (m === "preview" ? "raw" : "preview"))}
            className="text-[10px] text-zinc-500 hover:text-zinc-200"
          >
            {mode === "preview" ? t("json.raw") : t("json.preview")}
          </button>
          <CopyButton text={rawText} />
        </div>
      </div>
      {mode === "preview" ? (
        <div className="font-mono text-xs text-zinc-300 max-h-96 overflow-auto scrollbar-thin">
          <JsonNode value={value} depth={0} />
        </div>
      ) : (
        <pre className="text-xs text-zinc-400 whitespace-pre-wrap break-all font-mono max-h-96 overflow-y-auto scrollbar-thin">
          {rawText}
        </pre>
      )}
    </div>
  );
}