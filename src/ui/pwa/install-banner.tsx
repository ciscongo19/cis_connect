"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Smartphone, X } from "lucide-react";
import { installHint, isInstalled, isPromptAvailable, promptInstall, subscribeInstall, type InstallHint } from "./install-prompt";

const DISMISSED_KEY = "cis.install.banner-dismissed";
const PROMPT_WAIT_MS = 5_000;
const noSubscribe = () => () => {};

const readDismissed = () => {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
};
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const readUserAgent = () => navigator.userAgent;
const readTouchPoints = () => navigator.maxTouchPoints;

const TEXT: Record<Exclude<InstallHint, null>, string> = {
  button: "Installez CIS Connect sur ce téléphone : il s'ouvrira depuis son icône, comme une application.",
  ios: "Pour installer CIS Connect : ouvrez le site dans Safari, touchez Partager, puis « Sur l'écran d'accueil ». Les notifications ont aussi besoin de cette installation.",
  menu: "Pour installer CIS Connect : ouvrez le menu du navigateur, puis « Installer l'application » ou « Ajouter à l'écran d'accueil ».",
  webview: "Ce navigateur intégré ne peut pas installer CIS Connect. Ouvrez le lien dans Chrome ou Safari pour l'installer.",
};

/** Proposition d'installation, affichée sur téléphone jusqu'à l'installation ou jusqu'à ce qu'on la masque. */
export function InstallBanner({ className = "" }: { className?: string }) {
  const userAgent = useSyncExternalStore(noSubscribe, readUserAgent, () => "");
  const maxTouchPoints = useSyncExternalStore(noSubscribe, readTouchPoints, () => 0);
  const standalone = useSyncExternalStore(noSubscribe, isStandalone, () => true);
  const storedDismissal = useSyncExternalStore(noSubscribe, readDismissed, () => true);
  const promptAvailable = useSyncExternalStore(subscribeInstall, isPromptAvailable, () => false);
  const installed = useSyncExternalStore(subscribeInstall, isInstalled, () => false);
  const [dismissed, setDismissed] = useState(false);
  const [promptWaitOver, setPromptWaitOver] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setPromptWaitOver(true), PROMPT_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (dismissed || storedDismissal) return null;
  const hint = installHint({ userAgent, maxTouchPoints, standalone, installed, promptAvailable, promptWaitOver });
  // Ordinateur : l'installation reste proposée dans le profil, sans bandeau permanent.
  if (!hint || (hint === "button" && !/Android|Mobile|Tablet/i.test(userAgent))) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {}
    setDismissed(true);
  };

  return (
    <div data-install-banner={hint} className={`flex items-start gap-3 rounded-2xl bg-brand-soft p-3 text-sm ring-1 ring-brand/40 ${className}`}>
      <Smartphone className="mt-0.5 size-5 shrink-0 text-brand" />
      <div className="min-w-0 flex-1">
        <p>{TEXT[hint]}</p>
        {hint === "button" && (
          <button type="button" className="btn-primary mt-2 py-1.5 text-xs" onClick={() => void promptInstall()}>
            <Download className="size-4" /> Installer l&apos;application
          </button>
        )}
      </div>
      <button type="button" className="icon-btn -m-1.5 size-8" onClick={dismiss} aria-label="Masquer">
        <X className="size-4" />
      </button>
    </div>
  );
}
