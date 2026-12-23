const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const shortDate = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" });
const full = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

const toDate = (value: string | Date) => (typeof value === "string" ? new Date(value) : value);

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function formatTime(value: string | Date) {
  return time.format(toDate(value));
}

export function formatDateTime(value: string | Date) {
  return full.format(toDate(value));
}

/** « 14:32 », « Hier », « lundi » ou « 12/03/26 » comme dans une liste de discussions. */
export function formatListDate(value: string | Date) {
  const date = toDate(value);
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return time.format(date);
  if (diffDays === 1) return "Hier";
  if (diffDays < 7) return date.toLocaleDateString("fr-FR", { weekday: "long" });
  return shortDate.format(date);
}

export function formatDaySeparator(value: string | Date) {
  const date = toDate(value);
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return "Aujourd'hui";
  if (diffDays === 1) return "Hier";
  const text = day.format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatRelative(value: string | Date) {
  const seconds = Math.round((Date.now() - toDate(value).getTime()) / 1000);
  if (seconds < 60) return "à l'instant";
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `il y a ${Math.floor(seconds / 3600)} h`;
  return formatListDate(value);
}

export function sameDay(a: string | Date, b: string | Date) {
  return startOfDay(toDate(a)) === startOfDay(toDate(b));
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
  return `${(bytes / 1024 ** 3).toFixed(2)} Go`;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

/** « vu aujourd'hui à 14:32 », « vu hier à 09:10 », « vu le 12/03 à 18:05 » (style WhatsApp). */
export function formatLastSeen(value: string | Date) {
  const date = toDate(value);
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  const at = time.format(date);
  if (diffDays === 0) return `vu aujourd'hui à ${at}`;
  if (diffDays === 1) return `vu hier à ${at}`;
  return `vu le ${date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })} à ${at}`;
}
