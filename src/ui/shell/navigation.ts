import {
  Bell,
  BookUser,
  CalendarClock,
  KeyRound,
  CircleDashed,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Megaphone,
  MessageSquareText,
  Network,
  Palette,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  UserPlus,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { Counters } from "@/ui/realtime/realtime-provider";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  counter?: keyof Counters;
  permission?: string;
}

export const MAIN_NAV: NavItem[] = [
  { href: "/", label: "Tableau de bord", icon: LayoutDashboard },
  { href: "/messages", label: "Messages", icon: MessageSquareText, counter: "messages" },
  { href: "/statuts", label: "Statuts", icon: CircleDashed, counter: "statuses" },
  { href: "/reunions", label: "Réunions", icon: CalendarClock, permission: "meetings.join" },
  { href: "/annonces", label: "Annonces", icon: Megaphone, counter: "acknowledgements" },
  { href: "/groupes", label: "Groupes", icon: UsersRound },
  { href: "/demandes", label: "Demandes", icon: UserPlus, counter: "requests" },
  { href: "/annuaire", label: "Annuaire", icon: BookUser },
  { href: "/fichiers", label: "Fichiers", icon: FolderOpen },
  { href: "/notifications", label: "Notifications", icon: Bell, counter: "notifications" },
  { href: "/recherche", label: "Recherche", icon: Search },
  { href: "/profil", label: "Profil et paramètres", icon: UserCog },
  { href: "/apparence", label: "Apparence", icon: Palette },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Supervision", icon: ShieldCheck, permission: "stats.read" },
  { href: "/admin/utilisateurs", label: "Utilisateurs", icon: Users, permission: "users.manage" },
  { href: "/admin/permissions", label: "Permissions", icon: KeyRound, permission: "permissions.manage" },
  { href: "/admin/services", label: "Services et rôles", icon: Network, permission: "departments.manage" },
  { href: "/admin/securite", label: "Sécurité", icon: SlidersHorizontal, permission: "settings.manage" },
  { href: "/admin/audit", label: "Journal d'audit", icon: FileText, permission: "audit.read" },
];

export interface NavGroup {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  items: NavItem[];
}

const pick = (...hrefs: string[]) => hrefs.map((href) => [...MAIN_NAV, ...ADMIN_NAV].find((i) => i.href === href)!);

/** Espaces du rail : chaque icône ouvre son panneau de navigation secondaire. */
export const NAV_GROUPS: NavGroup[] = [
  { id: "accueil", label: "Accueil", description: "Vue d'ensemble et alertes", icon: LayoutDashboard, items: pick("/", "/notifications", "/recherche") },
  { id: "communication", label: "Communication", description: "Échanges et diffusion", icon: MessageSquareText, items: pick("/messages", "/statuts", "/reunions", "/demandes", "/groupes", "/annonces") },
  { id: "organisation", label: "Organisation", description: "Personnes et documents", icon: BookUser, items: pick("/annuaire", "/fichiers") },
  { id: "admin", label: "Administration", description: "Pilotage de la plateforme", icon: ShieldCheck, items: ADMIN_NAV },
  { id: "compte", label: "Mon compte", description: "Profil et personnalisation", icon: UserCog, items: pick("/profil", "/apparence") },
];

/** Espace contenant la page courante (l'entrée la plus spécifique l'emporte). */
export function groupOf(pathname: string, groups: NavGroup[] = NAV_GROUPS): NavGroup | undefined {
  let best: { group: NavGroup; length: number } | undefined;
  for (const group of groups) {
    for (const item of group.items) {
      if ((isActive(pathname, item.href) || (item.href !== "/" && pathname.startsWith(item.href))) && item.href.length > (best?.length ?? -1)) {
        best = { group, length: item.href.length };
      }
    }
  }
  return best?.group;
}

export const MOBILE_NAV: NavItem[] = [
  { href: "/", label: "Accueil", icon: LayoutDashboard },
  { href: "/messages", label: "Messages", icon: MessageSquareText, counter: "messages" },
  { href: "/statuts", label: "Statuts", icon: CircleDashed, counter: "statuses" },
  { href: "/reunions", label: "Réunions", icon: CalendarClock, permission: "meetings.join" },
  { href: "/annonces", label: "Annonces", icon: Megaphone, counter: "acknowledgements" },
];

export function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function pageTitle(pathname: string): { title: string; subtitle: string } {
  const all = [...ADMIN_NAV, ...MAIN_NAV].sort((a, b) => b.href.length - a.href.length);
  const item = all.find((i) => isActive(pathname, i.href) || (i.href !== "/" && pathname.startsWith(i.href)));
  return {
    title: item?.label ?? "CIS Connect",
    subtitle: "Bienvenue sur CIS Connect, la communication interne de CIS Congo",
  };
}
