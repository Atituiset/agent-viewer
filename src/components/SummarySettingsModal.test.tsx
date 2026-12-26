// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SummarySettingsModal from "./SummarySettingsModal";
import { setLocale } from "@/components/i18n";
import type { SummarySettings } from "@/lib/types";

const settings: SummarySettings = {
  enabled: false,
  baseUrl: "http://127.0.0.1:11434/v1",
  model: "local-model",
  hasApiKey: false,
  allowExternal: false,
};

beforeEach(() => setLocale("en"));

describe("SummarySettingsModal", () => {
  it("saves local model settings without inventing an API key update", async () => {
    const onSave = vi.fn();
    render(<SummarySettingsModal settings={settings} onSave={onSave} onClose={vi.fn()} />);

    await userEvent.click(screen.getByLabelText("Generate a summary when a session opens"));
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(onSave).toHaveBeenCalledWith({
      enabled: true,
      baseUrl: settings.baseUrl,
      model: settings.model,
      allowExternal: false,
      apiKey: undefined,
    });
  });

  it("validates only after submission and focuses the missing model", async () => {
    const onSave = vi.fn();
    render(<SummarySettingsModal settings={{ ...settings, model: "" }} onSave={onSave} onClose={vi.fn()} />);
    const model = screen.getByLabelText("Model");
    expect(model).toHaveAttribute("aria-invalid", "false");

    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an endpoint and model");
    expect(model).toHaveFocus();
    expect(model).toHaveAttribute("aria-invalid", "true");
  });

  it("requires an explicit external-content choice and can clear a saved key", async () => {
    const onSave = vi.fn();
    render(
      <SummarySettingsModal
        settings={{ ...settings, baseUrl: "https://api.example.com/v1", hasApiKey: true }}
        onSave={onSave}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(/Conversation excerpts will leave this machine/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Allow sending session excerpts to this external endpoint"));
    await userEvent.click(screen.getByRole("button", { name: "Clear saved key" }));
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ allowExternal: true, apiKey: "" }));
  });
});
