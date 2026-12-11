"use client";

import { useEffect } from "react";
import type { StudentPreferences } from "@/lib/student/settings-shared";

const STORAGE_KEY = "sst_student_preferences_v1";

export function applyStudentPreferencesToDocument(prefs: StudentPreferences) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const shouldUseDark =
    prefs.appearance.theme === "dark" ||
    (prefs.appearance.theme === "system" && prefersDark);

  root.classList.toggle("dark", shouldUseDark);
  root.setAttribute("data-sst-font-size", prefs.accessibility.fontSize);
  root.setAttribute(
    "data-sst-high-contrast",
    prefs.accessibility.highContrast ? "true" : "false",
  );
  root.setAttribute(
    "data-sst-reduced-motion",
    prefs.accessibility.reducedMotion ? "true" : "false",
  );

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function StudentPreferencesApplier() {
  useEffect(() => {
    let cancelled = false;

    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (cached) {
        applyStudentPreferencesToDocument(JSON.parse(cached) as StudentPreferences);
      }
    } catch {
      // Ignore malformed cache
    }

    fetch("/api/student/settings/preferences", {
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json?.success && json?.data) {
          applyStudentPreferencesToDocument(json.data as StudentPreferences);
        }
      })
      .catch(() => {});

    const handleUpdated = (event: Event) => {
      const custom = event as CustomEvent<StudentPreferences>;
      if (custom.detail) {
        applyStudentPreferencesToDocument(custom.detail);
      }
    };

    window.addEventListener("studentPreferencesUpdated", handleUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("studentPreferencesUpdated", handleUpdated);
    };
  }, []);

  return null;
}
