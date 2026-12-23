/** Apparence de l'interface choisie par chaque utilisateur (mode clair/sombre et couleur d'accent). */

export const THEME_MODES = ["DARK", "LIGHT", "SYSTEM"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  DARK: "Sombre",
  LIGHT: "Clair",
  SYSTEM: "Système",
};

/** Familles de palettes, dans leur ordre d'affichage sur la page Apparence. */
export const ACCENT_FAMILIES = [
  { id: "cool", label: "Froides", description: "Bleus et verts : calmes et faciles à lire toute la journée." },
  { id: "warm", label: "Chaudes", description: "Ambre, orange et rouge : plus de chaleur et d'énergie." },
  { id: "deep", label: "Profondes", description: "Violets et gris : contrastés, surtout en thème sombre." },
  { id: "gradient", label: "Dégradés", description: "Deux teintes sur les boutons, la sélection et les bulles, avec un halo discret." },
] as const;
export type AccentFamily = (typeof ACCENT_FAMILIES)[number]["id"];

/**
 * Palettes proposées. `color` est la teinte principale (texte, contours),
 * `to` la seconde teinte du dégradé. Les variables CSS correspondantes sont dans globals.css.
 */
export const ACCENTS = {
  blue: { label: "Bleu", family: "cool", description: "Franc et sobre, un classique pour le travail quotidien.", color: "#3b82f6", to: "#2563eb" },
  sky: { label: "Ciel", family: "cool", description: "Un bleu plus clair et plus vif, pour une interface légère.", color: "#0ea5e9", to: "#0284c7" },
  teal: { label: "Turquoise", family: "cool", description: "Entre le bleu et le vert, apaisant.", color: "#14b8a6", to: "#0d9488" },
  emerald: { label: "Émeraude", family: "cool", description: "Un vert net, qui met en valeur les validations.", color: "#10b981", to: "#059669" },
  amber: { label: "Ambre", family: "warm", description: "Un jaune doré et soutenu, lumineux sans être criard.", color: "#d97706", to: "#b45309" },
  orange: { label: "Orange", family: "warm", description: "Énergique, il se repère au premier coup d'œil.", color: "#f97316", to: "#ea580c" },
  rose: { label: "Rose", family: "warm", description: "Vif et moderne, pour une interface qui se remarque.", color: "#ec4899", to: "#db2777" },
  bordeaux: { label: "Bordeaux", family: "warm", description: "Un rouge profond, élégant et posé.", color: "#be123c", to: "#9f1239" },
  violet: { label: "Violet", family: "deep", description: "La couleur d'origine de CIS Connect.", color: "#a855f7", to: "#9333ea" },
  indigo: { label: "Indigo", family: "deep", description: "Un bleu-violet dense, entre sérieux et caractère.", color: "#6366f1", to: "#4f46e5" },
  fuchsia: { label: "Fuchsia", family: "deep", description: "Un magenta assumé, très affirmé.", color: "#d946ef", to: "#c026d3" },
  slate: { label: "Ardoise", family: "deep", description: "Un gris bleuté presque neutre, qui s'efface devant le contenu.", color: "#64748b", to: "#475569" },
  cis: { label: "CIS Prestige", family: "gradient", description: "Le violet et l'or de la charte CIS.", color: "#a855f7", to: "#c8a75e" },
  aurora: { label: "Aurore", family: "gradient", description: "Du violet au rose.", color: "#8b5cf6", to: "#ec4899" },
  ocean: { label: "Océan", family: "gradient", description: "Du bleu au turquoise.", color: "#3b82f6", to: "#14b8a6" },
  sunset: { label: "Coucher de soleil", family: "gradient", description: "De l'orange au rouge.", color: "#f97316", to: "#e11d48" },
  lagoon: { label: "Lagon", family: "gradient", description: "Du vert au bleu ciel.", color: "#10b981", to: "#0ea5e9" },
  nebula: { label: "Nébuleuse", family: "gradient", description: "De l'indigo au cyan.", color: "#6366f1", to: "#06b6d4" },
} as const satisfies Record<string, { label: string; family: AccentFamily; description: string; color: string; to: string }>;

