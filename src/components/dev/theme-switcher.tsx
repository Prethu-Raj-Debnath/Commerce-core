"use client";

import { useEffect, useRef, type ChangeEvent } from "react";

import { siteConfig } from "@/lib/config/site";

const THEMES = ["atelier", "botanical", "cobalt", "obsidian"] as const;

type Theme = (typeof THEMES)[number];

const STORAGE_KEY = "dev-theme";

function isTheme(value: string | null): value is Theme {
  return value !== null && (THEMES as readonly string[]).includes(value);
}

export default function ThemeSwitcher() {
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return;
    }

    if (isTheme(stored)) {
      document.documentElement.dataset.theme = stored;
      if (selectRef.current) {
        selectRef.current.value = stored;
      }
    }
  }, []);

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const next = event.target.value;
    if (!isTheme(next)) {
      return;
    }

    document.documentElement.dataset.theme = next;

    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // localStorage may be unavailable (private mode, disabled storage).
    }
  }

  return (
    <select
      ref={selectRef}
      defaultValue={siteConfig.theme}
      onChange={handleChange}
      aria-label="Preview theme (dev only)"
      className="fixed bottom-4 right-4 z-50 h-10 rounded-lg border bg-card px-3 text-sm shadow-md"
    >
      {THEMES.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}
