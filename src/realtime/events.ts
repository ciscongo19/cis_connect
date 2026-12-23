import type { MessageDto } from "@/modules/messaging/application/dto";

export type PresenceStatus = "online" | "away" | "dnd" | "offline";

// ── Appels (WebRTC en maillage : chaque participant est relié à chacun des autres ; signalisation par Socket.IO) ──

export interface CallParty {
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl: string | null;
}

/** Serveurs STUN/TURN transmis au navigateur pour établir la liaison. */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type CallSignal =
  | { type: "offer" | "answer"; sdp: string }
  | { type: "candidate"; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } }
  /** Partage d'écran démarré / arrêté par l'émetteur (la vidéo transite dans la liaison WebRTC existante). */
  | { type: "screen"; sharing: boolean };

export type CallEndReason = "hangup" | "declined" | "missed" | "answered_elsewhere" | "failed";

export type CallAck<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Participant connecté à un appel ; `peerId` identifie son appareil (socket) dans la signalisation. */
export interface CallPeer {
  peerId: string;
  party: CallParty;
}

/** Appel en cours dans une conversation (pour proposer « Rejoindre »). */
export interface CallStatus {
  conversationId: string;
  callId: string;
  video: boolean;
  participants: number;
}

/** Contrat des évènements temps réel, partagé par le serveur et le client. */
export interface ServerToClientEvents {
  "message:new": (message: MessageDto) => void;
  "message:updated": (message: MessageDto) => void;
  "receipt:updated": (payload: { conversationId: string; messageIds: string[]; userId: string; status: "DELIVERED" | "READ" }) => void;
  "conversation:updated": (payload: { conversationId: string }) => void;
  "notification:new": (payload: { type: string; title: string; link: string | null }) => void;
  "announcement:new": (payload: { id: string; priority: string }) => void;
  /** Demandes de discussion / d'adhésion envoyées, reçues ou traitées. */
  "requests:updated": () => void;
  /** Statut publié, supprimé ou consulté. */
  "statuses:updated": () => void;
  /** Permissions de l'utilisateur modifiées par un administrateur. */
  "permissions:updated": () => void;
  "session:revoked": () => void;
  presence: (payload: { userId: string; status: PresenceStatus }) => void;
  typing: (payload: { conversationId: string; userId: string; name: string; typing: boolean }) => void;
  "call:incoming": (payload: { callId: string; conversationId: string; video: boolean; from: CallParty; title: string | null }) => void;
  "call:peer-joined": (payload: { callId: string; peer: CallPeer }) => void;
  "call:peer-left": (payload: { callId: string; peerId: string }) => void;
  "call:signal": (payload: { callId: string; from: string; data: CallSignal }) => void;
  "call:ended": (payload: { callId: string; reason: CallEndReason }) => void;
  /** Appel démarré, participants modifiés (status) ou appel terminé (status null) dans une conversation. */
  "call:status": (payload: { conversationId: string; status: CallStatus | null }) => void;
}

export interface ClientToServerEvents {
  "presence:list": (ack: (statuses: Record<string, PresenceStatus>) => void) => void;
  "presence:idle": (idle: boolean) => void;
  "presence:refresh": () => void;
  typing: (payload: { conversationId: string; typing: boolean }) => void;
  delivered: (messageIds: string[]) => void;
  "call:invite": (
    payload: { conversationId: string; video: boolean },
    ack: (result: CallAck<{ callId: string; title: string; group: boolean; invitees: CallParty[]; iceServers: IceServer[] }>) => void,
  ) => void;
  /** Décrocher un appel entrant ou rejoindre un appel de groupe déjà commencé. */
  "call:join": (
    payload: { callId: string },
    ack: (result: CallAck<{ conversationId: string; video: boolean; title: string; group: boolean; peers: CallPeer[]; iceServers: IceServer[] }>) => void,
  ) => void;
  "call:decline": (payload: { callId: string }) => void;
  "call:leave": (payload: { callId: string }) => void;
  "call:signal": (payload: { callId: string; to: string; data: CallSignal }) => void;
  "call:status": (payload: { conversationId: string }, ack: (status: CallStatus | null) => void) => void;
}

// ── Réunions : canal Socket.IO dédié (/meetings), le seul accessible à une personne sans compte ──

export interface MeetingParticipant {
  peerId: string;
  party: CallParty;
  guest: boolean;
  host: boolean;
  mic: boolean;
  cam: boolean;
  /** Ordre de la main levée (la plus ancienne d'abord) ; null si la main est baissée. */
  hand: number | null;
  presenting: boolean;
}

export interface MeetingRoomSettings {
  allowGuests: boolean;
  reactionsEnabled: boolean;
  chatEnabled: boolean;
}

export interface MeetingLobbyGuest {
  peerId: string;
  name: string;
}

export interface MeetingChatMessage {
  id: string;
  peerId: string;
  name: string;
  guest: boolean;
  text: string;
  at: string;
}

export interface MeetingJoined {
  self: MeetingParticipant;
  peers: MeetingParticipant[];
  settings: MeetingRoomSettings;
  lobby: MeetingLobbyGuest[];
  iceServers: IceServer[];
  /** Invité : permet de revenir après une coupure réseau sans repasser par la salle d'attente. */
  ticket: string | null;
}

export type MeetingEnterResult = ({ status: "joined" } & MeetingJoined) | { status: "waiting" } | { status: "error"; error: string };

export interface MeetingServerEvents {
  "room:admitted": (joined: MeetingJoined) => void;
  "room:denied": () => void;
  "room:removed": () => void;
  "room:ended": () => void;
  "room:muted": () => void;
  "room:lobby": (lobby: MeetingLobbyGuest[]) => void;
  "room:settings": (settings: MeetingRoomSettings) => void;
  "room:peer-joined": (peer: MeetingParticipant) => void;
  "room:peer-left": (payload: { peerId: string }) => void;
  "room:peer-updated": (payload: { peerId: string; change: Partial<Pick<MeetingParticipant, "mic" | "cam" | "hand" | "presenting">> }) => void;
  "room:signal": (payload: { from: string; data: CallSignal }) => void;
  "room:chat": (message: MeetingChatMessage) => void;
  "room:reaction": (payload: { peerId: string; name: string; emoji: string }) => void;
}

export interface MeetingClientEvents {
  "room:enter": (payload: { mic: boolean; cam: boolean }, ack: (result: MeetingEnterResult) => void) => void;
  "room:signal": (payload: { to: string; data: CallSignal }) => void;
  "room:state": (payload: { mic?: boolean; cam?: boolean; presenting?: boolean }) => void;
  "room:hand": (payload: { raised: boolean }) => void;
  "room:chat": (payload: { text: string }) => void;
  "room:reaction": (payload: { emoji: string }) => void;
  // Réservés à l'organisateur (contrôlé côté serveur).
  "room:admit": (payload: { peerId: string; allow: boolean }) => void;
  "room:mute": (payload: { peerId: string | null }) => void;
  "room:lower-hand": (payload: { peerId: string }) => void;
  "room:remove": (payload: { peerId: string }) => void;
  "room:settings": (payload: Partial<MeetingRoomSettings>) => void;
  "room:end": () => void;
}
