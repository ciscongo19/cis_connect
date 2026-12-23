"use client";

import { RefreshCw } from "lucide-react";

export function RetryButton() {
  return (
    <button className="btn-primary mt-6" onClick={() => window.location.replace("/")}>
      <RefreshCw className="size-4" /> Réessayer
    </button>
  );
}
