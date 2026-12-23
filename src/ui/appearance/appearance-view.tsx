"use client";

import { useId, useState, type ReactNode } from "react";
import { Building2, Check, Moon, Sun, SunMoon } from "lucide-react";
import {
  ACCENT_CODES,
  ACCENT_FAMILIES,
  ACCENTS,
  accentColors,
  accentGradient,
  accentShades,
  contrastWithWhite,
  isCustomAccent,
  normalizeHexColor,
  THEME_MODE_LABELS,
  THEME_MODES,
  type Accent,
  type AccentCode,
  type ThemeMode,
} from "@/shared/domain/appearance";
import { Alert } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";
import { saveAppearance, useAppearance } from "@/ui/lib/appearance";
import { useViewer } from "@/ui/realtime/realtime-provider";

const THEME_ICONS = { DARK: Moon, LIGHT: Sun, SYSTEM: SunMoon } as const;

/** Palettes figées des aperçus : un cadran montre le thème tel qu'il sera, quel que soit le thème actuel. */
const MINI = {
  dark: { canvas: "#16151d", rail: "#121118", panel: "#24232e", line: "#3b3a48", bubble: "#2b2a36" },
  light: { canvas: "#f4f3f8", rail: "#ffffff", panel: "#ffffff", line: "#d3d0de", bubble: "#e7e5ef" },
};

/** Points de départ de la couleur personnalisée. */
const STARTERS = ["#2563eb", "#0369a1", "#0f766e", "#15803d", "#b45309", "#c2410c", "#be123c", "#7c3aed", "#a21caf", "#475569"] as const;

/** En dessous, le texte blanc des boutons devient difficile à lire (WCAG, grands éléments). */
const MIN_CONTRAST = 3;

function Section({ title, description, aside, children }: { title: string; description?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="min-w-0 flex-1 text-xs text-muted">{description}</p>}
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Mini-interface (rail, liste, bulles) dans les couleurs d'un thème. */
function MiniScreen({ palette, accent }: { palette: (typeof MINI)["dark"]; accent: Accent }) {
  const id = useId();
  const { color, to } = accentColors(accent);
  return (
    <svg viewBox="0 0 80 40" className="block h-auto w-full" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={color} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
      </defs>
      <rect width="80" height="40" fill={palette.canvas} />
      <rect width="11" height="40" fill={palette.rail} />
      <circle cx="5.5" cy="6" r="2.5" fill={`url(#${id})`} />
      <rect x="3" y="13" width="5" height="5" rx="1.5" fill={palette.line} />
      <rect x="3" y="21" width="5" height="5" rx="1.5" fill={palette.line} />
      <rect x="15" y="4" width="20" height="32" rx="3" fill={palette.panel} />
      <rect x="18" y="8" width="14" height="4" rx="2" fill={`url(#${id})`} opacity="0.9" />
      <rect x="18" y="15" width="12" height="3" rx="1.5" fill={palette.line} />
      <rect x="18" y="21" width="10" height="3" rx="1.5" fill={palette.line} />
      <rect x="39" y="4" width="37" height="32" rx="3" fill={palette.panel} />
      <rect x="42" y="9" width="18" height="6" rx="3" fill={palette.bubble} />
      <rect x="54" y="18" width="19" height="6" rx="3" fill={`url(#${id})`} />
      <rect x="42" y="27" width="31" height="4" rx="2" fill={palette.line} opacity="0.7" />
    </svg>
  );
}

function ThemeCard({ mode, accent, selected }: { mode: ThemeMode; accent: Accent; selected: boolean }) {
  const Icon = THEME_ICONS[mode];
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={() => void saveAppearance({ theme: mode })}
      className={`group rounded-xl p-1.5 text-left transition ${selected ? "bg-brand-gradient-soft ring-2 ring-brand" : "bg-surface ring-1 ring-line hover:ring-line-strong"}`}
    >
      <span className="relative block overflow-hidden rounded-lg">
        {mode === "SYSTEM" ? (
          <>
            <MiniScreen palette={MINI.dark} accent={accent} />
            {/* Moitié claire en diagonale : le thème suit celui de l'appareil */}
            <span className="absolute inset-0" style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}>
              <MiniScreen palette={MINI.light} accent={accent} />
            </span>
          </>
        ) : (
          <MiniScreen palette={mode === "LIGHT" ? MINI.light : MINI.dark} accent={accent} />
        )}
      </span>
      <span className={`mt-1.5 flex items-center justify-center gap-1.5 text-xs ${selected ? "font-semibold text-ink" : "text-muted group-hover:text-ink"}`}>
        <Icon className="size-3.5" /> {THEME_MODE_LABELS[mode]}
      </span>
    </button>
  );
}

