import React from "react";

export function PortalLoadingSkeleton() {
  return (
    <div className="flex min-h-screen bg-[#EEF1F5]">
      {/* Sidebar Placeholder */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-[#123B5A] flex-col border-r border-[#16466C]">
        <div className="h-16 px-5 border-b border-[#16466C] bg-[#0D2B42] flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#F5A000]/80 animate-pulse" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3 w-28 rounded bg-white/20 animate-pulse" />
            <div className="h-2 w-20 rounded bg-white/10 animate-pulse" />
          </div>
        </div>
        <div className="p-2.5 mx-3 my-2.5 rounded-lg bg-[#16466C]/40 border border-[#16466C] flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-white/15 animate-pulse shrink-0" />
          <div className="space-y-1.5 flex-1">
            <div className="h-2.5 w-24 rounded bg-white/20 animate-pulse" />
            <div className="h-2 w-32 rounded bg-white/10 animate-pulse" />
          </div>
        </div>
        <div className="px-3 py-3 space-y-2 flex-1">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-8 rounded-lg bg-white/10 animate-pulse"
            />
          ))}
        </div>
      </aside>

      {/* Main Content Placeholder */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 md:px-6 bg-white border-b border-[#E2E8F0] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#123B5A]/15 animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-40 rounded bg-slate-200 animate-pulse" />
              <div className="h-2.5 w-28 rounded bg-slate-100 animate-pulse" />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-slate-100 animate-pulse" />
            <div className="w-8 h-8 rounded-full bg-slate-200 animate-pulse" />
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8">
          <div className="max-w-7xl w-full mx-auto space-y-6">
            <div className="flex items-center justify-between">
              <div className="space-y-2">
                <div className="h-7 w-56 rounded-lg bg-slate-200 animate-pulse" />
                <div className="h-3.5 w-72 rounded bg-slate-200/70 animate-pulse" />
              </div>
              <div className="h-9 w-36 rounded-md bg-slate-200 animate-pulse hidden sm:block" />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-28 rounded-xl bg-white border border-[#E2E8F0] p-4 space-y-3"
                >
                  <div className="h-3 w-20 rounded bg-slate-200 animate-pulse" />
                  <div className="h-7 w-14 rounded bg-slate-200 animate-pulse" />
                  <div className="h-2.5 w-24 rounded bg-slate-100 animate-pulse" />
                </div>
              ))}
            </div>

            <div className="h-64 rounded-xl bg-white border border-[#E2E8F0] p-6 space-y-4">
              <div className="h-5 w-64 rounded bg-slate-200 animate-pulse" />
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-32 rounded-xl bg-slate-50 border border-[#E2E8F0] animate-pulse"
                  />
                ))}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
