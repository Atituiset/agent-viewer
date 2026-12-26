"use client";

import { useEffect, useRef, useState } from "react";

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  clearLabel: string;
  ariaLabel?: string;
  trailing?: React.ReactNode;
  className?: string;
}

/**
 * Shared search input. Ctrl/Cmd+F or "/" focuses it from anywhere; Esc clears
 * and blurs. Only one instance is mounted at a time (one view per screen), so a
 * single window listener is enough.
 */
export default function SearchField({
  value,
  onChange,
  placeholder,
  clearLabel,
  ariaLabel,
  trailing,
  className = "",
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Don't steal shortcuts while a modal owns the interaction.
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      const editable =
        !!target &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      if (event.key === "/" && !editable) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`relative ${className}`}>
      <svg
        className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-subtle"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
      </svg>
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onChange("");
            event.currentTarget.blur();
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="w-full rounded-lg border border-line bg-surface pl-10 pr-10 py-2.5 text-sm text-fg placeholder:text-fg-subtle focus:border-blue-500/60 focus:outline-none focus:ring-1 focus:ring-blue-500/20"
      />
      <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
        {value ? (
          <>
            {trailing}
            <button
              type="button"
              onClick={() => {
                onChange("");
                inputRef.current?.focus();
              }}
              className="text-fg-subtle hover:text-fg text-xs"
              aria-label={clearLabel}
              title={clearLabel}
            >
              ✕
            </button>
          </>
        ) : (
          !focused && (
            <kbd className="pointer-events-none rounded border border-line px-1.5 py-0.5 text-[10px] text-fg-subtle">
              /
            </kbd>
          )
        )}
      </div>
    </div>
  );
}