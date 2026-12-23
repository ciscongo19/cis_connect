"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { BellRing, Download, Smartphone, X } from "lucide-react";
import { api, errorMessage } from "@/ui/lib/api";
import { isIosDevice, isPromptAvailable, promptInstall, subscribeInstall } from "./install-prompt";

const noSubscribe = () => () => {};

/** Valeur lue dans le navigateur uniquement (false pendant le rendu serveur). */
function useClientValue(read: () => boolean) {
  return useSyncExternalStore(noSubscribe, read, () => false);
}

const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window;
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches;
const isIos = () => isIosDevice(navigator.userAgent, navigator.maxTouchPoints);

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Demande l'autorisation puis abonne cet appareil aux notifications push (Web Push + VAPID). */
export async function subscribeThisDevice(): Promise<PushSubscription> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Autorisation refusée : réactivez les notifications dans les réglages du navigateur.");
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) throw new Error("Notifications push non configurées sur le serveur.");
  const registration = await navigator.serviceWorker.ready;
  const sub =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
  await api("/api/me/push", { json: sub.toJSON() });
  return sub;
}

/** Abonnement de cet appareil aux notifications push (Web Push + VAPID). */
export function PushDeviceToggle() {
  const supported = useClientValue(pushSupported);
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported()) return;
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then(setSubscription).catch(() => {});
  }, []);

  const enable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      setSubscription(await subscribeThisDevice());
      setMessage("Cet appareil recevra les notifications.");
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!subscription) return;
    setBusy(true);
    await api("/api/me/push", { method: "DELETE", json: { endpoint: subscription.endpoint } }).catch(() => {});
    await subscription.unsubscribe().catch(() => {});
    setSubscription(null);
    setBusy(false);
  };

  if (!supported) {
    return <p className="text-sm text-muted">Ce navigateur ne prend pas en charge les notifications push. Sur iPhone, installez d&apos;abord l&apos;application sur l&apos;écran d&apos;accueil (iOS 16.4+).</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <BellRing className={`size-5 ${subscription ? "text-success" : "text-faint"}`} />
      <span className="flex-1 text-sm">{subscription ? "Notifications activées sur cet appareil" : "Notifications désactivées sur cet appareil"}</span>
      <button className={subscription ? "btn-ghost py-2" : "btn-primary py-2"} onClick={subscription ? disable : enable} disabled={busy}>
        {subscription ? "Désactiver" : "Activer"}
      </button>
      {message && <p className="w-full text-xs text-muted">{message}</p>}
    </div>
  );
}

/** Installation comme application (Android/ordinateur) ou instructions pour iOS. */
export function InstallApp() {
  const promptAvailable = useSyncExternalStore(subscribeInstall, isPromptAvailable, () => false);
  const standalone = useClientValue(isStandalone);
  const ios = useClientValue(isIos);

  if (standalone) return <p className="flex items-center gap-2 text-sm text-success"><Smartphone className="size-4" /> CIS Connect est installé sur cet appareil.</p>;
  if (promptAvailable) {
    return (
      <button className="btn-primary" onClick={() => void promptInstall()}>
        <Download className="size-4" /> Installer l&apos;application
      </button>
    );
  }
  return (
    <p className="text-sm text-muted">
      {ios
        ? "Sur iPhone/iPad : touchez Partager puis « Sur l'écran d'accueil »."
        : "Utilisez le menu du navigateur (« Installer l'application » / « Ajouter à l'écran d'accueil »)."}
    </p>
  );
}

const PROMPT_DISMISSED_KEY = "cis.push.prompt-dismissed";

type PromptState = "hidden" | "enable" | "blocked" | "insecure";

/**
 * Bannière d'activation des notifications, affichée dans l'application tant que cet appareil
 * n'est pas abonné. Resynchronise aussi l'abonnement existant à chaque ouverture
 * (serveur réinitialisé, abonnement expiré).
 */
export function PushPrompt() {
  const [state, setState] = useState<PromptState>("hidden");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(PROMPT_DISMISSED_KEY) === "1";
    } catch {}
    const show = (next: PromptState) => {
      if (!dismissed) setState(next);
    };

    if (!window.isSecureContext) return show("insecure");
    // iPhone avant installation : InstallBanner explique la marche à suivre.
    if (!pushSupported()) return;
    if (Notification.permission === "denied") return show("blocked");

    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (sub && Notification.permission === "granted") {
          // Déjà abonné : on renvoie l'abonnement au serveur (idempotent).
          return api("/api/me/push", { json: sub.toJSON() }).catch(() => {});
        }
        if (Notification.permission === "granted") return subscribeThisDevice().catch(() => show("enable"));
        show("enable");
      })
      .catch(() => {});
  }, []);

  if (state === "hidden") return null;

  const dismiss = () => {
    try {
      localStorage.setItem(PROMPT_DISMISSED_KEY, "1");
    } catch {}
    setState("hidden");
  };

  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      await subscribeThisDevice();
      setState("hidden");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const text: Record<Exclude<PromptState, "hidden">, string> = {
    enable: "Activez les notifications pour être averti des nouveaux messages, même quand CIS Connect est fermé.",
    blocked: "Les notifications sont bloquées pour CIS Connect. Autorisez-les dans les réglages du navigateur ou du téléphone pour recevoir les nouveaux messages.",
    insecure: "Les notifications push nécessitent une connexion sécurisée (HTTPS). Ouvrez CIS Connect via son adresse https:// pour les activer.",
  };

  return (
    <div className="mx-4 mt-2 mb-4 flex items-start gap-3 rounded-2xl bg-brand-soft p-3 ring-1 ring-brand/40 md:mx-6 lg:mx-8">
      <BellRing className="mt-0.5 size-5 shrink-0 text-brand" />
      <div className="min-w-0 flex-1 text-sm">
        <p>{text[state]}</p>
        {error && <p className="mt-1 text-xs text-danger">{error}</p>}
        {state === "enable" && (
          <button className="btn-primary mt-2 py-1.5 text-xs" onClick={enable} disabled={busy}>
            Activer les notifications
          </button>
        )}
      </div>
      <button className="icon-btn -m-1.5 size-8" onClick={dismiss} aria-label="Masquer">
        <X className="size-4" />
      </button>
    </div>
  );
}
