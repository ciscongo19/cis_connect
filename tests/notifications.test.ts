import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PushPayload, PushSender, RealtimePublisher } from "../src/shared/application/ports";
import { NotificationService } from "../src/modules/notifications/application/notification-service";
import type { NotificationRepository, RecipientPreferences } from "../src/modules/notifications/domain/notification";

function setup(prefs: RecipientPreferences[], online: string[]) {
  const pushed: { userId: string; payload: PushPayload }[] = [];
  const push: PushSender = { sendToUser: async (userId, payload) => void pushed.push({ userId, payload }) };
  const realtime = { toUsers: () => {}, isOnline: (id: string) => online.includes(id), onlineUserIds: () => online, disconnectUser: () => {} } as RealtimePublisher;
  const repo = { preferences: async (ids: string[]) => prefs.filter((p) => ids.includes(p.userId)) } as unknown as NotificationRepository;
  const service = new NotificationService(repo, realtime, push, { now: () => new Date() });
  return { service, pushed };
}

const pref = (userId: string, overrides: Partial<RecipientPreferences> = {}): RecipientPreferences => ({
  userId, pushEnabled: true, pushPreview: false, presenceMode: "AUTO", ...overrides,
});

const alert = { conversationId: "c1", conversationTitle: "Équipe", senderName: "Alice", preview: "Bonjour", isGroup: false };

describe("Push des nouveaux messages", () => {
  it("notifie aussi un destinataire connecté (application en arrière-plan sur mobile)", async () => {
    const { service, pushed } = setup([pref("bob")], ["bob"]);
    await service.alertNewMessage(["bob"], alert);
    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].payload.url, "/messages/c1");
    assert.equal(pushed[0].payload.urgent, true);
  });

  it("respecte « Ne pas déranger » et les notifications désactivées", async () => {
    const { service, pushed } = setup([pref("dnd", { presenceMode: "DND" }), pref("off", { pushEnabled: false }), pref("ok")], []);
    await service.alertNewMessage(["dnd", "off", "ok"], alert);
    assert.deepEqual(pushed.map((p) => p.userId), ["ok"]);
  });

  it("n'affiche pas le contenu sur l'écran verrouillé sans aperçu activé", async () => {
    const { service, pushed } = setup([pref("bob"), pref("eve", { pushPreview: true })], []);
    await service.alertNewMessage(["bob", "eve"], alert);
    assert.equal(pushed.find((p) => p.userId === "bob")?.payload.body, "Nouveau message");
    assert.equal(pushed.find((p) => p.userId === "eve")?.payload.body, "Bonjour");
  });
});
