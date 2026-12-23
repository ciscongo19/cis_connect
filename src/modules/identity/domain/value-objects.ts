import { DomainError } from "@/shared/domain/errors";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(raw: string): boolean {
  const email = raw.trim();
  return EMAIL_RE.test(email) && email.length <= 191;
}

export function normalizeEmail(raw: string): string {
  if (!isValidEmail(raw)) throw DomainError.validation("Adresse e-mail invalide.");
  return raw.trim().toLowerCase();
}

export function normalizePersonName(raw: string, label: string): string {
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length < 1 || value.length > 80) throw DomainError.validation(`${label} invalide.`);
  return value;
}

export const PASSWORD_MAX_LENGTH = 200;

/** Mots de base des mots de passe les plus essayés, y compris ceux liés à l'entreprise. */
const COMMON_PASSWORD_WORDS = new Set([
  "password", "passw", "pass", "motdepasse", "mdp", "azerty", "azertyuiop", "qwerty", "qwertyuiop", "admin", "administrateur", "administrator",
  "root", "user", "utilisateur", "bonjour", "bienvenue", "welcome", "letmein", "soleil", "congo", "brazzaville", "cis", "cisconnect", "ciscongo", "connect",
]);

/** Dit pourquoi un mot de passe se devine trop facilement et comment y remédier, ou null s'il convient. */
export function commonPasswordProblem(password: string): string | null {
  const lower = password.toLowerCase();
  const prefix = "Mot de passe trop facile à deviner :";
  if (new Set(lower).size < 5) return `${prefix} utilisez au moins 5 caractères différents.`;
  const word = lower.replace(/[^a-z]/g, "");
  if (COMMON_PASSWORD_WORDS.has(word)) return `${prefix} « ${word} » avec des chiffres ou des symboles ne suffit pas. Ajoutez d'autres mots.`;
  if (/^(?:0?123456789?0?|abcdef|987654321)/.test(lower)) return `${prefix} ne commencez pas par une suite comme 123456 ou abcdef.`;
  return null;
}

export function isCommonPassword(password: string): boolean {
  return commonPasswordProblem(password) !== null;
}

/** Règles du mot de passe telles qu'affichées à l'utilisateur pendant la saisie. */
export function passwordRules(password: string, minLength: number) {
  const problem = commonPasswordProblem(password);
  return [
    { id: "length", label: `Au moins ${minLength} caractères`, error: `Le mot de passe doit contenir au moins ${minLength} caractères.`, met: password.length >= minLength },
    { id: "letter", label: "Au moins une lettre", error: "Le mot de passe doit contenir au moins une lettre.", met: /[a-zA-Z]/.test(password) },
    { id: "digit", label: "Au moins un chiffre", error: "Le mot de passe doit contenir au moins un chiffre.", met: /\d/.test(password) },
    {
      id: "common",
      // Tant que le champ est vide, la règle s'annonce sans reprocher quoi que ce soit.
      label: password.length > 0 && problem ? problem : "Pas facile à deviner",
      error: problem ?? "",
      met: password.length > 0 && !problem,
    },
  ];
}

/** Politique de mot de passe : longueur minimale configurable, lettres et chiffres obligatoires. */
export function assertPasswordPolicy(password: string, minLength: number): void {
  if (password.length < minLength) {
    throw DomainError.validation(`Le mot de passe doit contenir au moins ${minLength} caractères.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) throw DomainError.validation("Mot de passe trop long.");
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    throw DomainError.validation("Le mot de passe doit contenir au moins une lettre et un chiffre.");
  }
  const problem = commonPasswordProblem(password);
  if (problem) throw DomainError.validation(problem);
}

/** Identifiant de mention « prenom.nom » sans accents. */
export function baseUsername(firstName: string, lastName: string): string {
  const slug = `${firstName}.${lastName}`
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.|\.$/g, "");
  return slug.slice(0, 50) || "utilisateur";
}

export const AVATAR_COLORS = ["#a855f7", "#f97316", "#ec4899", "#22c55e", "#3b82f6", "#eab308", "#14b8a6", "#ef4444"];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}
