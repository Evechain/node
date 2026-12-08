"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Appearance = "system" | "light" | "dark";
export type LayoutDensity = "comfortable" | "compact";
export type MotionPreference = "system" | "reduce";
export type TextSize = "standard" | "large";

export type UserPreferences = {
  appearance: Appearance;
  density: LayoutDensity;
  motion: MotionPreference;
  textSize: TextSize;
};

const STORAGE_KEY = "evechain:preferences";
const DEFAULTS: UserPreferences = { appearance: "system", density: "comfortable", motion: "system", textSize: "standard" };

type ThemeContextValue = {
  preferences: UserPreferences;
  updatePreferences: (next: Partial<UserPreferences>) => void;
};

function normalise(value: Partial<UserPreferences> | null): UserPreferences {
  return {
    appearance: ["system", "light", "dark"].includes(value?.appearance || "") ? value!.appearance as Appearance : "system",
    density: ["comfortable", "compact"].includes(value?.density || "") ? value!.density as LayoutDensity : "comfortable",
    motion: ["system", "reduce"].includes(value?.motion || "") ? value!.motion as MotionPreference : "system",
    textSize: ["standard", "large"].includes(value?.textSize || "") ? value!.textSize as TextSize : "standard"
  };
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useThemePreferences() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useThemePreferences must be used inside ThemeProvider.");
  return context;
}

export default function ThemeProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULTS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) setPreferences(normalise(JSON.parse(stored) as Partial<UserPreferences>));
    } catch {
      setPreferences(DEFAULTS);
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      const dark = preferences.appearance === "dark" || (preferences.appearance === "system" && colorScheme.matches);
      const reduce = preferences.motion === "reduce" || (preferences.motion === "system" && reducedMotion.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.classList.toggle("light", !dark);
      document.documentElement.classList.toggle("compact", preferences.density === "compact");
      document.documentElement.classList.toggle("reduce-motion", reduce);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.documentElement.dataset.density = preferences.density;
      document.documentElement.dataset.textSize = preferences.textSize;
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };

    apply();
    colorScheme.addEventListener?.("change", apply);
    reducedMotion.addEventListener?.("change", apply);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Preferences remain active for this session if browser storage is unavailable.
    }
    return () => {
      colorScheme.removeEventListener?.("change", apply);
      reducedMotion.removeEventListener?.("change", apply);
    };
  }, [preferences, hydrated]);

  useEffect(() => {
    const syncPreferences = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        setPreferences(normalise(JSON.parse(event.newValue) as Partial<UserPreferences>));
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
