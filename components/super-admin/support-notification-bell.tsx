"use client";

import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { supportPriorityClass, supportPriorityLabel } from "@/lib/support-priority";
import { useSuperAdminPopup } from "@/components/super-admin/use-super-admin-popup";

type SupportNotification = {
  ticketId: string;
  ticketNumber: string;
  institutionName: string;
  subject: string;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  createdAt: string;
  isRead: boolean;
};

type NotificationResponse = {
  success: boolean;
  unreadCount: number;
  notifications: SupportNotification[];
};

export function SupportNotificationBell({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<SupportNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const popupRef = useSuperAdminPopup<HTMLDivElement>("support-notifications", open, () => setOpen(false));

  useEffect(() => {
    let active = true;
    let hasLoaded = false;
    const loadNotifications = async () => {
      if (!hasLoaded && active) setLoading(true);
      try {
        const response = await fetch("/api/super-admin/support-notifications", {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("Unable to load platform notifications.");
        const result = await response.json() as NotificationResponse;
        if (!result.success || !Array.isArray(result.notifications) || !Number.isSafeInteger(result.unreadCount)) {
          throw new Error("The platform returned an invalid notifications response.");
        }
        if (active) {
          setNotifications(result.notifications);
          setUnreadCount(result.unreadCount);
          setError(null);
        }
      } catch {
        if (active) setError("Notifications could not be loaded. Please retry.");
      } finally {
        hasLoaded = true;
        if (active) setLoading(false);
      }
    };

    void loadNotifications();
    const interval = window.setInterval(loadNotifications, 30_000);
    window.addEventListener("focus", loadNotifications);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", loadNotifications);
    };
  }, [retry]);

  async function openTicket(notification: SupportNotification) {
    if (!notification.isRead) {
      try {
        const response = await fetch("/api/super-admin/support-notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ ticketId: notification.ticketId }),
        });
        if (!response.ok) throw new Error("The notification could not be marked as read.");
        setNotifications((current) => current.map((item) =>
          item.ticketId === notification.ticketId ? { ...item, isRead: true } : item
        ));
        setUnreadCount((current) => current === null ? null : Math.max(0, current - 1));
        setError(null);
      } catch {
        setError("The notification could not be marked as read. You can still open the ticket.");
      }
    }
    setOpen(false);
    router.push(`/super-admin/support/${notification.ticketId}`);
  }

  return (
    <div className="sa-notification-bell" ref={popupRef}>
      <button
        type="button"
        className="sa-icon-button"
        aria-label={unreadCount && unreadCount > 0 ? `Open notifications, ${unreadCount} unread` : "Open notifications"}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={18} />
        {unreadCount !== null && unreadCount > 0 && (
          <span className="sa-notification-count" aria-label={`${unreadCount} unread notifications`}>
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <section className="sa-notification-panel" role="dialog" aria-label="Support notifications" aria-busy={loading}>
          <div className="sa-notification-panel-header">
            <div><strong>Support notifications</strong><span>{unreadCount === null ? "Unread count unavailable" : `${unreadCount} unread`}</span></div>
            <button type="button" className="sa-notification-close" onClick={() => setOpen(false)} aria-label="Close notifications"><X size={16} aria-hidden="true" /></button>
          </div>
          {error && <p className="sa-notification-error" role="alert">{error}</p>}
          {loading && notifications.length === 0 ? (
            <p className="sa-notification-empty" role="status">Loading notifications...</p>
          ) : notifications.length === 0 ? (
            <p className="sa-notification-empty">{error ? "Notification data is unavailable." : "No support notifications yet."}</p>
          ) : (
            <ul className="sa-notification-list">
              {notifications.map((notification) => (
                <li key={notification.ticketId}>
                  <button
                    type="button"
                    className={`sa-notification-item ${notification.isRead ? "is-read" : "is-unread"}`}
                    onClick={() => void openTicket(notification)}
                  >
                    <span className="sa-notification-item-heading">
                      <strong>{notification.institutionName}</strong>
                      <span className={`sa-notification-priority priority-${supportPriorityClass(notification.priority)}`}>{supportPriorityLabel(notification.priority)}</span>
                    </span>
                    <span className="sa-notification-subject">{notification.subject}</span>
                    <span className="sa-notification-item-meta">
                      <span>{notification.ticketNumber} · {new Date(notification.createdAt).toLocaleString("en-IN")}</span>
                      <span>{notification.isRead ? "Read" : "Unread"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <button className="sa-notification-retry" type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button>}
        </section>
      )}
    </div>
  );
}
