"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/components/i18n";

export interface CommandPaletteItem {
  id: string;
  label: string;
  hint?: string;
  icon?: string;
  group: string;
  keywords?: string;
  run: () => void;
}

interface Props {
  items: CommandPaletteItem[];
  onClose: () => void;
}

/** Cmd/Ctrl+K palette. Native <dialog> keeps focus, Esc and light dismiss. */
export default function CommandPalette({ items, onClose }: Props) {
  const t = useT();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const handleClose = () => onClose();
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      [item.label, item.hint, item.group, item.keywords].filter(Boolean).join(" ").toLowerCase().includes(q)
    );
  }, [items, query]);

  const groups = useMemo(() => {
    const map = new Map<string, { item: CommandPaletteItem; index: number }[]>();
    filtered.forEach((item, index) => {
      const list = map.get(item.group);
      if (list) list.push({ item, index });
      else map.set(item.group, [{ item, index }]);
    });
    return [...map.entries()];
  }, [filtered]);

  const activeIndex = filtered.length === 0 ? -1 : Math.min(active, filtered.length - 1);

  useEffect(() => {
    if (activeIndex < 0) return;
    const node = document.getElementById(`palette-item-${activeIndex}`);
    if (node && typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const choose = (item: CommandPaletteItem | undefined) => {
    if (!item) return;
    item.run();
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="palette-title"
      className="m-auto w-[min(38rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line-strong bg-surface p-0 text-fg shadow-2xl"
    >
      <h2 id="palette-title" className="sr-only">
        {t("palette.title")}
      </h2>
      <div className="border-b border-line px-4 py-3">
        <input
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive(Math.min(filtered.length - 1, activeIndex + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive(Math.max(0, activeIndex - 1));
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(filtered[activeIndex]);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={activeIndex >= 0 ? `palette-item-${activeIndex}` : undefined}
          placeholder={t("palette.placeholder")}
          aria-label={t("palette.placeholder")}
          className="w-full bg-transparent text-sm text-fg placeholder:text-fg-subtle focus:outline-none"
        />
      </div>

      <div id="palette-list" role="listbox" className="max-h-80 overflow-y-auto scrollbar-thin py-2">
        {filtered.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-fg-subtle">{t("palette.empty")}</div>
        ) : (
          groups.map(([group, entries]) => (
            <div key={group}>
              <div className="px-4 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                {group}
              </div>
              {entries.map(({ item, index }) => (
                <button
                  key={item.id}
                  id={`palette-item-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${
                    index === activeIndex ? "bg-[var(--accent-soft)] text-fg" : "text-fg-muted hover:bg-surface-2"
                  }`}
                >
                  <span className="w-4 flex-shrink-0 text-center text-xs text-fg-subtle">{item.icon ?? "·"}</span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="min-w-0 max-w-[45%] truncate text-[11px] text-fg-subtle">{item.hint}</span>}
                </button>
              ))}
            </div>
          ))
        )}
      </div>

      <div className="border-t border-line px-4 py-2 text-[10px] text-fg-subtle">{t("palette.hint")}</div>
    </dialog>
  );
}