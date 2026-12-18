"use client";

import { useEffect, useRef, type RefObject } from "react";
import { usePathname } from "next/navigation";

type ActivePopup = { id: string; close: () => void };
let activePopup: ActivePopup | null = null;

/** Gives Super Admin header popovers consistent outside-click, Escape, and navigation dismissal. */
export function useSuperAdminPopup<T extends HTMLElement>(
  id: string,
  open: boolean,
  onClose: () => void,
): RefObject<T | null> {
  const rootRef = useRef<T>(null);
  const closeRef = useRef(onClose);
  const pathname = usePathname();
  const previousPathname = useRef(pathname);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    if (activePopup && activePopup.id !== id) activePopup.close();
    const close = () => closeRef.current();
    activePopup = { id, close };

    const handlePointerDown = (event: PointerEvent) => {
      if (activePopup?.id !== id) return;
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && activePopup?.id === id) close();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
      if (activePopup?.id === id) activePopup = null;
    };
  }, [id, open]);

  useEffect(() => {
    if (previousPathname.current !== pathname) {
      previousPathname.current = pathname;
      closeRef.current();
    }
  }, [pathname]);

  return rootRef;
}
