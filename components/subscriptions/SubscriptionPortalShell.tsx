"use client";

import { createContext, useContext, useRef, useState, type MouseEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu, X } from "lucide-react";
import { buildDashboardHref, readPersistedDashboardFilters } from "@/components/super-admin/dashboard-cache";

export type SubscriptionPortalRole = "SUPER_ADMIN" | "INSTITUTION_ADMIN";

const roleContext = createContext<SubscriptionPortalRole>("SUPER_ADMIN");

export function useSubscriptionPortalRole() {
  return useContext(roleContext);
}

const navigation = [
  ["Overview", "/subscriptions"],
  ["Subscription Plans", "/subscriptions/plans"],
  ["Institution Subscriptions", "/subscriptions/institutions"],
  ["Payments & Transactions", "/subscriptions/payments"],
  ["Invoices & Receipts", "/subscriptions/invoices"],
  ["Renewals & Upgrades", "/subscriptions/renewals"],
  ["Revenue & Reports", "/subscriptions/reports"],
] as const;

export function SubscriptionPortalShell({ children, role, institutionName }: {
  children: React.ReactNode;
  role: SubscriptionPortalRole;
  institutionName?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const prefetchedRoutes = useRef(new Set<string>());
  const isInstitutionAdmin = role === "INSTITUTION_ADMIN";
  const visibleNavigation = isInstitutionAdmin
    ? navigation.filter(([, href]) => href !== "/subscriptions/reports")
    : navigation;
  const roleLabel = isInstitutionAdmin ? "Institution Admin" : "Super Admin";
  const current = visibleNavigation.find(([, href]) => href === "/subscriptions"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`))?.[0] ?? "Subscription Center";
  function prefetchOnIntent(href: string) {
    if (isInstitutionAdmin) return;
    const targetHref = href === "/super-admin"
      ? buildDashboardHref(readPersistedDashboardFilters())
      : href;
    if (prefetchedRoutes.current.has(targetHref)) return;
    prefetchedRoutes.current.add(targetHref);
    router.prefetch(targetHref);
  }
  function navigateToSuperAdminHome(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const targetHref = buildDashboardHref(readPersistedDashboardFilters());
    if (targetHref === "/super-admin") return;
    event.preventDefault();
    router.push(targetHref);
  }
  return (
    <roleContext.Provider value={role}>
      <div className="sc-shell">
        {open && <button className="sc-mobile-backdrop" aria-label="Close navigation" onClick={() => setOpen(false)} type="button" />}
        <aside className={`sc-sidebar${open ? " sc-sidebar-open" : ""}`} aria-label="Subscription Center navigation">
          <Link className="sc-brand" href="/subscriptions" prefetch={isInstitutionAdmin ? undefined : false}
            onMouseEnter={() => prefetchOnIntent("/subscriptions")} onFocus={() => prefetchOnIntent("/subscriptions")} onClick={() => setOpen(false)}>
            <span className="sc-brand-mark">
              <Image src="/sohan_logo.png" alt="Sohan Soft Tech" width={32} height={32} priority style={{ width: "auto", height: "auto", maxWidth: 32, maxHeight: 32 }} />
            </span>
            <span className="sc-brand-copy"><strong>Sohan Soft Tech</strong><small>SUBSCRIPTION CENTER</small></span>
          </Link>
          <div className="sc-sidebar-caption">{roleLabel.toUpperCase()}</div>
          <nav className="sc-navigation">
            {visibleNavigation.map(([label, href]) => (
              <Link key={href} href={href} prefetch={isInstitutionAdmin ? undefined : false}
                onMouseEnter={() => prefetchOnIntent(href)} onFocus={() => prefetchOnIntent(href)}
                aria-current={(href === "/subscriptions" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)) ? "page" : undefined}
                className={`sc-nav-item${(href === "/subscriptions" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)) ? " sc-nav-item-active" : ""}`} onClick={() => setOpen(false)}>
                <span className="sc-nav-label">{label}</span>
              </Link>
            ))}
          </nav>
          <div className="sc-sidebar-footer"><div className="sc-workspace-user"><span className="sc-user-avatar">{isInstitutionAdmin ? "IA" : "SA"}</span><span className="sc-user-copy"><strong>{isInstitutionAdmin ? institutionName || "Institution" : roleLabel}</strong><small>{isInstitutionAdmin ? "Institution billing" : "Platform workspace"}</small></span></div></div>
        </aside>
        <div className="sc-main">
          <header className="sc-topbar">
            <div className="sc-topbar-heading">
              <button className="sc-mobile-menu" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)} type="button">{open ? <X size={20} /> : <Menu size={20} />}</button>
              <div><div className="sc-breadcrumb"><span>Sohan Soft Tech / {roleLabel} / Subscription Center</span></div><h1>{current}</h1></div>
            </div>
            <div className="sc-topbar-actions"><span className="sc-role-badge">{roleLabel}</span>{!isInstitutionAdmin && <Link className="sc-button" href="/super-admin" prefetch={false}
              onMouseEnter={() => prefetchOnIntent("/super-admin")} onFocus={() => prefetchOnIntent("/super-admin")}
              onClick={navigateToSuperAdminHome}>Super Admin Home</Link>}</div>
          </header>
          <main className="sc-content">{children}</main>
        </div>
      </div>
    </roleContext.Provider>
  );
}
