import webpush from "web-push";
import type { PushPayload, PushSender } from "@/shared/application/ports";
import { prisma } from "./prisma";

let configured: boolean | undefined;

function configure(): boolean {
  if (configured !== undefined) return configured;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  configured = Boolean(publicKey && privateKey);
  if (configured) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@cis-congo.cg", publicKey!, privateKey!);
  }
  return configured;
}

/** Envoi Web Push aux appareils enregistrés ; supprime les abonnements expirés. */
export const webPushSender: PushSender = {
  async sendToUser(userId: string, payload: PushPayload) {
    if (!configure()) return;
    const subscriptions = await prisma.pushSubscription.findMany({ where: { userId } });
    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload),
            { TTL: 60 * 60, urgency: payload.urgent ? "high" : "normal" },
          );
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
          }
        }
      }),
    );
  },
};
