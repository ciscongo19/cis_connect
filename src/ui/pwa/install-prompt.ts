/**
 * Installation de l'application : choix de ce qu'il faut proposer, et conservation de
 * l'événement « beforeinstallprompt », qu'Android n'envoie qu'une fois, parfois avant l'affichage du bouton.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallHint = "button" | "ios" | "menu" | "webview" | null;

export interface InstallContext {
  userAgent: string;
  /** iPadOS se présente comme un Mac : seul l'écran tactile le distingue. */
  maxTouchPoints: number;
  standalone: boolean;
  installed: boolean;
  promptAvailable: boolean;
  /** Le délai laissé au navigateur pour proposer lui-même l'installation est écoulé. */
  promptWaitOver: boolean;
}

export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** Navigateurs intégrés (WhatsApp, Facebook, Instagram…) : ils ne savent pas installer d'application. */
export function isInAppBrowser(userAgent: string): boolean {
  return /\bwv\b|FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|Snapchat|TikTok/i.test(userAgent);
}

/** Ce qu'il faut proposer sur un téléphone ou une tablette ; null sur ordinateur (voir la page Profil). */
export function installHint(context: InstallContext): InstallHint {
  const { userAgent, maxTouchPoints, standalone, installed, promptAvailable, promptWaitOver } = context;
  if (standalone || installed) return null;
  if (isInAppBrowser(userAgent)) return "webview";
  if (isIosDevice(userAgent, maxTouchPoints)) return "ios";
  if (promptAvailable) return "button";
  return /Android/i.test(userAgent) && promptWaitOver ? "menu" : null;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    notify();
  });
}

export function subscribeInstall(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isPromptAvailable = () => deferred !== null;
export const isInstalled = () => installed;

/** Ouvre la fenêtre d'installation du navigateur. L'événement ne sert qu'une fois. */
export async function promptInstall() {
  const event = deferred;
  if (!event) return;
  deferred = null;
  notify();
  await event.prompt();
}
