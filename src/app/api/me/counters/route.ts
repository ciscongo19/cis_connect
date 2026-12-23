import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Compteurs de l'en-tête : messages non lus, notifications, accusés de lecture, demandes en attente et statuts non vus. */
export const GET = authedRoute(async ({ actor }) => {
  const c = container();
  const [messages, notifications, acknowledgements, requests, statuses] = await Promise.all([
    c.messaging.unreadTotal(actor),
    c.notifications.countUnread(actor),
    c.announcements.pendingAcknowledgements(actor),
    c.contacts.pendingCount(actor),
    c.statuses.unseenCount(actor),
  ]);
  return { messages, notifications, acknowledgements, requests, statuses };
});