/** Aperçu d'une palette : barre latérale, bouton, étiquette, jauge et nuances. */
function PalettePreview({ accent }: { accent: Accent }) {
  const { color, to } = accentColors(accent);
  const shades = accentShades(color);
  const end = accentShades(to);
  // Dégradé : les nuances vont d'une teinte à l'autre. Couleur unie : du clair au foncé.
  const bars = color === to || !isGradient(accent) ? [shades[2], shades[4], shades[6], shades[8]] : [shades[3], shades[5], end[5], end[7]];
  return (
    <div className="flex gap-2 rounded-lg bg-panel p-2" aria-hidden>
      <div className="flex w-5 shrink-0 flex-col items-center gap-1 rounded-md py-1.5" style={{ background: shades[8] }}>
        {[3, 6, 6].map((shade, i) => (
          <span key={i} className="h-1 w-2.5 rounded-full" style={{ background: shades[shade] }} />
        ))}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center gap-1.5">
          <span className="rounded px-1.5 py-0.5 text-[9px] leading-none font-semibold text-white" style={{ backgroundImage: accentGradient(accent) }}>Envoyer</span>
          <span className="rounded px-1.5 py-0.5 text-[9px] leading-none font-medium" style={{ background: shades[1], color: shades[7] }}>Actif</span>
          <span className="ml-auto h-1 w-4 rounded-full bg-line-strong" />
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-line-strong">
          <div className="h-full w-3/5 rounded-full" style={{ backgroundImage: accentGradient(accent, 90) }} />
        </div>
        <div className="grid grid-cols-4 gap-1">
          {bars.map((background, i) => (
            <span key={i} className="h-2 rounded-sm" style={{ background }} />
          ))}
        </div>
      </div>
    </div>
  );
}

const isGradient = (accent: Accent) => !isCustomAccent(accent) && ACCENTS[accent].family === "gradient";

