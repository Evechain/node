"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Appearance = "system" | "light" | "dark";
export type LayoutDensity = "comfortable" | "compact";
export type MotionPreference = "system" | "reduce";

export type UserPreferences = {
  appearance: Appearance;
  density: LayoutDensity;
  motion: MotionPreference;
};

const STORAGE_KEY = "evechain:preferences";
const DEFAULTS: UserPreferences = {
  appearance: "system",
  density: "comfortable",
  motion: "system"
};

type ThemeContextValue = {
  preferences: UserPreferences;
  updatePreferences: (next: Partial<UserPreferences>) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useThemePreferences() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useThemePreferences must be used inside ThemeProvider.");
  return context;
}

export default function ThemeProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULTS);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<UserPreferences>;
        setPreferences({
          appearance: ["system", "light", "dark"].includes(parsed.appearance || "") ? parsed.appearance as Appearance : "system",
          density: ["comfortable", "compact"].includes(parsed.density || "") ? parsed.density as LayoutDensity : "comfortable",
          motion: ["system", "reduce"].includes(parsed.motion || "") ? parsed.motion as MotionPreference : "system"
        });
      }
    } catch {
      setPreferences(DEFAULTS);
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = preferences.appearance === "dark" ||
        (preferences.appearance === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.classList.toggle("light", !dark);
      document.documentElement.classList.toggle("compact", preferences.density === "compact");
      document.documentElement.classList.toggle("reduce-motion", preferences.motion === "reduce");
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.documentElement.dataset.density = preferences.density;
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };

    apply();
    media.addEventListener?.("change", apply);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // The interface continues to work for this session when storage is unavailable.
    }
    return () => media.removeEventListener?.("change", apply);
  }, [preferences]);

  useEffect(() => {
    const syncPreferences = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as Partial<UserPreferences>;
        setPreferences({
          appearance: ["system", "light", "dark"].includes(parsed.appearance || "") ? parsed.appearance as Appearance : "system",
          density: ["comfortable", "compact"].includes(parsed.density || "") ? parsed.density as LayoutDensity : "comfortable",
          motion: ["system", "reduce"].includes(parsed.motion || "") ? parsed.motion as MotionPreference : "system"
        });
      } catch {
        setPreferences(DEFAULTS);
      }
    };
    window.addEventListener("storage", syncPreferences);
    return () => window.removeEventListener("storage", syncPreferences);
  }, []);

  const value = useMemo<ThemeContextValue>(() => ({
    preferences,
    updatePreferences: next => setPreferences(current => ({ ...current, ...next }))
  }), [preferences]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
