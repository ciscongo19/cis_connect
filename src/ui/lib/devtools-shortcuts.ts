export interface ShortcutKeys {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Raccourcis des outils de développement du navigateur (Windows, Linux et Mac).
 * Simple dissuasion : le menu du navigateur reste accessible. Aucune protection ne doit reposer dessus,
 * les contrôles d'accès sont faits côté serveur.
 */
export function isDevtoolsShortcut(e: ShortcutKeys): boolean {
  const key = e.key.toLowerCase();
  if (key === "f12") return true;
  if (e.ctrlKey || e.metaKey) {
    if (e.shiftKey && ["i", "j", "c", "k"].includes(key)) return true;
    if (e.metaKey && e.altKey && ["i", "j", "c", "u"].includes(key)) return true;
    // Ctrl+I demandé explicitement ; Ctrl+U : code source de la page.
    if (!e.altKey && !e.shiftKey && (key === "i" || key === "u")) return true;
  }
  return false;
}
