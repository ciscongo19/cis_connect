import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "socket.io";
import { io as connect, type Socket } from "socket.io-client";

process.env.DATABASE_URL ??= "mysql://test:test@127.0.0.1:3306/test";

const CODE = "abc-defg-hij";
const HOST = "host-id";
const MEMBER = "member-id";

const actor = (id: string) => ({ id, firstName: id, lastName: "Test", avatarColor: "#000000", avatarUrl: null, roles: [], permissions: ["meetings.join"] });

describe("expulsion d'un participant de réunion", () => {
  let http: HttpServer;
  let io: Server;
  let url: string;
  let cookieName: string;
  let meetingId = "";
  let meetingNumber = 0;
  const sockets: Socket[] = [];

  /** Nouvelle réunion à chaque test : la liste des expulsés est conservée par réunion. */
  beforeEach(() => {
    meetingId = `meeting-${++meetingNumber}`;
  });

  before(async () => {
    const [{ container }, { attachMeetingRooms }, { SESSION_COOKIE }] = await Promise.all([
      import("../src/container"),
      import("../src/realtime/meeting-rooms"),
      import("../src/shared/infrastructure/session-cookie"),
    ]);
    cookieName = SESSION_COOKIE;
    // Aucune base de données : seul le comportement de la salle est testé.
    const meeting = () => ({ id: meetingId, code: CODE, hostId: HOST, allowGuests: true, reactionsEnabled: true, chatEnabled: true });
    const stubs = {
      roomContext: async () => meeting(),
      roomContextById: async () => meeting(),
      recordRoomAction: async () => {},
      endRoom: async () => {},
    };
    Object.assign(container().meetings, stubs);
    Object.assign(container().auth, { resolveActor: async (token: string) => actor(token) });

    http = createServer();
    io = new Server(http);
    attachMeetingRooms(io);
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/meetings`;
  });

  after(async () => {
    for (const socket of sockets) socket.disconnect();
    await io.close();
  });

  const open = (userId: string | null, auth: Record<string, unknown> = {}) => {
    const socket = connect(url, {
      transports: ["websocket"],
      reconnection: false,
      forceNew: true,
      auth: { code: CODE, ...auth },
      extraHeaders: userId ? { cookie: `${cookieName}=${userId}` } : {},
    });
    sockets.push(socket);
    return socket;
  };

  const connected = (socket: Socket) =>
    new Promise<void>((resolve, reject) => {
      if (socket.connected) return resolve();
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });

  const enter = async (socket: Socket) => {
    await connected(socket);
    return socket.emitWithAck("room:enter", { mic: false, cam: false });
  };

  const once = (socket: Socket, event: string) => new Promise<void>((resolve) => socket.once(event, () => resolve()));

  it("fait sortir toutes les connexions de la personne et prévient les autres", async () => {
    const host = open(HOST);
    await enter(host);
    const tabs = [open(MEMBER), open(MEMBER)];
    for (const tab of tabs) await enter(tab);

    const removed = Promise.all(tabs.map((tab) => once(tab, "room:removed")));
    const left = new Promise<string[]>((resolve) => {
      const ids: string[] = [];
      host.on("room:peer-left", ({ peerId }: { peerId: string }) => {
        ids.push(peerId);
        if (ids.length === 2) resolve(ids);
      });
    });
    const ids = tabs.map((tab) => tab.id);
    host.emit("room:remove", { peerId: tabs[0].id });
    await removed;
    assert.deepEqual((await left).sort(), [...ids].sort());
    host.disconnect();
  });

  it("refuse le retour, même après la fermeture de la salle vide", async () => {
    const host = open(HOST);
    await enter(host);
    const member = open(MEMBER);
    await enter(member);
    const removed = once(member, "room:removed");
    host.emit("room:remove", { peerId: member.id });
    await removed;

    // L'organisateur recharge sa page, seul : la salle se ferme puis se rouvre.
    const gone = new Promise((resolve) => host.once("disconnect", resolve));
    host.disconnect();
    await gone;
    await new Promise((resolve) => setTimeout(resolve, 50));
    await enter(open(HOST));

    await assert.rejects(connected(open(MEMBER)), /expulsé/);
  });

  it("bloque une connexion ouverte avant l'expulsion", async () => {
    const host = open(HOST);
    await enter(host);
    const member = open(MEMBER);
    await enter(member);
    const late = open(MEMBER);
    await connected(late);
    const removed = once(member, "room:removed");
    host.emit("room:remove", { peerId: member.id });
    await removed;

    const result = await late.emitWithAck("room:enter", { mic: false, cam: false });
    assert.equal(result.status, "error");
    assert.match(result.error, /expulsé/);
  });

  it("refuse la demande d'un participant qui n'est pas l'organisateur", async () => {
    await enter(open(HOST));
    const member = open(MEMBER);
    await enter(member);
    const other = open("other-id");
    await enter(other);
    let removed = false;
    other.once("room:removed", () => (removed = true));
    member.emit("room:remove", { peerId: other.id });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(removed, false);
    assert.equal(other.connected, true);
  });

  it("invité expulsé : son ticket ne vaut plus, il repasse par la salle d'attente", async () => {
    const host = open(HOST);
    await enter(host);
    const guest = open(null, { name: "Invité Test" });
    const waiting = await enter(guest);
    assert.equal(waiting.status, "waiting");
    const admitted = new Promise<{ ticket: string }>((resolve) => guest.once("room:admitted", resolve));
    host.emit("room:admit", { peerId: guest.id, allow: true });
    const { ticket } = await admitted;
    const removed = once(guest, "room:removed");
    host.emit("room:remove", { peerId: guest.id });
    await removed;

    const back = await enter(open(null, { name: "Invité Test", ticket }));
    assert.equal(back.status, "waiting");
  });

  it("autorise le retour dans une autre réunion", async () => {
    const host = open(HOST);
    await enter(host);
    const member = open(MEMBER);
    await enter(member);
    const removed = once(member, "room:removed");
    host.emit("room:remove", { peerId: member.id });
    await removed;

    meetingId = "another-meeting";
    const result = await enter(open(MEMBER));
    assert.equal(result.status, "joined");
  });
});
