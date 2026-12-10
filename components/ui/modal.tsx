"use client";

import React, { useEffect } from "react";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "4xl" | "5xl";
  fitViewport?: boolean;
  institutionTheme?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = "lg",
  fitViewport = false,
  institutionTheme = false,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.body.style.overflow = "unset";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxWidthStyles = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "4xl": "max-w-4xl",
    "5xl": "max-w-5xl",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto print:static print:inset-auto print:p-0 print:overflow-visible">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#0F172A]/50 backdrop-blur-xs transition-opacity animate-in fade-in print:hidden"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div
        className={cn(
          "relative w-full bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl z-10 overflow-hidden transform transition-all animate-in zoom-in-95 print:max-w-none print:rounded-none print:border-0 print:shadow-none",
          maxWidthStyles[maxWidth],
          (fitViewport || institutionTheme) && "flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-3rem)]"
        )}
      >
        {/* Header */}
        <div className={`flex shrink-0 items-center justify-between ${institutionTheme ? "gap-3 px-4 sm:px-6 bg-[color-mix(in_srgb,var(--admin-primary-btn,#F5A000)_8%,white)]" : "px-6"} py-4 border-b border-[#F1F5F9] print:hidden`}>
          <div className={institutionTheme ? "min-w-0" : ""}>
            <h3 className={`text-lg font-semibold ${institutionTheme ? "text-[var(--admin-text-primary,#1E293B)]" : "text-[#1E293B]"}`}>{title}</h3>
            {description && <p className="text-xs text-[#64748B] mt-0.5">{description}</p>}
          </div>
          <button data-icon-only="true"
            type="button"
            onClick={onClose}
            className={institutionTheme ? "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--admin-primary-btn,#F5A000)] bg-[var(--admin-primary-btn,#F5A000)] text-[var(--admin-primary-btn-text,#FFFFFF)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary-btn,#F5A000)] focus-visible:ring-offset-2 hover:brightness-95 active:brightness-90" : "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9] transition-colors cursor-pointer"}
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="px-6 py-5 min-h-0 max-h-[75vh] overflow-y-auto print:max-h-none print:overflow-visible print:p-0">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-3 px-6 py-4 bg-[#F8FAFC] border-t border-[#F1F5F9] print:hidden">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
