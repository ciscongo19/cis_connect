"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
// Sur toutes les pages : l'événement d'installation n'est envoyé qu'une fois et ne doit pas être manqué.
import "./install-prompt";

/** Enregistre le service worker et propose la mise à jour quand une nouvelle version est prête. */
export function PwaRegister() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let refreshing = false;
    // Première installation : clients.claim() change aussi le contrôleur, sans qu'un rechargement soit utile.
    const hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (refreshing || !hadController) return;
      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (registration.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          installing?.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) setWaiting(installing);
          });
        });
        navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      })
      .catch((error) => console.warn("Service worker non enregistré", error));

    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  if (!waiting) return null;
  return (
    <div className="fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-elevated p-3 pl-4 text-sm shadow-[var(--shadow-pop)] md:bottom-6">
      <span className="flex-1">Une nouvelle version de CIS Connect est disponible.</span>
      <button className="btn-primary py-2" onClick={() => waiting.postMessage({ type: "SKIP_WAITING" })}>
        <RefreshCw className="size-4" /> Mettre à jour
      </button>
    </div>
  );
}
