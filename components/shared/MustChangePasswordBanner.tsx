"use client";

import React, { useState, useEffect } from "react";
import { ShieldAlert, ArrowRight } from "lucide-react";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { fetchClientSession } from "@/lib/auth/client-session";

export function MustChangePasswordBanner() {
  const [mustChange, setMustChange] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    fetchClientSession()
      .then((data) => {
        if (data?.success && data.data?.session?.mustChangePassword) {
          setMustChange(true);
          setModalOpen(true);
        }
      })
      .catch(() => {});
  }, []);

  if (!mustChange) {
    return null;
  }

  return (
    <>
      <div className="w-full bg-amber-500 text-white px-4 py-2.5 shadow-xs flex items-center justify-between gap-3 text-xs z-30 relative animate-in slide-in-from-top duration-200">
        <div className="flex items-center gap-2 max-w-4xl">
          <ShieldAlert className="w-4 h-4 shrink-0 text-white animate-pulse" />
          <p className="font-medium text-white leading-tight">
            <strong className="font-bold">Action Required:</strong> You are signed in with a temporary password. You must set a permanent password before continuing.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setModalOpen(true)}
            className="bg-white text-[#123B5A] hover:bg-slate-100 font-bold px-3 py-1.5 rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer text-xs"
          >
            <span>Change Password</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <ChangePasswordModal
        isOpen={modalOpen}
        onClose={() => {}}
        isMandatory={true}
      />
    </>
  );
}