export type AccentCode = keyof typeof ACCENTS;
/** Couleur choisie librement par l'utilisateur, au format #rrggbb. */
export type CustomAccent = `#${string}`;
export type Accent = AccentCode | CustomAccent;
export const ACCENT_CODES = Object.keys(ACCENTS) as AccentCode[];

const HEX_COLOR = /^#[0-9a-f]{6}$/;

export function isCustomAccent(value: string): value is CustomAccent {
  return HEX_COLOR.test(value);
}

export function isAccent(value: string): value is Accent {
  return Object.hasOwn(ACCENTS, value) || isCustomAccent(value);
}

/** Saisie libre (« 2056D5 », « #2056d5 ») vers #rrggbb ; null si ce n'est pas une couleur. */
export function normalizeHexColor(input: string): CustomAccent | null {
  const value = input.trim().toLowerCase();
  const hex = value.startsWith("#") ? value : `#${value}`;
  return isCustomAccent(hex) ? hex : null;
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** Mélange sRGB : `amount` = part de `target` (0 → couleur intacte, 1 → target). */
function mixHex(hex: string, target: "#ffffff" | "#000000", amount: number): string {
  const end = channels(target);
  return `#${channels(hex)
    .map((c, i) => Math.round(c + (end[i] - c) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Teinte foncée dérivée d'une couleur personnalisée : survol des boutons et fin du dégradé. */
const CUSTOM_STRONG_MIX = 0.18;

/** Les deux teintes d'un accent, palette ou couleur personnalisée. */
export function accentColors(accent: Accent): { color: string; to: string } {
  if (isCustomAccent(accent)) return { color: accent, to: mixHex(accent, "#000000", CUSTOM_STRONG_MIX) };
  return ACCENTS[accent];
}

export function accentGradient(accent: Accent, angle = 135): string {
  const { color, to } = accentColors(accent);
  return `linear-gradient(${angle}deg, ${color}, ${to})`;
}

/** Les onze nuances (50 à 950) déduites d'une teinte : la couleur elle-même est la nuance 500. */
export function accentShades(hex: string): string[] {
  const toWhite = [0.95, 0.9, 0.75, 0.55, 0.3];
  const toBlack = [0.15, 0.3, 0.45, 0.6, 0.72];
  return [...toWhite.map((a) => mixHex(hex, "#ffffff", a)), hex, ...toBlack.map((a) => mixHex(hex, "#000000", a))];
}

/** Contraste WCAG avec du texte blanc (boutons, bulles envoyées). */
export function contrastWithWhite(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

export interface Appearance {
  theme: ThemeMode;
  accent: Accent;
}

export const DEFAULT_APPEARANCE: Appearance = { theme: "DARK", accent: "violet" };

/** Clé localStorage : permet d'appliquer le thème avant l'hydratation (pas de flash) et sur les pages publiques. */
export const APPEARANCE_STORAGE_KEY = "cis-appearance";

/** Couleurs de fond utilisées pour la barre d'état mobile (meta theme-color). */
export const CANVAS_COLORS = { dark: "#16151d", light: "#f4f3f8" } as const;

/**
 * Script exécuté dans <head> avant le premier rendu : lit la préférence mémorisée
 * et pose data-theme / data-accent sur <html> (ou les variables de la couleur personnalisée).
 * Autonome, sans dépendance.
 */
export const APPEARANCE_BOOT_SCRIPT = `(function(){try{var a=JSON.parse(localStorage.getItem(${JSON.stringify(APPEARANCE_STORAGE_KEY)})||"{}");var t=a.theme==="LIGHT"||(a.theme==="SYSTEM"&&matchMedia("(prefers-color-scheme: light)").matches)?"light":"dark";var d=document.documentElement;d.dataset.theme=t;var c=a.accent;if(typeof c==="string"){if(/^#[0-9a-f]{6}$/.test(c)){d.dataset.accent="custom";var k="color-mix(in srgb, "+c+" 82%, black)";d.style.setProperty("--color-brand",c);d.style.setProperty("--color-brand-strong",k);d.style.setProperty("--color-brand-to",k);}else d.dataset.accent=c;}var m=document.querySelector('meta[name="theme-color"]');if(m)m.content=t==="light"?${JSON.stringify(CANVAS_COLORS.light)}:${JSON.stringify(CANVAS_COLORS.dark)};}catch(e){}})();`;
