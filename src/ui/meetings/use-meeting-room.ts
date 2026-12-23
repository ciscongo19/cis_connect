"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { CallSignal, IceServer, MeetingChatMessage, MeetingClientEvents, MeetingJoined, MeetingLobbyGuest, MeetingParticipant, MeetingRoomSettings, MeetingServerEvents } from "@/realtime/events";
import { screenShareOptions, shareUnavailableReason } from "@/ui/calls/call-provider";
import { mediaErrorMessage, mediaUnavailableReason } from "@/ui/messaging/voice";

type RoomSocket = Socket<MeetingServerEvents, MeetingClientEvents>;

export type MeetingPhase = "prejoin" | "connecting" | "waiting" | "joined" | "left" | "denied" | "removed" | "ended" | "error";

/** Participant distant : son état dans la salle et sa liaison média. */
export interface RemoteParticipant extends MeetingParticipant {
  stream: MediaStream | null;
  connected: boolean;
}

export interface FloatingReaction {
  id: number;
  emoji: string;
  name: string;
}

interface PeerLink {
  pc: RTCPeerConnection;
  queued: RTCIceCandidateInit[];
  /** Pistes reçues, regroupées dans un seul flux (audio + caméra ou écran). */
  remote: MediaStream;
}

/** Émetteur de l'écran : piste caméra remplacée, ou piste ajoutée si l'on n'envoie pas de vidéo. */
interface ScreenSender {
  sender: RTCRtpSender;
  added: boolean;
}

const REACTION_DURATION_MS = 3500;
const MAX_CHAT_MESSAGES = 200;

