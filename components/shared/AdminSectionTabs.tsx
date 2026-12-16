import type { ReactNode } from "react";

export interface AdminSectionTab<Id extends string> {
  id: Id;
  label: string;
  icon: ReactNode;
  badge?: ReactNode;
}

interface AdminSectionTabsProps<Id extends string> {
  ariaLabel: string;
  tabs: readonly AdminSectionTab<Id>[];
  activeId: Id;
  onSelect: (id: Id) => void;
}

export function AdminSectionTabs<Id extends string>({
  ariaLabel,
  tabs,
  activeId,
  onSelect,
}: AdminSectionTabsProps<Id>) {
  return (
    <nav
      role="tablist"
      aria-label={ariaLabel}
      className="flex w-full min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto rounded-[6px] border border-[#E2E8F0] bg-[#F1F5F9] p-1.5"
    >
      {tabs.map((tab) => {
        const isActive = activeId === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            data-button-style="preserve"
            aria-selected={isActive}
            onClick={() => onSelect(tab.id)}
            className={`flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 py-2 text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
              isActive
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:bg-white/80 hover:text-[#1E293B]"
            }`}
          >
            <span className={`shrink-0 ${isActive ? "text-white" : "text-[#64748B]"}`}>
              {tab.icon}
            </span>
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                  isActive ? "bg-white/20 text-white" : "bg-[#F1F5F9] text-[#64748B]"
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
