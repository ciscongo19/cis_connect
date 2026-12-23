import { z } from "zod";
import { isAccent, type Accent } from "@/shared/domain/appearance";

/** Paramètres d'entreprise modifiables par l'administration (table settings). */
export const platformSettingsSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  maxFileSizeMb: z.number().int().min(1).max(100),
  storageQuotaMb: z.number().int().min(100).max(1_000_000),
  allowedExtensions: z.array(z.string().regex(/^[a-z0-9]{1,8}$/)).min(1),
  messageEditWindowMinutes: z.number().int().min(0).max(1440),
  passwordMinLength: z.number().int().min(8).max(64),
  maxFailedLogins: z.number().int().min(3).max(20),
  lockoutMinutes: z.number().int().min(1).max(1440),
  sessionTtlHours: z.number().int().min(1).max(720),
  retentionDays: z.number().int().min(30).nullable(),
  maintenanceMessage: z.string().trim().max(300).nullable(),
  /** Lien « Créer un compte » sur la page de connexion. */
  selfRegistration: z.boolean(),
  /** Domaines e-mail autorisés à s'inscrire (vide = tous). */
  registrationEmailDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)),
  /** Les comptes créés par inscription attendent la validation d'un administrateur. */
  registrationRequiresApproval: z.boolean(),
  /** Couleur des nouveaux comptes (fixée par « Appliquer à toute l'entreprise »). */
  defaultAccent: z.custom<Accent>((value) => typeof value === "string" && isAccent(value)),
});

export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

export const DEFAULT_SETTINGS: PlatformSettings = {
  companyName: "CIS Congo",
  maxFileSizeMb: 15,
  storageQuotaMb: 20_000,
  allowedExtensions: ["pdf", "png", "jpg", "jpeg", "webp", "gif", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "zip"],
  messageEditWindowMinutes: 15,
  passwordMinLength: 10,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
  sessionTtlHours: 12,
  retentionDays: null,
  maintenanceMessage: null,
  selfRegistration: true,
  registrationEmailDomains: [],
  registrationRequiresApproval: false,
  defaultAccent: "violet",
};

export interface SettingsRepository {
  load(): Promise<Partial<PlatformSettings>>;
  save(settings: PlatformSettings): Promise<void>;
}
