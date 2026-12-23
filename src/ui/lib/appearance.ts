"use client";

import { useSyncExternalStore } from "react";
import { accentColors, APPEARANCE_STORAGE_KEY, CANVAS_COLORS, DEFAULT_APPEARANCE, isCustomAccent, type Accent, type Appearance } from "@/shared/domain/appearance";
import { api } from "@/ui/lib/api";

function resolveTheme(theme: Appearance["theme"]): "light" | "dark" {
  if (theme === "SYSTEM") return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  return theme === "LIGHT" ? "light" : "dark";
}

const listeners = new Set<() => void>();
let cached: { raw: string | null; value: Appearance } | undefined;

export function storedAppearance(): Appearance {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
  } catch {}
  // Référence stable tant que la valeur ne change pas (exigé par useSyncExternalStore).
  if (cached?.raw !== raw) {
    let value = DEFAULT_APPEARANCE;
    try {
      value = { ...DEFAULT_APPEARANCE, ...JSON.parse(raw ?? "{}") };
    } catch {}
    cached = { raw, value };
  }
  return cached.value;
}

/** Palette : règle CSS `data-accent`. Couleur personnalisée : variables posées directement sur <html>. */
function applyAccent(root: HTMLElement, accent: Accent) {
  const variables = { "--color-brand": "color", "--color-brand-strong": "to", "--color-brand-to": "to" } as const;
  if (isCustomAccent(accent)) {
    const colors = accentColors(accent);
    root.dataset.accent = "custom";
    for (const [name, key] of Object.entries(variables)) root.style.setProperty(name, colors[key]);
  } else {
    root.dataset.accent = accent;
    for (const name of Object.keys(variables)) root.style.removeProperty(name);
  }
}

/** Applique l'apparence à <html> et la mémorise pour les prochains chargements. */
export function applyAppearance(appearance: Appearance): void {
  const theme = resolveTheme(appearance.theme);
  const root = document.documentElement;
  root.dataset.theme = theme;
  applyAccent(root, appearance.accent);
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", CANVAS_COLORS[theme]);
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    // Stockage indisponible (navigation privée) : l'apparence reste appliquée pour cette page.
  }
  listeners.forEach((l) => l());
}

/** Applique immédiatement puis enregistre sur le compte (suit l'utilisateur sur ses autres appareils). */
export async function saveAppearance(change: Partial<Appearance>): Promise<void> {
  applyAppearance({ ...storedAppearance(), ...change });
  await api("/api/me/preferences", { method: "PATCH", json: change }).catch(() => {});
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, storedAppearance, () => DEFAULT_APPEARANCE);
}
