"use client";

import { useEffect } from "react";
import { isDevtoolsShortcut } from "@/ui/lib/devtools-shortcuts";

/** Bloque Ctrl+I, F12, Ctrl+Maj+I… (dissuasion uniquement). NEXT_PUBLIC_ALLOW_DEVTOOLS=1 les laisse actifs pour développer. */
export function DevtoolsGuard() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_ALLOW_DEVTOOLS === "1") return;
    const onKey = (e: KeyboardEvent) => {
      if (!isDevtoolsShortcut(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);
  return null;
}
