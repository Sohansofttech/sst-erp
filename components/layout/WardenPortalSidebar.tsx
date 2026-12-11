"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  CalendarCheck,
  ClipboardList,
  DoorOpen,
  LayoutDashboard,
  LogOut,
  Settings2,
  Wrench,
  X,
} from "lucide-react";
import { ChangePasswordModal } from "@/components/shared/ChangePasswordModal";
import { cn } from "@/lib/utils";

type WardenSidebarProps = {
  isOpen: boolean;
  onClose: () => void;
  user?: { fullName: string; email: string; role: string } | null;
};

const wardenNavigation = [
  { label: "Dashboard", href: "/admin/hostel", icon: LayoutDashboard },
  { label: "Buildings & Rooms", href: "/admin/hostel/blocks", icon: Building2 },
  { label: "Attendance", href: "/admin/hostel/attendance", icon: CalendarCheck },
  { label: "Student In/Out", href: "/admin/hostel/inout", icon: DoorOpen },
  { label: "Leave & Outpass", href: "/admin/hostel/leave", icon: ClipboardList },
  { label: "Maintenance Requests", href: "/admin/hostel/maintenance", icon: Wrench },
] as const;

export function WardenPortalSidebar({ isOpen, onClose, user }: WardenSidebarProps) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const router = useRouter();
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const displayName = user?.fullName || "Hostel Warden";
  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  const isActive = (href: string) => {
    const [itemPath, itemQuery] = href.split("?");
    if (itemPath === "/admin/hostel" && !itemQuery) {
      if (pathname !== itemPath) return false;
      const tab = (searchParams?.get("tab") || "").toLowerCase();
      return !tab || tab === "overview";
    }
    if (pathname !== itemPath && !pathname.startsWith(itemPath + "/")) return false;
    if (!itemQuery) return true;
    const expected = new URLSearchParams(itemQuery);
    return [...expected.entries()].every(([key, value]) => searchParams?.get(key) === value);
  };

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/me", { method: "POST", credentials: "include" });
    } finally {
      router.replace("/login");
    }
  };

  return (
    <>
      {isOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-[#071A2C]/65 backdrop-blur-xs lg:hidden"
        />
      )}
      <aside
        aria-label="Warden Portal navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-[var(--admin-sidebar-bg,#123B5A)] text-[var(--admin-sidebar-text,#FFFFFF)] shadow-xl transition-transform duration-300 lg:static lg:h-full lg:shrink-0 lg:translate-x-0",
          isOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 bg-black/20 px-4">
          <div className="min-w-0">
            <span className="block truncate text-sm font-bold">Warden Portal</span>
            <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9FB2C9]">
              Hostel Management
            </span>
          </div>
          <button
            type="button"
            aria-label="Close sidebar"
            onClick={onClose}
            className="rounded-md p-1 text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <section
          aria-label="My Profile"
          className="mx-3 mt-4 flex shrink-0 items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] p-3"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--admin-accent,#F5A000)] text-xs font-bold text-[var(--admin-primary-btn-text,#FFFFFF)]">
            {initials || "W"}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold">{displayName}</span>
            <span className="block truncate text-[11px] text-[#AFC0D4]">{user?.email || ""}</span>
            <span className="block truncate text-[10px] uppercase tracking-wide text-[#8FA5C0]">
              Hostel Warden
            </span>
          </span>
        </section>

        <nav
          aria-label="Warden modules"
          className="sst-sidebar-nav flex-1 space-y-5 overflow-y-auto px-3 py-5"
        >
          <section aria-label="Hostel Management">
            <h2 className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#8FA5C0]">
              Hostel Management
            </h2>
            <div className="space-y-1">
              {wardenNavigation.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={onClose}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-active-nav,#F5A000)]",
                      active
                        ? "bg-[var(--admin-active-nav,#F5A000)] text-[var(--admin-active-nav-text,#FFFFFF)] shadow-xs"
                        : "text-[#E1E9F2] hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </section>
        </nav>

        <div className="sst-sidebar-nav shrink-0 border-t border-white/10 p-3">
          <button
            type="button"
            onClick={() => setIsPasswordModalOpen(true)}
            className="mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-semibold text-[#E1E9F2] hover:bg-white/10 hover:text-white"
          >
            <Settings2 className="h-4 w-4" /> Security &amp; Password
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-semibold text-white/75 hover:bg-red-500/10 hover:text-red-200"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>
      </aside>
      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
    </>
  );
}
