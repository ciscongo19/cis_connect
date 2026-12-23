export type NotificationType = "MENTION" | "ANNOUNCEMENT" | "GROUP" | "SYSTEM";

export interface NotificationDraft {
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
}

export interface NotificationRecord {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export interface RecipientPreferences {
  userId: string;
  pushEnabled: boolean;
  pushPreview: boolean;
  presenceMode: "AUTO" | "AWAY" | "DND";
}

export interface NotificationRepository {
  createForUsers(userIds: string[], draft: NotificationDraft): Promise<void>;
  list(userId: string, options: { unreadOnly?: boolean; take: number }): Promise<NotificationRecord[]>;
  countUnread(userId: string): Promise<number>;
  markRead(userId: string, ids: string[] | "all", at: Date): Promise<void>;
  preferences(userIds: string[]): Promise<RecipientPreferences[]>;
}

/** Règle métier : pas de push en mode « Ne pas déranger » ni si l'utilisateur l'a désactivé. */
export function shouldPush(pref: RecipientPreferences): boolean {
  return pref.pushEnabled && pref.presenceMode !== "DND";
}

/**
 * Contenu affiché sur l'écran verrouillé : par défaut, aucun extrait du message
 * (exigence de confidentialité) sauf si l'utilisateur a activé l'aperçu.
 */
export function lockScreenBody(pref: RecipientPreferences, preview: string, fallback: string): string {
  if (!pref.pushPreview) return fallback;
  return preview.length > 120 ? `${preview.slice(0, 117)}…` : preview;
}
