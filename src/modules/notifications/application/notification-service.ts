import type { Actor } from "@/shared/domain/access";
import type { Clock, PushSender, RealtimePublisher } from "@/shared/application/ports";
import {
  lockScreenBody,
  shouldPush,
  type NotificationDraft,
  type NotificationRepository,
} from "../domain/notification";

export interface NewMessageAlert {
  conversationId: string;
  conversationTitle: string;
  senderName: string;
  preview: string;
  isGroup: boolean;
}

export class NotificationService {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly realtime: RealtimePublisher,
    private readonly push: PushSender,
    private readonly clock: Clock,
  ) {}

  /** Notification persistée (centre de notifications) + temps réel + push selon préférences. */
  async notify(userIds: string[], draft: NotificationDraft, preview?: string): Promise<void> {
    const recipients = [...new Set(userIds)];
    if (recipients.length === 0) return;
    await this.notifications.createForUsers(recipients, draft);
    this.realtime.toUsers(recipients, { type: "notification:new", payload: { type: draft.type, title: draft.title, link: draft.link } });
    const prefs = await this.notifications.preferences(recipients);
    await Promise.all(
      prefs.filter(shouldPush).map((pref) =>
        this.push.sendToUser(pref.userId, {
          title: draft.title,
          body: lockScreenBody(pref, preview ?? draft.body ?? "", "Ouvrez CIS Connect pour consulter."),
          url: draft.link ?? "/notifications",
          tag: draft.type,
        }),
      ),
    );
  }

  /**
   * Nouveau message : pas d'entrée dans le centre (les compteurs non lus suffisent),
   * push à tous les destinataires non sourdine, hors « Ne pas déranger ».
   * Pas de filtre « hors ligne » : une application mobile en arrière-plan garde souvent sa connexion
   * temps réel ; c'est le service worker de chaque appareil qui masque la notification
   * si la conversation est déjà affichée à l'écran.
   */
  async alertNewMessage(recipientIds: string[], alert: NewMessageAlert): Promise<void> {
    if (recipientIds.length === 0) return;
    const prefs = await this.notifications.preferences(recipientIds);
    await Promise.all(
      prefs.filter(shouldPush).map((pref) =>
        this.push.sendToUser(pref.userId, {
          title: alert.isGroup ? alert.conversationTitle : alert.senderName,
          body: lockScreenBody(
            pref,
            alert.isGroup ? `${alert.senderName} : ${alert.preview}` : alert.preview,
            alert.isGroup ? `Nouveau message de ${alert.senderName}` : "Nouveau message",
          ),
          url: `/messages/${alert.conversationId}`,
          tag: `conv-${alert.conversationId}`,
          urgent: true,
        }),
      ),
    );
  }

  /** Appel entrant : push immédiat pour faire sonner les appareils dont l'application est en arrière-plan ou fermée. */
  async alertIncomingCall(recipientIds: string[], call: { conversationId: string; callerName: string; title: string | null; video: boolean }): Promise<void> {
    if (recipientIds.length === 0) return;
    const prefs = await this.notifications.preferences(recipientIds);
    const kind = call.video ? "Appel vidéo" : "Appel vocal";
    await Promise.all(
      prefs.filter(shouldPush).map((pref) =>
        this.push.sendToUser(pref.userId, {
          title: call.title ? `${kind} · ${call.title}` : `${kind} entrant`,
          body: `${call.callerName} vous appelle${call.title ? " dans le groupe" : ""}. Touchez pour répondre.`,
          url: `/messages/${call.conversationId}`,
          tag: `call-${call.conversationId}`,
          urgent: true,
        }),
      ),
    );
  }

  list(actor: Actor, unreadOnly = false) {
    return this.notifications.list(actor.id, { unreadOnly, take: 100 });
  }

  countUnread(actor: Actor) {
    return this.notifications.countUnread(actor.id);
  }

  markRead(actor: Actor, ids: string[] | "all") {
    return this.notifications.markRead(actor.id, ids, this.clock.now());
  }
}
