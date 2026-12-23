import { isValidEmail, PASSWORD_MAX_LENGTH, passwordRules } from "@/modules/identity/domain/value-objects";

/** Règle d'un champ : renvoie le message à afficher, ou null si la valeur est valide. */
export type Validator = (value: string, read: (name: string) => string) => string | null;

const EMAIL_EXAMPLE = "prenom.nom@cis-congo.cg";

export const loginEmail: Validator = (value) => {
  if (!value.trim()) return "Saisissez votre adresse e-mail.";
  return isValidEmail(value) ? null : `Adresse e-mail invalide. Exemple : ${EMAIL_EXAMPLE}`;
};

export const loginPassword: Validator = (value) => (value ? null : "Saisissez votre mot de passe.");

/** Adresse d'inscription : mêmes règles que le serveur, y compris les domaines autorisés. */
export const registrationEmail =
  (domains: string[]): Validator =>
  (value, read) => {
    const invalid = loginEmail(value, read);
    if (invalid) return invalid;
    const domain = value.trim().toLowerCase().split("@")[1];
    if (domains.length > 0 && !domains.includes(domain)) {
      return `Utilisez votre adresse professionnelle (${domains.map((d) => `@${d}`).join(", ")}).`;
    }
    return null;
  };

export const personName =
  (label: "prénom" | "nom"): Validator =>
  (value) => {
    const name = value.trim();
    if (!name) return `Saisissez votre ${label}.`;
    return name.length > 80 ? `Votre ${label} ne peut pas dépasser 80 caractères.` : null;
  };

export const newPassword =
  (minLength: number): Validator =>
  (value) => {
    if (!value) return "Choisissez un mot de passe.";
    if (value.length > PASSWORD_MAX_LENGTH) return `Le mot de passe ne peut pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`;
    const unmet = passwordRules(value, minLength).find((rule) => !rule.met);
    return unmet ? unmet.error : null;
  };

export const passwordConfirmation: Validator = (value, read) => {
  if (!value) return "Confirmez votre mot de passe.";
  return value === read("password") ? null : "Les deux mots de passe ne correspondent pas.";
};
