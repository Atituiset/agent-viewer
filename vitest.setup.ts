import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// electron 44 在首次 require 时懒下载平台二进制；单测只需要 safeStorage 的 API
// 形状，不应该为了跑 parser/registry 测试去下载 100MB+ 的 Electron。
vi.mock("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.from(""),
    decryptString: () => "",
  },
}));

// vitest 的 globals:false 模式下 RTL 不会自动卸载组件，手动接上。
afterEach(() => cleanup());

// jsdom 30 still ships <dialog> without showModal()/close(), and no Esc
// behavior. Modal components rely on the native API, so provide the minimal
// browser contract the tests assert against.
if (typeof window !== "undefined" && typeof HTMLDialogElement !== "undefined") {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.show = function show() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close(returnValue?: string) {
      if (returnValue !== undefined) this.returnValue = returnValue;
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const dialog = document.querySelector("dialog[open]");
    if (!dialog) return;
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    if (!cancel.defaultPrevented) (dialog as HTMLDialogElement).close();
  });
}
