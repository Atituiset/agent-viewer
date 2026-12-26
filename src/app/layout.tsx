import type { Metadata, Viewport } from "next";
import "./globals.css";
import "highlight.js/styles/github-dark.css";

export const metadata: Metadata = {
  title: "Agent Viewer",
  description: "View Claude Code & OpenCode sessions",
};

export const viewport: Viewport = {
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full flex flex-col bg-[var(--background)] text-[var(--foreground)] font-sans">
        {/* Runs before paint so a saved theme never flashes the wrong palette. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              `(function(){try{var m=localStorage.getItem("agent-viewer-theme")||"system";var d=m==="system"?(window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):m;document.documentElement.dataset.theme=d;var meta=document.querySelector('meta[name="color-scheme"]');if(meta)meta.setAttribute("content",m==="system"?"light dark":m);}catch(e){}})();`,
          }}
        />
        {children}
      </body>
    </html>
  );
}
