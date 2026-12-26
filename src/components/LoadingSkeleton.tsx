"use client";

import { useT } from "@/components/i18n";

export type LoadingVariant = "cards" | "sessions" | "conversation";

function CardsSkeleton() {
  return (
    <div className="h-full overflow-y-auto scrollbar-thin p-8">
      <div className="mx-auto max-w-5xl animate-pulse">
        <div className="h-7 w-40 rounded bg-surface-2" />
        <div className="mt-3 h-4 w-72 rounded bg-surface-2/70" />
        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-28 rounded-xl border border-line bg-surface" />
          ))}
        </div>
      </div>
    </div>
  );
}

function SessionsSkeleton() {
  return (
    <div className="h-full overflow-y-auto scrollbar-thin p-8">
      <div className="mx-auto max-w-5xl animate-pulse">
        <div className="h-7 w-56 rounded bg-surface-2" />
        <div className="mt-3 h-4 w-32 rounded bg-surface-2/70" />
        <div className="mt-6 h-10 w-full rounded-lg bg-surface-2/70" />
        <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-24 rounded-xl border border-line bg-surface p-4">
              <div className="h-3 w-2/3 rounded bg-surface-2" />
              <div className="mt-3 h-2 w-1/2 rounded bg-surface-2/70" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ConversationSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <div className="flex-shrink-0 border-b border-[var(--sidebar-border)] bg-surface/70 px-6 py-3.5">
        <div className="animate-pulse">
          <div className="flex items-center gap-3">
            <div className="h-4 w-4 rounded bg-surface-2" />
            <div className="h-4 w-48 rounded bg-surface-2" />
            <div className="h-3 w-24 rounded bg-surface-2/70" />
          </div>
          <div className="mt-2 flex gap-3">
            <div className="h-3 w-40 rounded bg-surface-2/70" />
            <div className="h-3 w-32 rounded bg-surface-2/70" />
            <div className="h-3 w-24 rounded bg-surface-2/70" />
          </div>
        </div>
      </div>

      <div className="flex-shrink-0 border-b border-[var(--sidebar-border)] px-6 py-2">
        <div className="mx-auto h-9 max-w-5xl animate-pulse rounded-lg bg-surface-2/70" />
      </div>

      <div className="flex-1 overflow-hidden px-6 py-6">
        <div className="mx-auto max-w-5xl animate-pulse space-y-4">
          {[72, 58, 80, 64].map((width, index) => (
            <div key={index} className="flex gap-3">
              <div className="mt-2 h-2 w-2 flex-shrink-0 rounded-full bg-surface-2" />
              <div className="flex-1 space-y-2 rounded-lg border border-line bg-surface p-3">
                <div className="h-3 rounded bg-surface-2" style={{ width: `${width}%` }} />
                <div className="h-3 rounded bg-surface-2/70" style={{ width: `${width * 0.8}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Shape-matched placeholder; the variant follows the view being loaded. */
export default function LoadingSkeleton({ variant = "cards" }: { variant?: LoadingVariant }) {
  const t = useT();

  return (
    <div className="h-full overflow-hidden" role="status" aria-busy="true">
      <span className="sr-only">{t("nav.loading")}</span>
      {variant === "conversation" ? (
        <ConversationSkeleton />
      ) : variant === "sessions" ? (
        <SessionsSkeleton />
      ) : (
        <CardsSkeleton />
      )}
    </div>
  );
}