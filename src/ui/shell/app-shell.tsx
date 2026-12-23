"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, LogOut, Menu, MessageSquareText, PanelLeftClose, Search, UserCog, WifiOff, X } from "lucide-react";
import { Avatar } from "@/ui/components/avatar";
import { CountBadge } from "@/ui/components/common";
import { useRealtime, type Counters } from "@/ui/realtime/realtime-provider";
import { api } from "@/ui/lib/api";
import { MOBILE_NAV, NAV_GROUPS, groupOf, isActive, pageTitle, type NavGroup, type NavItem } from "./navigation";
import { LogoMark } from "./logo";
import { PushPrompt } from "@/ui/pwa/push-and-install";
import { InstallBanner } from "@/ui/pwa/install-banner";

export async function logout() {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await api("/api/me/push", { method: "DELETE", json: { endpoint: subscription.endpoint } }).catch(() => {});
      await subscription.unsubscribe().catch(() => {});
    }
    registration?.active?.postMessage({ type: "LOGOUT" });
  } finally {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/connexion";
  }
}

function NavLinks({ items, pathname, counters, onNavigate }: { items: NavItem[]; pathname: string; counters: Counters; onNavigate?: () => void }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const active = isActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${
                active ? "bg-brand-gradient-soft font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"
              }`}
            >
              <Icon className={`size-[18px] ${active ? "text-brand" : ""}`} />
              <span className="flex-1">{item.label}</span>
              {item.counter && <CountBadge count={counters[item.counter]} tone={item.counter === "messages" ? "brand" : "amber"} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Espaces visibles par l'utilisateur : les entrées soumises à permission sont filtrées, les espaces vides masqués. */
function useNavGroups(): NavGroup[] {
  const { viewer } = useRealtime();
  return useMemo(
    () =>
      NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || viewer.permissions.includes(i.permission)) })).filter(
        (g) => g.items.length > 0,
      ),
    [viewer.permissions],
  );
}

/** Premier niveau : rail d'icônes, un bouton par espace ; réglages personnels en bas. */
function Rail({ groups, selectedId, pathname, panelOpen, onSelect, onNavigate }: {
  groups: NavGroup[];
  selectedId: string;
  pathname: string;
  panelOpen: boolean;
  onSelect: (id: string) => void;
  onNavigate?: () => void;
}) {
  const { viewer, counters } = useRealtime();
  const current = groupOf(pathname, groups)?.id;
  const profileActive = isActive(pathname, "/profil");

  return (
    <div className="flex h-full w-[76px] shrink-0 flex-col items-center gap-2 border-r border-line bg-canvas py-5">
      <Link href="/" onClick={onNavigate} className="mb-4" aria-label="CIS Connect, tableau de bord">
        <LogoMark className="size-10" />
      </Link>
      <nav className="flex flex-1 flex-col items-center gap-2" aria-label="Espaces">
        {groups.map((group) => {
          const Icon = group.icon;
          const selected = panelOpen && group.id === selectedId;
          const count = group.items.reduce((sum, i) => sum + (i.counter ? counters[i.counter] : 0), 0);
          return (
            <button
              key={group.id}
              onClick={() => onSelect(group.id)}
              title={group.label}
              aria-label={count > 0 ? `${group.label}, ${count} éléments non lus` : group.label}
              aria-pressed={selected}
              className={`relative inline-flex size-12 items-center justify-center rounded-2xl transition ${
                selected ? "bg-brand-gradient-soft text-brand ring-1 ring-brand/30" : group.id === current ? "bg-panel text-ink" : "text-muted hover:bg-hover hover:text-ink"
              }`}
            >
              {group.id === current && <span className="bg-brand-gradient absolute top-1/2 -left-3.5 h-6 w-1 -translate-y-1/2 rounded-r-full" aria-hidden />}
              <Icon className="size-5" />
              {count > 0 && <span className="absolute top-2 right-2 size-2 rounded-full bg-amber ring-2 ring-canvas" aria-hidden />}
            </button>
          );
        })}
      </nav>
      <div className="flex flex-col items-center gap-2 pt-3">
        <span className="mb-1 h-px w-8 bg-line" aria-hidden />
        <Link
          href="/profil"
          onClick={onNavigate}
          title="Profil et paramètres"
          aria-label="Profil et paramètres"
          aria-current={profileActive ? "page" : undefined}
          className={`mt-1 rounded-[14px] p-0.5 transition ${profileActive ? "ring-2 ring-brand" : "hover:ring-2 hover:ring-line-strong"}`}
        >
          <Avatar name={viewer.name} color={viewer.avatarColor} src={viewer.avatarUrl} size="md" />
        </Link>
        <button onClick={logout} className="icon-btn hover:bg-danger/10 hover:text-danger" title="Se déconnecter" aria-label="Se déconnecter">
          <LogOut className="size-[18px]" />
        </button>
      </div>
    </div>
  );
}

/** Second niveau : les pages de l'espace sélectionné. */
function Panel({ title, description, action, children }: { title: string; description: string; action: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full w-64 shrink-0 flex-col border-r border-line bg-surface">
      <div className="flex items-start gap-2 px-5 pt-6 pb-5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold">{title}</p>
          <p className="truncate text-xs text-muted">{description}</p>
        </div>
        {action}
      </div>
      {children}
      <div className="px-6 py-5 text-[11px] text-faint">
        <p className="font-medium text-muted">CIS Connect</p>
        <p>© CIS Congo · Usage interne</p>
      </div>
    </div>
  );
}

const COLLAPSED_KEY = "cis.sidebar.collapsed";
const collapsedListeners = new Set<() => void>();

/** Préférence de repli du panneau, mémorisée par navigateur (absente côté serveur). */
const collapsedStore = {
  subscribe(listener: () => void) {
    collapsedListeners.add(listener);
    return () => collapsedListeners.delete(listener);
  },
  get() {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  },
  set(value: boolean) {
    try {
      localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0");
    } catch {}
    collapsedListeners.forEach((l) => l());
  },
};

/** Double barre latérale : rail des espaces + panneau de l'espace choisi (repliable sur ordinateur). */
function DoubleSidebar({ pathname, drawer, onNavigate }: { pathname: string; drawer?: boolean; onNavigate?: () => void }) {
  const groups = useNavGroups();
  const storedCollapsed = useSyncExternalStore(collapsedStore.subscribe, collapsedStore.get, () => false);
  const collapsed = !drawer && storedCollapsed;
  // L'espace affiché suit la page courante, mais peut être parcouru sans naviguer.
  const [nav, setNav] = useState(() => ({ pathname, groupId: groupOf(pathname, groups)?.id }));
  if (nav.pathname !== pathname) setNav({ pathname, groupId: groupOf(pathname, groups)?.id ?? nav.groupId });

  const persist = collapsedStore.set;

  const group = groups.find((g) => g.id === nav.groupId) ?? groups[0];
  const selectedId = group.id;
  const panelOpen = drawer || !collapsed;
  const { counters } = useRealtime();

  const select = (id: string) => {
    if (!drawer && panelOpen && id === selectedId) return persist(true);
    setNav((n) => ({ ...n, groupId: id }));
    if (!drawer && collapsed) persist(false);
  };

  return (
    <div className="flex h-full">
      <Rail groups={groups} selectedId={selectedId} pathname={pathname} panelOpen={panelOpen} onSelect={select} onNavigate={onNavigate} />
      {panelOpen && (
        <Panel
          title={group.label}
          description={group.description}
          action={
            drawer ? (
              <button className="icon-btn -mt-2 -mr-2" onClick={onNavigate} aria-label="Fermer le menu">
                <X className="size-5" />
              </button>
            ) : (
              <button className="icon-btn -mt-2 -mr-2" onClick={() => persist(true)} aria-label="Replier le panneau" title="Replier le panneau">
                <PanelLeftClose className="size-[18px]" />
              </button>
            )
          }
        >
          <nav className="flex-1 overflow-y-auto px-3" aria-label={group.label}>
            <NavLinks items={group.items} pathname={pathname} counters={counters} onNavigate={onNavigate} />
          </nav>
        </Panel>
      )}
    </div>
  );
}

function UserMenu() {
  const { viewer } = useRealtime();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center rounded-xl" aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={viewer.name} color={viewer.avatarColor} src={viewer.avatarUrl} size="sm" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-60 rounded-2xl border border-line bg-elevated p-2 shadow-[var(--shadow-pop)]">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{viewer.name}</p>
            <p className="truncate text-xs text-muted">{viewer.roleLabels.join(" · ")}</p>
          </div>
          <Link href="/profil" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-soft hover:bg-hover" role="menuitem">
            <UserCog className="size-4" /> Profil et paramètres
          </Link>
          <button onClick={logout} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-danger hover:bg-hover" role="menuitem">
            <LogOut className="size-4" /> Se déconnecter
          </button>
        </div>
      )}
    </div>
  );
}

function TopBar({ pathname, onMenu }: { pathname: string; onMenu: () => void }) {
  const { counters, connected } = useRealtime();
  const router = useRouter();
  const { title, subtitle } = pageTitle(pathname);
  const [query, setQuery] = useState("");

  return (
    <header className="pt-safe sticky top-0 z-30 bg-canvas/70 backdrop-blur-md">
      <div className="flex items-center gap-3 px-4 py-2.5 md:px-6 lg:px-8 lg:py-3.5">
        <button className="icon-btn -ml-2 lg:hidden" onClick={onMenu} aria-label="Ouvrir le menu">
          <Menu className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold md:text-xl">{title}</h1>
          {/* Message d'accueil réservé au tableau de bord : les autres pages gagnent de la place. */}
          {pathname === "/" && <p className="hidden truncate text-xs text-muted md:block">{subtitle}</p>}
        </div>
        <form
          className="relative hidden w-72 xl:block"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) router.push(`/recherche?q=${encodeURIComponent(query.trim())}`);
          }}
        >
          <input className="input rounded-2xl bg-surface py-3 pr-10" placeholder="Rechercher…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Recherche globale" />
          <Search className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-faint" />
        </form>
        {!connected && (
          <span className="chip bg-amber/15 text-amber" title="Reconnexion au temps réel…">
            <WifiOff className="size-3" /> <span className="hidden sm:inline">Hors ligne</span>
          </span>
        )}
        <Link href="/messages" className="relative inline-flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand" aria-label={`Messages, ${counters.messages} non lus`}>
          <MessageSquareText className="size-5" />
          {counters.messages > 0 && (
            <span className="absolute -top-1.5 -right-1.5">
              <CountBadge count={counters.messages} tone="amber" />
            </span>
          )}
        </Link>
        <Link href="/notifications" className="relative inline-flex size-11 items-center justify-center rounded-2xl text-muted hover:bg-hover" aria-label={`Notifications, ${counters.notifications} non lues`}>
          <Bell className="size-5" />
          {counters.notifications > 0 && (
            <span className="absolute -top-1 -right-1">
              <CountBadge count={counters.notifications} tone="sky" />
            </span>
          )}
        </Link>
        <UserMenu />
      </div>
    </header>
  );
}

function BottomNav({ pathname }: { pathname: string }) {
  const { counters, viewer } = useRealtime();
  const items = MOBILE_NAV.filter((i) => !i.permission || viewer.permissions.includes(i.permission));
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md md:hidden" aria-label="Navigation mobile">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          const count = item.counter ? counters[item.counter] : 0;
          return (
            <li key={item.href}>
              <Link href={item.href} className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] ${active ? "text-brand" : "text-muted"}`}>
                <Icon className="size-5" />
                {item.label}
                {count > 0 && (
                  <span className="absolute top-1 left-1/2 ml-2">
                    <CountBadge count={count} tone={item.counter === "messages" ? "brand" : "amber"} />
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Toasts() {
  const { toasts, dismissToast } = useRealtime();
  return (
    <div className="pointer-events-none fixed top-4 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-elevated p-3 shadow-[var(--shadow-pop)]">
          <Bell className="mt-0.5 size-4 shrink-0 text-brand" />
          {toast.link ? (
            <Link href={toast.link} onClick={() => dismissToast(toast.id)} className="flex-1 text-sm hover:underline">
              {toast.title}
            </Link>
          ) : (
            <p className="flex-1 text-sm">{toast.title}</p>
          )}
          <button onClick={() => dismissToast(toast.id)} aria-label="Fermer" className="text-faint hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

/** iPhone : le clavier ne réduit pas `dvh` et Safari pousse la page vers le haut ; la coque suit donc la zone visible. */
function useVisibleHeight() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const sync = () => {
      // Zoom volontaire de l'utilisateur : on ne touche à rien.
      if (viewport.scale > 1.01) {
        root.style.removeProperty("--app-height");
        return;
      }
      root.style.setProperty("--app-height", `${viewport.height}px`);
      window.scrollTo(0, 0);
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      root.style.removeProperty("--app-height");
    };
  }, []);
}

/** Coque responsive : double barre latérale sur ordinateur, en-tête + navigation basse sur téléphone. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  // Fil de discussion ouvert sur mobile : plein écran, sans en-tête ni barre basse.
  const immersive = /^\/messages\/[^/]+$/.test(pathname);
  useVisibleHeight();

  return (
    <div className="flex h-[var(--app-height,100dvh)] overflow-hidden bg-ambient">
      <aside className="hidden shrink-0 lg:block">
        <DoubleSidebar pathname={pathname} />
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} />
          <aside className="pt-safe absolute inset-y-0 left-0 max-w-[90vw] overflow-x-auto bg-surface shadow-[var(--shadow-pop)]">
            <DoubleSidebar pathname={pathname} drawer onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className={immersive ? "hidden md:block" : ""}>
          <TopBar pathname={pathname} onMenu={() => setDrawer(true)} />
          <InstallBanner className="mx-4 mt-2 mb-4 md:mx-6 lg:mx-8" />
          <PushPrompt />
        </div>
        <main className={`min-h-0 flex-1 overflow-y-auto ${immersive ? "" : "pb-24 md:pb-6"}`}>{children}</main>
        {!immersive && <BottomNav pathname={pathname} />}
      </div>
      <Toasts />
    </div>
  );
}
