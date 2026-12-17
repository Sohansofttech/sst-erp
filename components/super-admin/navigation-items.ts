export type SuperAdminNavGroup =
  | "Platform overview"
  | "Subscriptions & configuration"
  | "Platform operations"
  | "Security & governance";

export const superAdminNavigation = [
  { label: "Dashboard", href: "/super-admin", section: null, group: "Platform overview", description: "Your platform at a glance, including key operational metrics and recent activity." },
  { label: "Institution Management & Onboarding", href: "/super-admin/institutions", section: "institutions", group: "Platform overview", description: "Register institutions, review onboarding progress, and manage their platform status." },
  { label: "Institution Onboarding", href: "/super-admin/onboarding", section: "onboarding", showInSidebar: false, description: "Track institution registration steps and onboarding readiness." },
  { label: "Subscription Center", href: "/subscriptions", section: null, group: "Subscriptions & configuration", description: "Manage platform subscriptions, plans, payments, and invoices." },
  { label: "Module & Feature Management", href: "/super-admin/modules", section: "modules", showInSidebar: false, description: "Control which platform modules and features are available to institutions." },
  { label: "Branding & Domains", href: "/super-admin/branding", section: "branding", group: "Subscriptions & configuration", description: "Configure institution branding and custom domain settings." },
  { label: "Usage Monitoring", href: "/super-admin/usage", section: "usage", group: "Platform operations", description: "Monitor platform usage and resource consumption across institutions." },
  { label: "Platform User Management", href: "/super-admin/platform-users", section: "platform-users", group: "Platform operations", description: "Manage platform administrator accounts." },
  { label: "Support Management", href: "/super-admin/support", section: "support", group: "Platform operations", description: "Coordinate support requests and service issues from institutions." },
  { label: "Global Notifications", href: "/super-admin/notifications", section: "notifications", group: "Platform operations", description: "Review support notifications and manage platform announcements." },
  { label: "Security Control Centre", href: "/super-admin/security", section: null, group: "Security & governance", description: "Manage 2FA, active sessions, suspicious alerts, password policies, and institution-wise security monitoring." },
  { label: "Platform Audit Logs", href: "/super-admin/audit-logs", section: "audit-logs", group: "Security & governance", description: "Review a traceable record of important platform events and actions." },
  { label: "Safe Deletion", href: "/super-admin/deletion", section: "deletion", group: "Security & governance", description: "Review institution archive and deletion requests safely." },
  { label: "Global Settings", href: "/super-admin/settings", section: "settings", showInSidebar: false, description: "Configure platform-wide settings and operational preferences." },

  // Additional routes remain available from their relevant workspaces without
  // adding duplicate entries to the primary Super Admin navigation.
  { label: "Institution Billing", href: "/super-admin/billing", section: "billing", showInSidebar: false, description: "Review institution subscriptions, invoices, and platform billing." },
  { label: "Subscription Plans", href: "/super-admin/subscription-plans", section: "subscription-plans", showInSidebar: false, description: "Create and manage subscription plan records." },
  { label: "Domain Management", href: "/super-admin/domains", section: "domains", showInSidebar: false, description: "Track institution domains and their verification status." },
  { label: "Support Access", href: "/super-admin/support-access", section: "support-access", showInSidebar: false, description: "Review time-limited, ticket-linked support access requests." },
  { label: "Platform User Management", href: "/super-admin/users", section: "users", showInSidebar: false, description: "Legacy route for platform administrator management." },
] as const;

export type SuperAdminSection = Exclude<(typeof superAdminNavigation)[number]["section"], null>;

export function isSuperAdminNavigationItemActive(pathname: string, href: string): boolean {
  if ((href === "/super-admin/platform-users" && pathname === "/super-admin/users") ||
      (href === "/super-admin/users" && pathname === "/super-admin/platform-users")) return true;
  return href === pathname || (href !== "/super-admin" && pathname.startsWith(`${href}/`));
}
