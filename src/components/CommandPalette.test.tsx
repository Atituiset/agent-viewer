// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CommandPalette, { type CommandPaletteItem } from "./CommandPalette";
import { setLocale } from "@/components/i18n";

beforeEach(() => setLocale("en"));

describe("CommandPalette", () => {
  const items: CommandPaletteItem[] = [
    { id: "a", label: "Action A", group: "Actions", run: vi.fn() },
    { id: "b", label: "Machine B", hint: "host", group: "Machines", run: vi.fn() },
  ];

  it("filters by query and runs the active item on Enter", async () => {
    const runB = vi.fn();
    render(
      <CommandPalette
        items={[...items.slice(0, 1), { ...items[1], run: runB }]}
        onClose={vi.fn()}
      />
    );
    await userEvent.type(screen.getByRole("combobox"), "machine");
    expect(screen.queryByText("Action A")).not.toBeInTheDocument();
    expect(screen.getByText("Machine B")).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(runB).toHaveBeenCalledOnce();
  });

  it("closes on Escape", async () => {
    const onClose = vi.fn();
    render(<CommandPalette items={items} onClose={onClose} />);
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});