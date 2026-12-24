"use client";

import React, { useState, useEffect, useRef } from "react";
import { Bell, Check, CheckCheck } from "lucide-react";
import { Badge } from "./Badge";
import Link from "next/link";
import { useRouter } from "next/navigation";

export interface NotificationDropdownItem {
  id: string;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  createdAt: string;
  actionUrl?: string | null;
  actionLabel?: string | null;
  isEmergency?: boolean;
  requiresAcknowledgement?: boolean;
  acknowledgedAt?: string | null;
}

interface NotificationDropdownProps {
  className?: string;
  buttonClassName?: string;
  initialNotifications?: NotificationDropdownItem[];
  initialUnreadCount?: number;
  showSchoolAlerts?: boolean;
  teacherRole?: "teacher" | "class_teacher" | "hod";
}

export const NotificationDropdown: React.FC<NotificationDropdownProps> = ({
  className = "",
  buttonClassName = "",
  initialNotifications,
  initialUnreadCount,
  showSchoolAlerts = true,
  teacherRole,
}) => {
  const router = useRouter();
  const hasInitialData = initialNotifications !== undefined;
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDropdownItem[]>(
    initialNotifications ?? []
  );
  const [unreadOverride, setUnreadOverride] = useState<number | undefined>(initialUnreadCount);
  const [loading, setLoading] = useState(!hasInitialData);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const notificationsApiUrl = teacherRole
    ? `/api/shared/notifications?teacherRole=${encodeURIComponent(teacherRole)}`
    : "/api/shared/notifications";

  const fetchNotifications = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch(notificationsApiUrl, {
        credentials: "include",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.error || "Unable to load notifications.");
      }
      setNotifications(json.data);
      setUnreadOverride(undefined);
      setFetchError(null);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      setFetchError(err?.message || "Unable to load notifications.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    let initialLoadTimer: number | undefined;
    if (!hasInitialData || teacherRole !== undefined) {
      initialLoadTimer = window.setTimeout(() => { void fetchNotifications(); }, 0);
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleRefresh = () => {
      fetchNotifications();
    };
    const refreshInterval = window.setInterval(handleRefresh, 30_000);
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("notificationsUpdated", handleRefresh);
    window.addEventListener("activeChildChanged", handleRefresh);
    window.addEventListener("focus", handleRefresh);
    return () => {
      abortRef.current?.abort();
      if (initialLoadTimer !== undefined) window.clearTimeout(initialLoadTimer);
      window.clearInterval(refreshInterval);
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("notificationsUpdated", handleRefresh);
      window.removeEventListener("activeChildChanged", handleRefresh);
      window.removeEventListener("focus", handleRefresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasInitialData, teacherRole]);

  const handleToggle = () => {
    const nextState = !isOpen;
    setIsOpen(nextState);
    if (nextState) {
      setLoading(true);
      fetchNotifications();
    }
  };

  const markRead = async (id: string): Promise<boolean> => {
    try {
      const res = await fetch("/api/shared/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ notificationRecipientId: id }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        setFetchError(json?.error || "Unable to mark notification as read.");
        return false;
      }
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setUnreadOverride((prev) => (prev !== undefined ? Math.max(0, prev - 1) : undefined));
      return true;
    } catch (err) {
      console.error(err);
      setFetchError("Unable to mark notification as read.");
      return false;
    }
  };

  const markAllRead = async () => {
    try {
      const res = await fetch("/api/shared/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ markAll: true, ...(teacherRole ? { teacherRole } : {}) }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        setFetchError(json?.error || "Unable to mark all notifications as read.");
        return;
      }
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadOverride(0);
    } catch (err) {
      console.error(err);
      setFetchError("Unable to mark all notifications as read.");
    }
  };

  const acknowledgeNotification = async (id: string) => {
    try {
      const res = await fetch("/api/shared/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ notificationRecipientId: id, action: "ACKNOWLEDGE" }),
      });
      if (res.ok) {
        const nowIso = new Date().toISOString();
        setNotifications((prev) =>
          prev.map((n) => (n.id === id ? { ...n, isRead: true, acknowledgedAt: nowIso } : n))
        );
        setUnreadOverride((prev) => (prev !== undefined ? Math.max(0, prev - 1) : undefined));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const unreadCount = unreadOverride ?? notifications.filter((n) => !n.isRead).length;

  const getCategoryBadge = (category: string) => {
    const cat = (category || "").toUpperCase();
    switch (cat) {
      case "FEE":
        return <Badge variant="warning" size="sm">Fee</Badge>;
      case "EXAMINATION":
      case "EXAM":
        return <Badge variant="error" size="sm">Exam</Badge>;
      case "ACADEMIC":
        return <Badge variant="info" size="sm">Academic</Badge>;
      case "EVENT":
        return <Badge variant="success" size="sm">Event</Badge>;
      default:
        return <Badge variant="brand" size="sm">Notice</Badge>;
    }
  };

  return (
    <div className={`relative ${className}`} ref={dropdownRef}>
      <button
        type="button"
        data-button-style="preserve"
        onClick={handleToggle}
        className={
          buttonClassName ||
          "relative p-2 text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9] rounded-[6px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] cursor-pointer"
        }
        aria-label="Notifications"
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-controls="notification-dropdown-panel"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-[#DC2626] text-[10px] font-bold text-white ring-2 ring-white shadow-xs">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id="notification-dropdown-panel"
          role="region"
          aria-label="Notifications List"
          className="absolute right-0 mt-2 w-80 sm:w-96 rounded-[6px] bg-white shadow-xl border border-[#E2E8F0] z-50 overflow-hidden animate-in fade-in-50 duration-150"
        >
          <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#EEF1F5] flex items-center justify-between">
            <div>
              <h4 className="text-[14px] font-semibold text-[#1E293B]">
                Notifications
              </h4>
              <span className="text-[11px] text-[#64748B]">
                {unreadCount} unread
              </span>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                data-button-style="preserve"
                onClick={markAllRead}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1 text-[11px] text-[#123B5A] hover:text-[#0F2F48] font-semibold hover:underline cursor-pointer rounded-[6px]"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#E2E8F0]">
            {fetchError ? (
              <div className="p-6 text-center text-xs text-red-700 bg-red-50/70">
                {fetchError}
              </div>
            ) : loading ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B]">
                No notifications to display.
              </div>
            ) : (
              notifications.map((item) => {
                const handleOpenNotification = () => {
                  if (!item.actionUrl) return;
                  if (!item.isRead) {
                    void markRead(item.id);
                  }
                  setIsOpen(false);
                  router.push(item.actionUrl);
                };

                return (
                <div
                  key={item.id}
                  role={item.actionUrl ? "button" : undefined}
                  tabIndex={item.actionUrl ? 0 : undefined}
                  onClick={item.actionUrl ? handleOpenNotification : undefined}
                  onKeyDown={
                    item.actionUrl
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleOpenNotification();
                          }
                        }
                      : undefined
                  }
                  className={`p-3.5 hover:bg-[#EEF1F5] transition-colors ${!item.isRead ? "bg-[#FFFBEB]/40" : ""
                    } ${item.actionUrl ? "cursor-pointer focus-visible:outline-none focus-visible:bg-[#EEF1F5]" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      {item.actionUrl ? (
                        <Link
                          href={item.actionUrl}
                          onClick={async (e) => {
                            e.preventDefault();
                            if (!item.isRead) await markRead(item.id);
                            setIsOpen(false);
                            const href = item.actionUrl;
                            if (href) router.push(href);
                          }}
                          className="block rounded-[4px] group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]"
                        >
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            {getCategoryBadge(item.category)}
                            {showSchoolAlerts && item.isEmergency && (
                              <Badge variant="error" size="sm">Emergency</Badge>
                            )}
                            <span className="text-[13px] font-semibold text-[#202936] truncate group-hover:text-[#123B5A] group-hover:underline">
                              {item.title}
                            </span>
                          </div>
                          <p className="text-xs text-[#788391] leading-relaxed break-words">
                            {item.message}
                          </p>
                          <span className="mt-2 inline-block text-xs font-semibold text-[#123B5A] group-hover:underline">
                            {item.actionLabel || (item.actionUrl === "/admin/subscriptions" ? "Review subscription details" : "View Details")}
                          </span>
                          <span className="text-[11px] text-[#94A3B8] mt-1.5 block">
                            {new Date(item.createdAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </Link>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            {getCategoryBadge(item.category)}
                            {showSchoolAlerts && item.isEmergency && (
                              <Badge variant="error" size="sm">Emergency</Badge>
                            )}
                            <span className="text-[13px] font-semibold text-[#202936] truncate">
                              {item.title}
                            </span>
                          </div>
                          <p className="text-xs text-[#788391] leading-relaxed break-words">
                            {item.message}
                          </p>
                          <span className="text-[11px] text-[#94A3B8] mt-1.5 block">
                            {new Date(item.createdAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </>
                      )}
                      {showSchoolAlerts && item.requiresAcknowledgement && (
                        <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                          {item.acknowledgedAt ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                              <Check className="w-3.5 h-3.5" /> Acknowledged
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void acknowledgeNotification(item.id)}
                              className="inline-flex items-center gap-1 rounded bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                            >
                              Acknowledge Notice
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {!item.isRead && (
                      <button
                        type="button"
                        data-icon-only="true"
                        data-button-style="preserve"
                        onClick={(e) => {
                          e.stopPropagation();
                          void markRead(item.id);
                        }}
                        title="Mark as read"
                        aria-label="Mark notification as read"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-white p-0 text-[#64748B] transition-colors hover:border-[#16A34A]/40 hover:bg-emerald-50 hover:text-[#16A34A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] cursor-pointer leading-none"
                      >
                        <Check className="h-3.5 w-3.5 shrink-0 block mx-auto" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
