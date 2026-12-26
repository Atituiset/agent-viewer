"use client";

import { useSyncExternalStore } from "react";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export interface ThemeSnapshot {
  mode: ThemeMode;
  resolved: ResolvedTheme;
}

const STORAGE_KEY = "agent-viewer-theme";
const SERVER_SNAPSHOT: ThemeSnapshot = { mode: "system", resolved: "dark" };
const listeners = new Set<() => void>();

let snapshot: ThemeSnapshot = SERVER_SNAPSHOT;

function mediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia("(prefers-color-scheme: light)");
}

function resolve(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") return mediaQuery()?.matches ? "light" : "dark";
  return mode;
}

function readMode(): ThemeMode {
  if (typeof localStorage === "undefined") return "system";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
  } catch {
    return "system";
  }
}

function apply(next: ThemeSnapshot) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = next.resolved;
  // The meta hint drives the CSS `color-scheme`; `light dark` means "follow
  // the OS", while an explicit value pins the manual override.
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", next.mode === "system" ? "light dark" : next.mode);
}

function refresh() {
  const mode = readMode();
  snapshot = { mode, resolved: resolve(mode) };
  apply(snapshot);
}

function notify() {
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  refresh();
  mediaQuery()?.addEventListener("change", () => {
    if (snapshot.mode !== "system") return;
    refresh();
    notify();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    refresh();
    notify();
  });
}

export function getThemeSnapshot(): ThemeSnapshot {
  return snapshot;
}

export function setThemeMode(mode: ThemeMode) {
  try {
    if (mode === "system") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, mode);
  } catch {}
  refresh();
  notify();
}

export function cycleThemeMode(): ThemeMode {
  const order: ThemeMode[] = ["system", "light", "dark"];
  const next = order[(order.indexOf(snapshot.mode) + 1) % order.length];
  setThemeMode(next);
  return next;
}

export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): ThemeSnapshot {
  return useSyncExternalStore(subscribeTheme, getThemeSnapshot, () => SERVER_SNAPSHOT);
}