/** Salle de réunion : connexion au canal /meetings, liaisons WebRTC maillées, chat, réactions, commandes. */
export function useMeetingRoom(code: string) {
  const [phase, setPhaseState] = useState<MeetingPhase>("prejoin");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [self, setSelf] = useState<MeetingParticipant | null>(null);
  const [peers, setPeers] = useState<RemoteParticipant[]>([]);
  const [settings, setSettings] = useState<MeetingRoomSettings>({ allowGuests: true, reactionsEnabled: true, chatEnabled: true });
  const [lobby, setLobby] = useState<MeetingLobbyGuest[]>([]);
  const [chat, setChat] = useState<MeetingChatMessage[]>([]);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [connectedAt, setConnectedAt] = useState<number | null>(null);

  const socketRef = useRef<RoomSocket | null>(null);
  const linksRef = useRef(new Map<string, PeerLink>());
  const localRef = useRef<MediaStream | null>(null);
  const mediaRequest = useRef<Promise<void> | null>(null);
  const iceRef = useRef<IceServer[]>([]);
  const screenRef = useRef<MediaStreamTrack | null>(null);
  const screenSenders = useRef(new Map<string, ScreenSender>());
  const ticketRef = useRef<string | null>(null);
  const mediaRef = useRef({ mic: true, cam: true });
  const phaseRef = useRef<MeetingPhase>("prejoin");
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reactionId = useRef(0);
  // Référence stable : une liaison qui se connecte pendant une présentation reçoit l'écran en cours.
  const attachScreenRef = useRef<(peerId: string, pc: RTCPeerConnection) => Promise<void>>(async () => {});

  const setPhase = useCallback((next: MeetingPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const flash = useCallback((message: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(null), 5000);
  }, []);

  const updatePeer = useCallback((peerId: string, change: Partial<RemoteParticipant>) => {
    setPeers((list) => list.map((p) => (p.peerId === peerId ? { ...p, ...change } : p)));
  }, []);

  /** Micro et caméra avec repli : sans caméra on participe en audio, sans micro en écoute seule. */
  const requestMedia = useCallback(async () => {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    const video = { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } };
    const unavailable = mediaUnavailableReason();
    let failure: unknown = null;
    let stream: MediaStream | null = null;
    if (!unavailable) {
      for (const constraints of [{ audio, video }, { audio, video: false }] as MediaStreamConstraints[]) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (e) {
          failure ??= e;
        }
      }
    }
    const final = stream ?? new MediaStream();
    localRef.current = final;
    setLocalStream(final);
    const hasMic = final.getAudioTracks().length > 0;
    const hasCam = final.getVideoTracks().length > 0;
    mediaRef.current = { mic: hasMic, cam: hasCam };
    setMic(hasMic);
    setCam(hasCam);
    if (!hasMic) setMediaWarning(`${unavailable ?? mediaErrorMessage(failure)} Vous pourrez écouter et regarder, mais pas parler.`);
    else if (!hasCam) setMediaWarning("Caméra indisponible : vous participerez en audio.");
  }, []);

  // Une seule demande à la fois : l'autorisation peut rester ouverte longtemps, un second flux resterait allumé.
  const prepareMedia = useCallback(() => (mediaRequest.current ??= requestMedia()), [requestMedia]);

  const releaseMedia = useCallback(() => {
    if (screenRef.current) screenRef.current.onended = null;
    screenRef.current?.stop();
    screenRef.current = null;
    setScreenStream(null);
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    setLocalStream(null);
  }, []);

  const closeLinks = useCallback(() => {
    for (const link of linksRef.current.values()) link.pc.close();
    linksRef.current.clear();
    screenSenders.current.clear();
    setPeers([]);
  }, []);

  /** Fin de la présence dans la salle : tout est libéré (caméra et micro s'éteignent). */
  const finish = useCallback(
    (next: MeetingPhase, message?: string) => {
      const socket = socketRef.current;
      socketRef.current = null;
      socket?.removeAllListeners();
      socket?.disconnect();
      closeLinks();
      releaseMedia();
      setSelf(null);
      setLobby([]);
      setConnectedAt(null);
      ticketRef.current = null;
      setError(message ?? null);
      setPhase(next);
    },
    [closeLinks, releaseMedia, setPhase],
  );

  const send = useCallback((to: string, data: CallSignal) => {
    socketRef.current?.emit("room:signal", { to, data });
  }, []);

  const closePeer = useCallback((peerId: string) => {
    linksRef.current.get(peerId)?.pc.close();
    linksRef.current.delete(peerId);
    screenSenders.current.delete(peerId);
    setPeers((list) => list.filter((p) => p.peerId !== peerId));
  }, []);

  /** Liaison WebRTC avec un participant ; `offer` : c'est nous qui venons d'entrer. */
  const createLink = useCallback(
    (peerId: string, offer: boolean) => {
      const existing = linksRef.current.get(peerId);
      if (existing) return existing.pc;
      const pc = new RTCPeerConnection({ iceServers: iceRef.current });
      const remote = new MediaStream();
      linksRef.current.set(peerId, { pc, queued: [], remote });

      const stream = localRef.current;
      stream?.getTracks().forEach((track) => pc.addTrack(track, stream));
      // Sans micro ou sans caméra : on reçoit quand même le son et l'image des autres.
      if (!stream?.getAudioTracks().length) pc.addTransceiver("audio", { direction: "recvonly" });
      if (!stream?.getVideoTracks().length) pc.addTransceiver("video", { direction: "recvonly" });

      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = e.candidate;
        send(peerId, { type: "candidate", candidate: { candidate, sdpMid, sdpMLineIndex, usernameFragment } });
      };
      pc.ontrack = (e) => {
        if (!remote.getTracks().includes(e.track)) remote.addTrack(e.track);
        e.track.onended = () => remote.removeTrack(e.track);
        updatePeer(peerId, { stream: new MediaStream(remote.getTracks()) });
      };
      pc.onconnectionstatechange = () => {
        if (linksRef.current.get(peerId)?.pc !== pc) return;
        if (pc.connectionState === "connected") {
          updatePeer(peerId, { connected: true });
          // Arrivé pendant une présentation : il reçoit l'écran en cours.
          if (screenRef.current && !screenSenders.current.has(peerId)) void attachScreenRef.current(peerId, pc);
        } else if (pc.connectionState === "failed") {
          updatePeer(peerId, { connected: false });
          flash("Connexion impossible avec un participant (réseau ou pare-feu).");
        }
      };
      if (offer) {
        void (async () => {
          const description = await pc.createOffer();
          await pc.setLocalDescription(description);
          send(peerId, { type: "offer", sdp: description.sdp ?? "" });
        })().catch((e) => console.error("[réunion] offre", e));
      }
      return pc;
    },
    [send, updatePeer, flash],
  );

  const handleSignal = useCallback(
    async (from: string, data: CallSignal) => {
      if (data.type === "screen") return;
      const pc = linksRef.current.get(from)?.pc ?? createLink(from, false);
      const link = linksRef.current.get(from)!;
      try {
        if (data.type === "candidate") {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
          else link.queued.push(data.candidate);
          return;
        }
        await pc.setRemoteDescription({ type: data.type, sdp: data.sdp });
        for (const candidate of link.queued.splice(0)) await pc.addIceCandidate(candidate).catch(() => {});
        if (data.type === "offer") {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          send(from, { type: "answer", sdp: answer.sdp ?? "" });
        }
      } catch (e) {
        console.error("[réunion] signalisation", e);
      }
    },
    [createLink, send],
  );

  const applyJoined = useCallback(
    (joined: MeetingJoined) => {
      iceRef.current = joined.iceServers;
      ticketRef.current = joined.ticket;
      setSelf(joined.self);
      setSettings(joined.settings);
      setLobby(joined.lobby);
      setPeers(joined.peers.map((p) => ({ ...p, stream: null, connected: false })));
      setConnectedAt((at) => at ?? Date.now());
      setPhase("joined");
      for (const peer of joined.peers) createLink(peer.peerId, true);
    },
    [createLink, setPhase],
  );

  /** Se présente à la salle ; un invité passe par la salle d'attente. `name` : invité sans compte. */
  const join = useCallback(
    async (name: string | null) => {
      if (socketRef.current || phaseRef.current === "connecting") return;
      setError(null);
      setPhase("connecting");
      // Micro et caméra d'abord : une liaison créée sans eux n'enverrait ni son ni image aux autres.
      await prepareMedia();
      // La personne a pu renoncer pendant la demande d'autorisation.
      if ((phaseRef.current as MeetingPhase) !== "connecting") return;
      const socket: RoomSocket = io("/meetings", {
        path: "/socket.io",
        withCredentials: true,
        transports: ["websocket", "polling"],
        // Fonction : à la reconnexion, le ticket d'invité admis évite la salle d'attente.
        auth: (cb) => cb({ code, name, ticket: ticketRef.current }),
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        // Reconnexion : les identifiants ont changé, chacun repart d'une liaison neuve.
        closeLinks();
        socket.emit("room:enter", mediaRef.current, (result) => {
          if (result.status === "joined") applyJoined(result);
          else if (result.status === "waiting") setPhase("waiting");
          else finish("error", result.error);
        });
      });
      socket.on("connect_error", (e) => {
        // Refus du serveur (réunion fermée, invités non autorisés) : inutile de réessayer.
        if (!socket.active) finish("error", e.message);
        else if (phaseRef.current === "joined") flash("Connexion perdue, reconnexion…");
      });
      socket.on("disconnect", (reason) => {
        if (reason !== "io client disconnect" && phaseRef.current === "joined") flash("Connexion perdue, reconnexion…");
      });

      socket.on("room:admitted", applyJoined);
      socket.on("room:denied", () => finish("denied"));
      socket.on("room:removed", () => finish("removed"));
      socket.on("room:ended", () => finish("ended"));
      socket.on("room:lobby", (next) => {
        setLobby((current) => {
          const arrived = next.find((g) => !current.some((c) => c.peerId === g.peerId));
          if (arrived) flash(`${arrived.name} demande à entrer`);
          return next;
        });
      });
      socket.on("room:settings", setSettings);
      socket.on("room:muted", () => {
        localRef.current?.getAudioTracks().forEach((t) => (t.enabled = false));
        mediaRef.current.mic = false;
        setMic(false);
        flash("L'organisateur a coupé votre micro.");
      });
      socket.on("room:peer-joined", (peer) => {
        setPeers((list) => (list.some((p) => p.peerId === peer.peerId) ? list : [...list, { ...peer, stream: null, connected: false }]));
      });
      socket.on("room:peer-left", ({ peerId }) => closePeer(peerId));
      socket.on("room:peer-updated", ({ peerId, change }) => {
        if (peerId === socket.id) {
          setSelf((me) => (me ? { ...me, ...change } : me));
          return;
        }
        setPeers((list) => list.map((p) => (p.peerId === peerId ? { ...p, ...change } : p)));
      });
      socket.on("room:signal", ({ from, data }) => void handleSignal(from, data));
      socket.on("room:chat", (message) => setChat((list) => [...list.slice(-(MAX_CHAT_MESSAGES - 1)), message]));
      socket.on("room:reaction", ({ emoji, name: author }) => {
        const id = ++reactionId.current;
        setReactions((list) => [...list, { id, emoji, name: author }]);
        setTimeout(() => setReactions((list) => list.filter((r) => r.id !== id)), REACTION_DURATION_MS);
      });
    },
    [code, closeLinks, applyJoined, finish, flash, closePeer, handleSignal, setPhase, prepareMedia],
  );

  const renegotiate = useCallback(
    async (peerId: string, pc: RTCPeerConnection) => {
      const description = await pc.createOffer();
      await pc.setLocalDescription(description);
      send(peerId, { type: "offer", sdp: description.sdp ?? "" });
    },
    [send],
  );

  const attachScreen = useCallback(
    async (peerId: string, pc: RTCPeerConnection) => {
      const track = screenRef.current;
      if (!track) return;
      const known = screenSenders.current.get(peerId);
      const camera = pc.getSenders().find((sender) => sender.track?.kind === "video" && sender.track !== track);
      if (known) {
        await known.sender.replaceTrack(track);
      } else if (camera) {
        await camera.replaceTrack(track);
        screenSenders.current.set(peerId, { sender: camera, added: false });
      } else {
        const sender = pc.addTrack(track, new MediaStream([track]));
        screenSenders.current.set(peerId, { sender, added: true });
        await renegotiate(peerId, pc);
      }
    },
    [renegotiate],
  );
  useEffect(() => {
    attachScreenRef.current = attachScreen;
  }, [attachScreen]);

  const stopShare = useCallback(async () => {
    const track = screenRef.current;
    if (!track) return;
    screenRef.current = null;
    track.onended = null;
    track.stop();
    setScreenStream(null);
    const camera = localRef.current?.getVideoTracks()[0] ?? null;
    for (const [peerId, entry] of screenSenders.current) {
      // Caméra rétablie ; piste d'écran mise en pause, sans renégociation, si l'on n'envoyait pas de vidéo.
      await entry.sender.replaceTrack(entry.added ? null : camera).catch(() => {});
      if (!entry.added) screenSenders.current.delete(peerId);
    }
    socketRef.current?.emit("room:state", { presenting: false });
  }, []);

  const toggleShare = useCallback(async () => {
    if (screenRef.current) return stopShare();
    const unavailable = shareUnavailableReason();
    if (unavailable) return flash(unavailable);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(screenShareOptions());
    } catch (e) {
      // Choix annulé dans la fenêtre du navigateur : rien à signaler.
      if ((e as Error).name !== "NotAllowedError") flash("Impossible de partager l'écran.");
      return;
    }
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    track.contentHint = "detail";
    // Bouton « Arrêter le partage » du navigateur.
    track.onended = () => void stopShare();
    screenRef.current = track;
    setScreenStream(stream);
    socketRef.current?.emit("room:state", { presenting: true });
    for (const [peerId, link] of linksRef.current) {
      if (link.pc.connectionState === "connected") await attachScreen(peerId, link.pc).catch((e) => console.error("[réunion] partage", e));
    }
  }, [attachScreen, stopShare, flash]);

  const toggleMic = useCallback(() => {
    const tracks = localRef.current?.getAudioTracks() ?? [];
    if (tracks.length === 0) return flash("Votre micro n'est pas disponible.");
    const next = !mediaRef.current.mic;
    tracks.forEach((t) => (t.enabled = next));
    mediaRef.current.mic = next;
    setMic(next);
    socketRef.current?.emit("room:state", { mic: next });
  }, [flash]);

  const toggleCam = useCallback(() => {
    const tracks = localRef.current?.getVideoTracks() ?? [];
    if (tracks.length === 0) return flash("Votre caméra n'est pas disponible.");
    const next = !mediaRef.current.cam;
    tracks.forEach((t) => (t.enabled = next));
    mediaRef.current.cam = next;
    setCam(next);
    socketRef.current?.emit("room:state", { cam: next });
  }, [flash]);

  const emit = useCallback(<E extends keyof MeetingClientEvents>(event: E, ...args: Parameters<MeetingClientEvents[E]>) => {
    (socketRef.current?.emit as unknown as (e: E, ...a: unknown[]) => void)?.call(socketRef.current, event, ...args);
  }, []);

  /** Quitte la salle ; `rejoin` : retour à la page d'entrée. */
  const leave = useCallback(() => finish("left"), [finish]);

  useEffect(
    () => () => {
      const socket = socketRef.current;
      socketRef.current = null;
      socket?.removeAllListeners();
      socket?.disconnect();
      for (const link of linksRef.current.values()) link.pc.close();
      linksRef.current.clear();
      screenRef.current?.stop();
      localRef.current?.getTracks().forEach((t) => t.stop());
      localRef.current = null;
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  return {
    phase,
    error,
    notice,
    self,
    peers,
    settings,
    lobby,
    chat,
    reactions,
    localStream,
    screenStream,
    mic,
    cam,
    mediaWarning,
    connectedAt,
    prepareMedia,
    join,
    leave,
    toggleMic,
    toggleCam,
    toggleShare,
    raiseHand: (raised: boolean) => emit("room:hand", { raised }),
    sendChat: (text: string) => emit("room:chat", { text }),
    react: (emoji: string) => emit("room:reaction", { emoji }),
    admit: (peerId: string, allow: boolean) => emit("room:admit", { peerId, allow }),
    mute: (peerId: string | null) => emit("room:mute", { peerId }),
    lowerHand: (peerId: string) => emit("room:lower-hand", { peerId }),
    remove: (peerId: string) => emit("room:remove", { peerId }),
    updateSettings: (change: Partial<MeetingRoomSettings>) => emit("room:settings", change),
    endForAll: () => emit("room:end"),
  };
}

export type MeetingRoomApi = ReturnType<typeof useMeetingRoom>;
