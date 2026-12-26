// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { cycleThemeMode, setThemeMode } from "./theme";

beforeEach(() => {
  document.head.innerHTML = '<meta name="color-scheme" content="light dark">';
  localStorage.clear();
  setThemeMode("system");
});

describe("theme", () => {
  it("persists the mode and applies the resolved palette", () => {
    setThemeMode("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("light");
    expect(localStorage.getItem("agent-viewer-theme")).toBe("light");
  });

  it("returns to system by removing the stored override", () => {
    setThemeMode("dark");
    expect(localStorage.getItem("agent-viewer-theme")).toBe("dark");
    setThemeMode("system");
    expect(localStorage.getItem("agent-viewer-theme")).toBeNull();
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("light dark");
  });

  it("cycles system → light → dark → system", () => {
    expect(cycleThemeMode()).toBe("light");
    expect(cycleThemeMode()).toBe("dark");
    expect(cycleThemeMode()).toBe("system");
  });
});