function Selector({ selected }: { selected: boolean }) {
  return (
    <span className={`inline-flex size-[18px] shrink-0 items-center justify-center rounded-full ${selected ? "bg-brand-gradient text-white" : "ring-1 ring-line-strong"}`} aria-hidden>
      {selected && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}

function PaletteCard({ code, selected }: { code: AccentCode; selected: boolean }) {
  const { label, description } = ACCENTS[code];
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={() => void saveAppearance({ accent: code })}
      className={`flex flex-col gap-2 rounded-xl bg-surface p-2.5 text-left transition ${selected ? "ring-2 ring-brand" : "ring-1 ring-line hover:ring-line-strong"}`}
    >
      <PalettePreview accent={code} />
      <span className="px-0.5">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold">{label}</span>
          <Selector selected={selected} />
        </span>
        <span className="mt-0.5 block text-xs leading-snug text-muted">{description}</span>
      </span>
    </button>
  );
}

function CustomColor({ accent }: { accent: Accent }) {
  // Saisie en cours ; à défaut, la couleur déjà retenue ou le premier point de départ.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? (isCustomAccent(accent) ? accent : STARTERS[0]);
  const hex = normalizeHexColor(value);
  const chosen = hex !== null && accent === hex;
  const shades = hex ? accentShades(hex) : [];

  return (
    <section className={`rounded-xl bg-surface ${chosen ? "ring-2 ring-brand" : "ring-1 ring-line"}`}>
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-line px-3 py-2.5">
        <Selector selected={isCustomAccent(accent)} />
        <h2 className="text-sm font-semibold">Votre couleur</h2>
        <p className="min-w-0 flex-1 text-xs text-muted">Une teinte suffit : les onze nuances en sont déduites.</p>
        <span className={`chip ${chosen ? "bg-brand-soft text-brand" : "bg-panel text-muted"}`}>{chosen ? "Choisie" : "Non choisie"}</span>
      </header>
      <div className="grid gap-3 p-3 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={hex ?? STARTERS[0]}
              onChange={(e) => setDraft(e.target.value)}
              className="size-12 shrink-0 cursor-pointer rounded-xl border border-line bg-panel p-1"
              aria-label="Ouvrir le sélecteur de couleur"
            />
            <div className="min-w-0 flex-1">
              <label className="label mb-1" htmlFor="custom-color">Code de la couleur</label>
              <input
                id="custom-color"
                className={`input py-2 font-mono ${hex ? "" : "border-danger"}`}
                value={value}
                onChange={(e) => setDraft(e.target.value)}
                spellCheck={false}
                maxLength={7}
                placeholder="#2563eb"
                aria-invalid={!hex}
              />
            </div>
          </div>
          <div>
            <p className="label mb-1">Points de départ</p>
            <div className="flex flex-wrap gap-1.5">
              {STARTERS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setDraft(color)}
                  className={`size-7 rounded-full transition hover:scale-110 ${hex === color ? "ring-2 ring-ink ring-offset-2 ring-offset-surface" : ""}`}
                  style={{ background: color }}
                  aria-label={`Partir de ${color}`}
                  title={color}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          {hex ? (
            <>
              <PalettePreview accent={hex} />
              <div>
                <p className="label mb-1">Les onze nuances</p>
                <div className="flex h-7 overflow-hidden rounded-lg">
                  {shades.map((shade) => (
                    <span key={shade} className="flex-1" style={{ background: shade }} title={shade} />
                  ))}
                </div>
              </div>
            </>
          ) : (
            <p className="py-4 text-sm text-danger">Saisissez une couleur au format #rrggbb, par exemple #2563eb.</p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {hex && contrastWithWhite(hex) < MIN_CONTRAST && <p className="min-w-0 flex-1 text-xs text-amber">Couleur très claire : le texte blanc des boutons sera peu lisible.</p>}
            <button type="button" className="btn-ghost py-2" disabled={!hex || chosen} onClick={() => hex && void saveAppearance({ accent: hex })}>
              <Check className="size-4" /> {chosen ? "Couleur retenue" : "Retenir cette couleur"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Application de la couleur courante à tous les comptes (permission settings.manage). */
function ApplyToCompany({ accent }: { accent: Accent }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok?: string; error?: string }>({});
  const label = isCustomAccent(accent) ? accent : ACCENTS[accent].label;

  const apply = async () => {
    if (!confirm(`Appliquer « ${label} » à toute l'entreprise ?\n\nLa couleur actuelle de chaque compte sera remplacée. Le mode clair ou sombre de chacun ne change pas, et chacun pourra rechoisir sa couleur ensuite.`)) return;
    setBusy(true);
    setResult({});
    try {
      const { updated } = await api<{ updated: number }>("/api/admin/appearance", { json: { accent } });
      setResult({ ok: `« ${label} » appliqué à ${updated} compte${updated > 1 ? "s" : ""}, ainsi qu'aux futurs comptes. Vos collègues le verront au prochain chargement de la page.` });
    } catch (e) {
      setResult({ error: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {result.ok && <Alert tone="success">{result.ok}</Alert>}
      {result.error && <Alert>{result.error}</Alert>}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-3">
        <p className="min-w-0 flex-1 text-xs text-muted">Couleur sélectionnée : <span className="font-medium text-ink">{label}</span>. Elle ne concerne que votre compte tant qu&apos;elle n&apos;est pas appliquée à l&apos;entreprise.</p>
        <button type="button" className="btn-primary" onClick={() => void apply()} disabled={busy}>
          <Building2 className="size-4" /> Appliquer à toute l&apos;entreprise
        </button>
      </div>
    </div>
  );
}

/** Page Apparence : le choix s'applique aussitôt et suit l'utilisateur sur ses appareils. */
export function AppearanceView() {
  const { theme, accent } = useAppearance();
  const viewer = useViewer();

  return (
    <div className="space-y-5">
      <Section title="Mode d'affichage" description="Votre choix s'applique aussitôt et vous suit sur tous vos appareils.">
        <div className="grid max-w-xl grid-cols-3 gap-2" role="radiogroup" aria-label="Mode d'affichage">
          {THEME_MODES.map((mode) => (
            <ThemeCard key={mode} mode={mode} accent={accent} selected={theme === mode} />
          ))}
        </div>
      </Section>

      {ACCENT_FAMILIES.map((family) => {
        const codes = ACCENT_CODES.filter((code) => ACCENTS[code].family === family.id);
        return (
          <Section key={family.id} title={family.label} description={family.description}>
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label={`Palettes ${family.label.toLowerCase()}`}>
              {codes.map((code) => (
                <PaletteCard key={code} code={code} selected={accent === code} />
              ))}
            </div>
          </Section>
        );
      })}

      <CustomColor accent={accent} />

      {viewer.permissions.includes("settings.manage") && <ApplyToCompany accent={accent} />}
    </div>
  );
}
