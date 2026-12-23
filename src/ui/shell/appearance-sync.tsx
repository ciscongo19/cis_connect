"use client";

import { useEffect } from "react";
import type { Appearance } from "@/shared/domain/appearance";
import { applyAppearance, storedAppearance } from "@/ui/lib/appearance";

/**
 * Aligne l'apparence locale sur la préférence enregistrée du compte (changement d'appareil)
 * et suit le thème du système en mode « Système ».
 */
export function AppearanceSync({ theme, accent }: Appearance) {
  useEffect(() => {
    applyAppearance({ theme, accent });
  }, [theme, accent]);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      const current = storedAppearance();
      if (current.theme === "SYSTEM") applyAppearance(current);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return null;
}
