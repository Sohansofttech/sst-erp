
"use client";

import { useState, useSyncExternalStore, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import {
  Activity,
  Building2,
  ChevronDown,
  CircleHelp,
  CreditCard,
  LayoutDashboard,
  Menu,
  Palette,
  Settings2,
  ShieldCheck,
  Users,
  X,
  Globe2,
  KeyRound,
  Megaphone,
  Archive,
  Building,
  Boxes,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  isSuperAdminNavigationItemActive,
  superAdminNavigation,
} from "@/components/super-admin/navigation-items";
import { LogoutButton } from "@/components/super-admin/logout-button";
import { SupportNotificationBell } from "@/components/super-admin/support-notification-bell";
import { useSuperAdminPopup } from "@/components/super-admin/use-super-admin-popup";
import {
  buildDashboardHref,
  readPersistedDashboardFilters,
} from "@/components/super-admin/dashboard-cache";

const navigationIcons: Record<string, LucideIcon> = {
  "/super-admin": LayoutDashboard,
  "/super-admin/institutions": Building2,
  "/super-admin/onboarding": Building,
  "/subscriptions": CreditCard,
  "/super-admin/modules": Boxes,
  "/super-admin/branding": Palette,
  "/super-admin/domains": Globe2,
  "/super-admin/usage": Activity,
  "/super-admin/platform-users": Users,
  "/super-admin/support": CircleHelp,
  "/super-admin/support-access": KeyRound,
  "/super-admin/notifications": Megaphone,
  "/super-admin/security": ShieldCheck,
  "/super-admin/audit-logs": ShieldCheck,
  "/super-admin/deletion": Archive,
  "/super-admin/settings": Settings2,
};
const navigationGroups = [
  "Platform overview",
  "Subscriptions & configuration",
  "Platform operations",
  "Security & governance",
] as const;
const subscribeToHydration = () => () => {};
const getClientHydrationSnapshot = () => true;
const getServerHydrationSnapshot = () => false;

export function SuperAdminShell({
  children,
  userEmail,
  developmentMode = false,
}: {
  children: React.ReactNode;
  userEmail: string;
  developmentMode?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useSuperAdminPopup<HTMLDivElement>("super-admin-profile", profileOpen, () => setProfileOpen(false));
  const mobileNavigationRef = useSuperAdminPopup<HTMLElement>("super-admin-mobile-navigation", menuOpen, () => setMenuOpen(false));

  const pathname = usePathname();
  const isHydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot,
  );
  const router = useRouter();
  const hydratedPathname = isHydrated ? pathname : null;

  const activeItem = pathname === "/super-admin/account-settings"
    ? { label: "Account Settings", href: "/super-admin/account-settings", section: "account-settings" }
    : superAdminNavigation.find(
      (item) =>
        !("showInSidebar" in item && item.showInSidebar === false) &&
        hydratedPathname !== null && isSuperAdminNavigationItemActive(hydratedPathname, item.href)
    ) ?? superAdminNavigation[0];

  function navigateToDashboard(event: MouseEvent<HTMLAnchorElement>) {
    setMenuOpen(false);

    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    const targetHref = buildDashboardHref(readPersistedDashboardFilters());

    if (targetHref === "/super-admin") return;

    event.preventDefault();
    router.push(targetHref);
  }

  function closeMobileMenu() {
    setMenuOpen(false);
  }

  return (
    <div
      className={`super-admin ${
        sidebarCollapsed ? "sa-sidebar-collapsed" : ""
      }`}
    >
      {menuOpen && (
        <button
          aria-label="Close navigation"
          className="sa-backdrop"
          onClick={closeMobileMenu}
        />
      )}

      <aside
        ref={mobileNavigationRef}
        className={`sa-sidebar ${
          menuOpen ? "sa-sidebar-open" : ""
        }`}
        aria-label="Super Admin navigation"
      >
        <div className="sa-brand">
          <div className="sa-brand-mark">
            <Image
              src="/sohan_logo.png"
              alt="Sohan Soft Tech logo"
              width={38}
              height={38}
              priority
            />
          </div>

          <div>
            <div className="sa-brand-title">Sohan Soft Tech</div>
            <div className="sa-brand-caption">
              SST-ERP Platform Console
            </div>
          </div>
        </div>

        <nav className="sa-nav">
          {navigationGroups.map((group) => (
            <section className="sa-nav-group" aria-label={group} key={group}>
              <div className="sa-nav-label">{group}</div>
              {superAdminNavigation
                .filter((item) => "group" in item && item.group === group && !("showInSidebar" in item && item.showInSidebar === false))
                .map(({ label, href }) => {
              const Icon = navigationIcons[href] ?? LayoutDashboard;
              const isActive = hydratedPathname !== null && isSuperAdminNavigationItemActive(hydratedPathname, href);
              const opensNewTab = href === "/subscriptions";

              return (
                <Link
                  key={href}
                  href={href}
                  target={opensNewTab ? "_blank" : undefined}
                  rel={opensNewTab ? "noopener noreferrer" : undefined}
                  prefetch={false}
                  aria-current={isActive ? "page" : undefined}
                  className={`sa-nav-item ${
                    isActive ? "sa-nav-item-active" : ""
                  }`}
                  onClick={
                    opensNewTab
                      ? closeMobileMenu
                      : href === "/super-admin"
                      ? navigateToDashboard
                      : closeMobileMenu
                  }
                  title={sidebarCollapsed ? label : undefined}
                >
                  <Icon size={17} strokeWidth={1.8} />
                  <span className="sa-nav-text">{label}</span>
                </Link>
              );
                })}
            </section>
          ))}
        </nav>

        <div className="sa-sidebar-footer">
          <span>
            Sohan Soft Tech · SST-ERP Platform ·{" "}
            {developmentMode ? "Development" : "Production"}
          </span>

          <button
            type="button"
            className="sa-collapse-button"
            onClick={() =>
              setSidebarCollapsed((collapsed) => !collapsed)
            }
            aria-label={
              sidebarCollapsed
                ? "Expand navigation"
                : "Collapse navigation"
            }
            title={
              sidebarCollapsed
                ? "Expand navigation"
                : "Collapse navigation"
            }
          >
            {sidebarCollapsed ? "»" : "«"}
          </button>
        </div>
      </aside>

      <div className="sa-main">
        <header className="sa-header">
          <div className="sa-header-left">
            <button
              className="sa-mobile-menu"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>

            <div>
              <h1>{activeItem.label}</h1>
              <div className="sa-breadcrumb">
                Platform <span aria-hidden="true">/</span>{" "}
                {activeItem.label}
              </div>
            </div>
          </div>

          <div className="sa-header-actions">
            {developmentMode && (
              <span className="sa-dev-mode-indicator" role="status">
                Development Mode
              </span>
            )}

            <SupportNotificationBell />

            <div
              className="sa-profile"
              aria-label="Signed-in Super Admin profile"
              ref={profileRef}
            >
              <div className="sa-avatar">SA</div>

              <div className="sa-profile-copy">
                <div className="sa-profile-name">Super Admin</div>
                <div className="sa-profile-role">{userEmail}</div>
              </div>

              <button
                data-icon-only="true"
                type="button"
                className="sa-profile-toggle"
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label={profileOpen ? "Close profile menu" : "Open profile menu"}
                onClick={() =>
                  setProfileOpen((open) => !open)
                }
              >
                <ChevronDown
                  size={15}
                  className="sa-profile-copy"
                  color="#64748b"
                />
              </button>

              {profileOpen && (
                <div className="sa-profile-menu" role="menu" aria-label="Super Admin account menu">
                  <strong>Signed in as</strong>
                  <span>{userEmail}</span>

                  <Link
                    role="menuitem"
                    href="/super-admin/account-settings"
                    onClick={() => setProfileOpen(false)}
                  >
                    Account settings
                  </Link>

                  <div onClick={() => setProfileOpen(false)}>
                    <LogoutButton className="sa-logout-button" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="sa-content">{children}</main>
      </div>
    </div>
  );
}
