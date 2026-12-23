"use client";

import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Mic, MicOff, Minimize2, MonitorUp, Phone, PhoneOff, ScreenShare, ScreenShareOff, Users, Video, VideoOff } from "lucide-react";
import type { CallEndReason, CallParty, CallPeer, CallSignal, CallStatus, IceServer } from "@/realtime/events";
import { Avatar } from "@/ui/components/avatar";
import { formatClock, mediaErrorMessage, mediaUnavailableReason } from "@/ui/messaging/voice";
import { useRealtime, useSocketEvent } from "@/ui/realtime/realtime-provider";
import { playTone } from "./tones";

type Phase = "outgoing" | "incoming" | "connecting" | "active";

export interface CurrentCall {
  callId: string;
  conversationId: string;
  video: boolean;
  group: boolean;
  /** Nom du groupe, ou du correspondant en conversation privée. */
  title: string;
  /** Personne affichée tant que personne n'a rejoint : l'appelant (entrant) ou le premier invité (sortant). */
  party: CallParty;
  /** Membres invités (appel sortant), pour l'écran « Appel en cours… ». */
  invitees: CallParty[];
  direction: "in" | "out";
  phase: Phase;
  connectedAt: number | null;
}

/** Participant distant tel qu'affiché. */
export interface RemotePeer {
  peerId: string;
  party: CallParty;
  stream: MediaStream | null;
  connected: boolean;
  /** Le participant partage son écran (la vidéo reçue est alors son écran). */
  presenting: boolean;
}

interface CallContextValue {
  call: CurrentCall | null;
  busy: boolean;
  startCall: (conversationId: string, video: boolean) => Promise<void>;
  joinCall: (status: CallStatus) => Promise<void>;
  /** Appels en cours connus, par conversation (pour proposer « Rejoindre »). */
  activeCalls: Record<string, CallStatus>;
  requestStatus: (conversationId: string) => void;
}

const CallContext = createContext<CallContextValue | null>(null);

const END_MESSAGES: Record<CallEndReason, string | null> = {
  hangup: "Appel terminé",
  declined: "Appel refusé",
  missed: "Pas de réponse",
  answered_elsewhere: null,
  failed: "Appel interrompu",
};

interface PeerLink {
  party: CallParty;
  pc: RTCPeerConnection;
  queued: RTCIceCandidateInit[];
  /** Pistes reçues, regroupées dans un seul flux (audio + caméra ou écran). */
  remote: MediaStream;
}

/** Émetteur utilisé pour l'écran : piste caméra remplacée (appel vidéo) ou piste ajoutée (appel vocal). */
interface ScreenSender {
  sender: RTCRtpSender;
  added: boolean;
}

/** Le navigateur sait-il partager l'écran ? (absent sur la plupart des mobiles) */
export const canShareScreen = () => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";

/** Pourquoi le partage d'écran est indisponible (null s'il est possible). */
export function shareUnavailableReason(): string | null {
  if (canShareScreen()) return null;
  if (typeof window !== "undefined" && !window.isSecureContext) return "Le partage d'écran nécessite une connexion sécurisée (HTTPS).";
  return "Le partage d'écran n'est pas proposé par ce navigateur (indisponible sur la plupart des téléphones) : utilisez un ordinateur.";
}

/** Partage : une fenêtre proposée d'abord et l'onglet de l'application retiré du choix (Chrome, Edge ; ignoré ailleurs). */
export function screenShareOptions(): DisplayMediaStreamOptions {
  const options: DisplayMediaStreamOptions & { selfBrowserSurface: "exclude" } = {
    video: { displaySurface: "window", frameRate: { ideal: 15, max: 30 } },
    audio: false,
    selfBrowserSurface: "exclude",
  };
  return options;
}

/** Associe un flux média à un élément <video>/<audio> sans le réinitialiser à chaque rendu. */
const bindStream = (stream: MediaStream | null) => (el: HTMLMediaElement | null) => {
  if (el && el.srcObject !== stream) el.srcObject = stream;
};

const unknownParty = (peerId: string): CallParty => ({ id: peerId, name: "Participant", avatarColor: "#64748b", avatarUrl: null });

/**
 * Appels audio/vidéo en conversation privée et en groupe, en WebRTC maillé :
 * une liaison directe et chiffrée avec chaque participant. Le serveur relaie uniquement la signalisation.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  const { socket } = useRealtime();
  const [call, setCallState] = useState<CurrentCall | null>(null);
  const [starting, setStarting] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [peers, setPeers] = useState<RemotePeer[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [minimized, setMinimized] = useState(false);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeCalls, setActiveCalls] = useState<Record<string, CallStatus>>({});

  const callRef = useRef<CurrentCall | null>(null);
  const linksRef = useRef(new Map<string, PeerLink>());
  const localRef = useRef<MediaStream | null>(null);
  const iceRef = useRef<IceServer[]>([]);
  const stopTone = useRef<(() => void) | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenRef = useRef<MediaStreamTrack | null>(null);
  const screenSenders = useRef(new Map<string, ScreenSender>());
  // Référence stable : une liaison qui se connecte pendant une présentation reçoit l'écran en cours.
  const attachScreenRef = useRef<(peerId: string, pc: RTCPeerConnection) => Promise<void>>(async () => {});

  const setCall = useCallback((next: CurrentCall | null | ((c: CurrentCall | null) => CurrentCall | null)) => {
    const value = typeof next === "function" ? next(callRef.current) : next;
    callRef.current = value;
    setCallState(value);
  }, []);

  const updatePeer = useCallback((peerId: string, change: Partial<RemotePeer> | null, party?: CallParty) => {
    setPeers((list) => {
      if (change === null) return list.filter((p) => p.peerId !== peerId);
      const existing = list.find((p) => p.peerId === peerId);
      if (existing) return list.map((p) => (p.peerId === peerId ? { ...p, ...change } : p));
      return [...list, { peerId, party: party ?? unknownParty(peerId), stream: null, connected: false, presenting: false, ...change }];
    });
  }, []);

  const flash = useCallback((message: string | null) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(message);
    if (message) noticeTimer.current = setTimeout(() => setNotice(null), 4000);
  }, []);

  const tone = (kind: "ringtone" | "ringback" | null) => {
    stopTone.current?.();
    stopTone.current = kind ? playTone(kind) : null;
  };

  const cleanup = useCallback(
    (message: string | null) => {
      stopTone.current?.();
      stopTone.current = null;
      navigator.vibrate?.(0);
      for (const link of linksRef.current.values()) link.pc.close();
      linksRef.current.clear();
      if (screenRef.current) screenRef.current.onended = null;
      screenRef.current?.stop();
      screenRef.current = null;
      screenSenders.current.clear();
      setScreenStream(null);
      localRef.current?.getTracks().forEach((t) => t.stop());
      localRef.current = null;
      setLocalStream(null);
      setPeers([]);
      setMicOn(true);
      setCamOn(true);
      setMinimized(false);
      setCall(null);
      flash(message);
    },
    [setCall, flash],
  );

  /**
   * Micro (+ caméra) avec repli progressif : sans caméra on participe en audio, sans micro en écoute seule.
   * On ne bloque jamais l'entrée dans l'appel ; retourne l'avertissement à afficher, s'il y en a un.
   */
  const acquireMedia = async (video: boolean): Promise<string | null> => {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    const camera = { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } };
    const unavailable = mediaUnavailableReason();
    const attempts: MediaStreamConstraints[] = unavailable ? [] : video ? [{ audio, video: camera }, { audio, video: false }] : [{ audio, video: false }];
    let failure: unknown = null;
    for (const constraints of attempts) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        localRef.current = stream;
        setLocalStream(stream);
        return video && !constraints.video ? `Caméra indisponible (${mediaErrorMessage(failure).toLowerCase()}) : vous participez en audio.` : null;
      } catch (error) {
        failure ??= error;
      }
    }
    const empty = new MediaStream();
    localRef.current = empty;
    setLocalStream(empty);
    return `${unavailable ?? mediaErrorMessage(failure)} Vous participez en écoute seule.`;
  };

  const send = useCallback(
    (to: string, data: CallSignal) => {
      const current = callRef.current;
      if (current) socket?.emit("call:signal", { callId: current.callId, to, data });
    },
    [socket],
  );

  const leaveCall = useCallback(
    (message: string | null) => {
      const current = callRef.current;
      if (current) socket?.emit("call:leave", { callId: current.callId });
      cleanup(message);
    },
    [socket, cleanup],
  );

  const closePeer = useCallback(
    (peerId: string) => {
      linksRef.current.get(peerId)?.pc.close();
      linksRef.current.delete(peerId);
      screenSenders.current.delete(peerId);
      updatePeer(peerId, null);
    },
    [updatePeer],
  );

  /** Liaison WebRTC avec un participant ; `offer` : c'est nous qui venons de rejoindre. */
  const createLink = useCallback(
    (peerId: string, party: CallParty, offer: boolean) => {
      const existing = linksRef.current.get(peerId);
      if (existing) return existing.pc;
      const pc = new RTCPeerConnection({ iceServers: iceRef.current });
      const remote = new MediaStream();
      linksRef.current.set(peerId, { party, pc, queued: [], remote });
      updatePeer(peerId, {}, party);

      const stream = localRef.current;
      stream?.getTracks().forEach((track) => pc.addTrack(track, stream));
      // Sans micro ou sans caméra : on reçoit quand même le son et l'image des autres.
      if (!stream?.getAudioTracks().length) pc.addTransceiver("audio", { direction: "recvonly" });
      if (callRef.current?.video !== false && !stream?.getVideoTracks().length) pc.addTransceiver("video", { direction: "recvonly" });
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = e.candidate;
        send(peerId, { type: "candidate", candidate: { candidate, sdpMid, sdpMLineIndex, usernameFragment } });
      };
      // Toutes les pistes du participant dans un même flux : l'écran ajouté en appel vocal ne remplace pas son audio.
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
          setCall((c) => (c ? { ...c, phase: "active", connectedAt: c.connectedAt ?? Date.now() } : c));
        } else if (pc.connectionState === "failed") {
          closePeer(peerId);
          if (linksRef.current.size === 0) leaveCall("Connexion impossible avec vos correspondants (réseau ou pare-feu).");
          else flash(`Connexion perdue avec ${party.name}`);
        }
      };
      if (offer) {
        void (async () => {
          const description = await pc.createOffer();
          await pc.setLocalDescription(description);
          send(peerId, { type: "offer", sdp: description.sdp ?? "" });
        })().catch((error) => console.error("[appel] offre", error));
      }
      return pc;
    },
    [send, updatePeer, setCall, closePeer, leaveCall, flash],
  );

  const handleSignal = useCallback(
    async (from: string, data: CallSignal) => {
      if (data.type === "screen") return updatePeer(from, { presenting: data.sharing });
      const pc = linksRef.current.get(from)?.pc ?? createLink(from, unknownParty(from), false);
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
      } catch (error) {
        console.error("[appel] signalisation", error);
      }
    },
    [createLink, send, updatePeer],
  );

  /** Renégociation (ajout d'une piste en cours d'appel) : nouvelle offre au participant. */
  const renegotiate = useCallback(
    async (peerId: string, pc: RTCPeerConnection) => {
      const description = await pc.createOffer();
      await pc.setLocalDescription(description);
      send(peerId, { type: "offer", sdp: description.sdp ?? "" });
    },
    [send],
  );

  /** Envoie l'écran à un participant : remplace la caméra (appel vidéo) ou ajoute une piste (appel vocal). */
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
      send(peerId, { type: "screen", sharing: true });
    },
    [renegotiate, send],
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
      // Caméra rétablie (appel vidéo) ; piste d'écran mise en pause, sans renégociation (appel vocal).
      await entry.sender.replaceTrack(entry.added ? null : camera).catch(() => {});
      if (!entry.added) screenSenders.current.delete(peerId);
      send(peerId, { type: "screen", sharing: false });
    }
  }, [send]);

  const startShare = useCallback(async () => {
    if (screenRef.current) return;
    const unavailable = shareUnavailableReason();
    if (unavailable) return flash(unavailable);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(screenShareOptions());
    } catch (error) {
      // Choix annulé dans la fenêtre du navigateur : rien à signaler.
      if ((error as Error).name !== "NotAllowedError") flash("Impossible de partager l'écran.");
      return;
    }
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    track.contentHint = "detail";
    // Bouton « Arrêter le partage » du navigateur.
    track.onended = () => void stopShare();
    screenRef.current = track;
    setScreenStream(stream);
    for (const [peerId, link] of linksRef.current) {
      if (link.pc.connectionState === "connected") await attachScreen(peerId, link.pc).catch((e) => console.error("[appel] partage", e));
    }
  }, [attachScreen, stopShare, flash]);

  const hangup = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    if (current.phase === "incoming") {
      socket?.emit("call:decline", { callId: current.callId });
      return cleanup(null);
    }
    leaveCall("Appel terminé");
  }, [socket, cleanup, leaveCall]);

  const startCall = useCallback(
    async (conversationId: string, video: boolean) => {
      if (!socket || callRef.current || starting) return;
      setStarting(true);
      const warning = await acquireMedia(video);
      if (warning) flash(warning);
      socket.emit("call:invite", { conversationId, video }, (result) => {
        setStarting(false);
        if (!result.ok) return cleanup(result.error);
        iceRef.current = result.iceServers;
        const first = result.invitees[0] ?? unknownParty("");
        setCall({
          callId: result.callId,
          conversationId,
          video,
          group: result.group,
          title: result.group ? result.title : first.name,
          party: first,
          invitees: result.invitees,
          direction: "out",
          phase: "outgoing",
          connectedAt: null,
        });
        tone("ringback");
      });
    },
    [socket, starting, cleanup, flash, setCall],
  );

  /** Décroche (appel entrant) ou rejoint un appel de groupe en cours. */
  const join = useCallback(
    async (callId: string, video: boolean, incoming: CurrentCall | null) => {
      if (!socket) return;
      tone(null);
      navigator.vibrate?.(0);
      // Jamais de refus faute de micro/caméra : la personne rejoint au moins en écoute seule.
      const warning = await acquireMedia(video);
      if (warning) flash(warning);
      if (incoming) setCall({ ...incoming, phase: "connecting" });
      socket.emit("call:join", { callId }, (result) => {
        if (!result.ok) return cleanup(result.error);
        iceRef.current = result.iceServers;
        const first = result.peers[0]?.party ?? incoming?.party ?? unknownParty("");
        setCall({
          callId,
          conversationId: result.conversationId,
          video: result.video,
          group: result.group,
          title: result.group ? result.title : (incoming?.party.name ?? first.name),
          party: incoming?.party ?? first,
          invitees: [],
          direction: incoming ? "in" : "out",
          phase: "connecting",
          connectedAt: null,
        });
        for (const peer of result.peers) createLink(peer.peerId, peer.party, true);
      });
    },
    [socket, cleanup, setCall, createLink, flash],
  );

  const accept = () => {
    const current = callRef.current;
    if (current) void join(current.callId, current.video, current);
  };

  const joinCall = useCallback(
    async (status: CallStatus) => {
      if (callRef.current || starting) return;
      setStarting(true);
      await join(status.callId, status.video, null);
      setStarting(false);
    },
    [join, starting],
  );

  const requestStatus = useCallback(
    (conversationId: string) => {
      socket?.emit("call:status", { conversationId }, (status) =>
        setActiveCalls((map) => {
          const next = { ...map };
          if (status) next[conversationId] = status;
          else delete next[conversationId];
          return next;
        }),
      );
    },
    [socket],
  );

  useSocketEvent("call:incoming", (payload) => {
    if (callRef.current) return;
    setCall({
      callId: payload.callId,
      conversationId: payload.conversationId,
      video: payload.video,
      group: payload.title !== null,
      title: payload.title ?? payload.from.name,
      party: payload.from,
      invitees: [],
      direction: "in",
      phase: "incoming",
      connectedAt: null,
    });
    tone("ringtone");
    navigator.vibrate?.([400, 200, 400, 200, 400]);
  });

  useSocketEvent("call:peer-joined", ({ callId, peer }: { callId: string; peer: CallPeer }) => {
    const current = callRef.current;
    if (!current || current.callId !== callId) return;
    tone(null);
    if (current.phase === "outgoing") setCall({ ...current, phase: "connecting" });
    // Le nouveau venu envoie l'offre ; on prépare la liaison pour la recevoir.
    createLink(peer.peerId, peer.party, false);
  });

  useSocketEvent("call:peer-left", ({ callId, peerId }) => {
    if (callRef.current?.callId === callId) closePeer(peerId);
  });

  useSocketEvent("call:signal", ({ callId, from, data }) => {
    if (callRef.current?.callId === callId) void handleSignal(from, data);
  });

  useSocketEvent("call:ended", ({ callId, reason }) => {
    const current = callRef.current;
    if (!current || current.callId !== callId) return;
    // Celui qui n'a pas décroché n'a pas besoin d'un message « pas de réponse ».
    cleanup(current.phase === "incoming" ? (reason === "missed" ? "Appel manqué" : null) : END_MESSAGES[reason]);
  });

  useSocketEvent("call:status", ({ conversationId, status }) =>
    setActiveCalls((map) => {
      const next = { ...map };
      if (status) next[conversationId] = status;
      else delete next[conversationId];
      return next;
    }),
  );

  // Socket perdu en cours d'appel : le serveur retire ce participant, on libère micro et caméra.
  useSocketEvent("session:revoked", () => cleanup(null));
  useEffect(() => {
    if (!socket) return;
    const onDisconnect = () => callRef.current && cleanup("Appel interrompu (connexion perdue)");
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("disconnect", onDisconnect);
    };
  }, [socket, cleanup]);

  useEffect(() => () => cleanup(null), [cleanup]);

  const toggleMic = () => {
    const next = !micOn;
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };
  const toggleCam = () => {
    const next = !camOn;
    localRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
  };

  return (
    <CallContext value={{ call, busy: call !== null || starting, startCall, joinCall, activeCalls, requestStatus }}>
      {children}
      {call?.phase === "incoming" && <IncomingCall call={call} onAccept={accept} onDecline={hangup} />}
      {call && call.phase !== "incoming" && (
        <CallScreen
          call={call}
          peers={peers}
          localStream={localStream}
          micOn={micOn}
          camOn={camOn}
          minimized={minimized}
          onToggleMic={toggleMic}
          onToggleCam={toggleCam}
          screenStream={screenStream}
          onToggleShare={() => void (screenStream ? stopShare() : startShare())}
          onMinimize={setMinimized}
          onHangup={hangup}
        />
      )}
      {/* Audio distant toujours monté : il continue de jouer quand la fenêtre d'appel est réduite. */}
      {peers.map((p) => p.stream && <audio key={p.peerId} ref={bindStream(p.stream)} autoPlay hidden />)}
      {notice && (
        <div className="fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-full border border-line bg-elevated px-4 py-2 text-sm shadow-[var(--shadow-pop)] md:bottom-8" role="status">
          {notice}
        </div>
      )}
    </CallContext>
  );
}

export function useCall(): CallContextValue {
  const value = use(CallContext);
  if (!value) throw new Error("useCall doit être utilisé dans CallProvider");
  return value;
}

/** Appel en cours dans la conversation (pour afficher « Rejoindre ») ; interroge le serveur à l'ouverture. */
export function useConversationCall(conversationId: string): CallStatus | null {
  const { activeCalls, requestStatus } = useCall();
  useEffect(() => requestStatus(conversationId), [conversationId, requestStatus]);
  return activeCalls[conversationId] ?? null;
}

function CallTimer({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="tabular-nums">{formatClock((now - since) / 1000)}</span>;
}

function statusText(call: CurrentCall, peerCount: number) {
  if (call.phase === "active" && call.connectedAt) {
    return (
      <>
        <CallTimer since={call.connectedAt} />
        {call.group && ` · ${peerCount + 1} participants`}
      </>
    );
  }
  if (call.phase === "outgoing") return call.group ? "Appel du groupe en cours…" : "Appel en cours…";
  return "Connexion…";
}

function IncomingCall({ call, onAccept, onDecline }: { call: CurrentCall; onAccept: () => void; onDecline: () => void }) {
  const kind = call.video ? "Appel vidéo" : "Appel vocal";
  return (
    <div className="fixed inset-x-3 top-3 z-[60] mx-auto max-w-sm rounded-3xl border border-line bg-elevated p-5 shadow-[var(--shadow-pop)] md:inset-x-auto md:right-6 md:top-6" role="alertdialog" aria-label={`${kind} entrant de ${call.party.name}`}>
      <div className="flex items-center gap-4">
        <span className="relative">
          <span className="absolute inset-0 animate-ping rounded-xl bg-brand/30" aria-hidden />
          <Avatar name={call.party.name} color={call.party.avatarColor} src={call.party.avatarUrl} size="lg" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{call.group ? call.title : call.party.name}</p>
          <p className="text-sm text-muted">{call.group ? `${call.party.name} · ${kind.toLowerCase()} de groupe…` : `${kind} entrant…`}</p>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button onClick={onDecline} className="btn bg-danger text-white hover:bg-danger/85">
          <PhoneOff className="size-4" /> Refuser
        </button>
        <button onClick={onAccept} className="btn bg-success text-white hover:bg-success/85">
          {call.video ? <Video className="size-4" /> : <Phone className="size-4" />} {call.group ? "Rejoindre" : "Accepter"}
        </button>
      </div>
    </div>
  );
}

/** Bouton rond de l'appel, avec sa légende ; `unavailable` : grisé, la raison s'affiche au survol. */
function RoundButton({ onClick, label, caption, active = true, danger, unavailable, children }: {
  onClick: () => void;
  label: string;
  caption: string;
  active?: boolean;
  danger?: boolean;
  unavailable?: string | null;
  children: ReactNode;
}) {
  return (
    <button onClick={onClick} aria-label={unavailable ? `${label} (indisponible)` : label} title={unavailable ?? label} className="group flex w-16 flex-col items-center gap-1.5">
      <span
        className={`inline-flex size-14 items-center justify-center rounded-full transition ${
          unavailable
            ? "bg-white/5 text-white/35"
            : danger
              ? "bg-danger text-white group-hover:bg-danger/85"
              : active
                ? "bg-white/10 text-white group-hover:bg-white/20"
                : "bg-white text-canvas group-hover:bg-white/85"
        }`}
      >
        {children}
      </span>
      <span className={`text-[11px] ${unavailable ? "text-white/35" : "text-white/75"}`}>{caption}</span>
    </button>
  );
}

const hasVideo = (stream: MediaStream | null) => !!stream && stream.getVideoTracks().some((t) => t.readyState === "live");

/** Vignette d'un participant : sa vidéo, ou son avatar en appel vocal / caméra coupée. */
function Tile({ party, stream, video, muted, mirrored, label, waiting }: {
  party: CallParty;
  stream: MediaStream | null;
  video: boolean;
  muted?: boolean;
  mirrored?: boolean;
  label: string;
  waiting?: boolean;
}) {
  const showVideo = video && hasVideo(stream);
  return (
    <div className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-2xl bg-white/5">
      {showVideo ? (
        <video ref={bindStream(stream)} autoPlay playsInline muted={muted ?? true} className={`absolute inset-0 size-full object-cover ${mirrored ? "-scale-x-100" : ""}`} />
      ) : (
        <span className={waiting ? "animate-pulse" : ""}>
          <Avatar name={party.name} color={party.avatarColor} src={party.avatarUrl} size="xl" />
        </span>
      )}
      <span className="absolute bottom-2 left-2 max-w-[85%] truncate rounded-lg bg-black/50 px-2 py-0.5 text-xs">{label}</span>
    </div>
  );
}

function CallScreen({
  call,
  peers,
  localStream,
  micOn,
  camOn,
  minimized,
  onToggleMic,
  onToggleCam,
  onMinimize,
  onHangup,
  screenStream,
  onToggleShare,
}: {
  call: CurrentCall;
  peers: RemotePeer[];
  localStream: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  minimized: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onMinimize: (minimized: boolean) => void;
  onHangup: () => void;
  /** Écran partagé par l'utilisateur (null si aucun partage). */
  screenStream: MediaStream | null;
  onToggleShare: () => void;
}) {
  const avatarParty = call.group ? { ...call.party, name: call.title } : (peers[0]?.party ?? call.party);
  const sharing = screenStream !== null;
  const presenter = peers.find((p) => p.presenting && hasVideo(p.stream));
  const shareBlocked = shareUnavailableReason();
  // Sans micro (refusé, absent ou page non sécurisée) : la personne écoute seulement.
  const listenOnly = !!localStream && localStream.getAudioTracks().length === 0;
  const myLabel = listenOnly ? "Vous · écoute seule" : micOn ? "Vous" : "Vous · micro coupé";
  const listenOnlyChip = listenOnly && (
    <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-amber/20 px-2 py-0.5 text-xs text-amber" title="Micro refusé, absent ou page non sécurisée (HTTPS requis)">
      <MicOff className="size-3.5" /> Écoute seule : votre micro est indisponible
    </span>
  );

  if (minimized) {
    return (
      <div className="fixed right-3 bottom-24 z-[55] flex items-center gap-3 rounded-2xl border border-line bg-elevated p-2.5 pr-3 shadow-[var(--shadow-pop)] md:right-6 md:bottom-6" role="region" aria-label="Appel en cours">
        <button onClick={() => onMinimize(false)} className="flex items-center gap-3 text-left" aria-label="Agrandir l'appel">
          <Avatar name={avatarParty.name} color={avatarParty.avatarColor} src={call.group ? null : avatarParty.avatarUrl} group={call.group} size="sm" />
          <span className="min-w-0">
            <span className="block max-w-36 truncate text-sm font-medium">{call.title}</span>
            <span className="flex items-center gap-1 text-xs text-success">
              {(sharing || presenter) && <MonitorUp className="size-3.5" aria-label="Partage d'écran en cours" />}
              {statusText(call, peers.length)}
            </span>
          </span>
          <Maximize2 className="size-4 text-muted" />
        </button>
        <button onClick={onToggleMic} className={`icon-btn size-9 ${micOn ? "" : "bg-white text-canvas hover:bg-white/85"}`} aria-label={micOn ? "Couper le micro" : "Réactiver le micro"}>
          {micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
        </button>
        <button onClick={onHangup} className="inline-flex size-9 items-center justify-center rounded-xl bg-danger text-white hover:bg-danger/85" aria-label="Raccrocher">
          <PhoneOff className="size-4" />
        </button>
      </div>
    );
  }

  // Mode scène : l'écran partagé en grand, les participants en vignettes.
  if (sharing || presenter) {
    const me = { id: "me", name: "Vous", avatarColor: "#64748b", avatarUrl: null };
    return (
      <div className="pt-safe pb-safe fixed inset-0 z-[55] flex flex-col bg-[#0d0c12] text-white" role="dialog" aria-modal="true" aria-label={`Appel : ${call.title}`}>
        <div className="flex items-start gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 truncate text-lg font-semibold">
              {call.group && <Users className="size-5 shrink-0 text-white/70" />} {call.title}
            </p>
            <p className="text-sm text-white/70">
              {call.video ? "Appel vidéo" : "Appel vocal"} · {statusText(call, peers.length)}
            </p>
            {listenOnlyChip}
          </div>
          <button onClick={() => onMinimize(true)} className="inline-flex size-10 items-center justify-center rounded-xl text-white/80 hover:bg-white/10" aria-label="Réduire l'appel">
            <Minimize2 className="size-5" />
          </button>
        </div>

        <div className="relative mx-3 flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
          {/* Son propre écran n'est jamais réaffiché : la capture se filmerait elle-même (effet miroir). */}
          {sharing ? (
            <div className="flex flex-col items-center px-6 text-center" role="status">
              <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-success/15 text-success">
                <MonitorUp className="size-7" />
              </span>
              <p className="mt-3 font-semibold">Vous présentez votre écran</p>
              <p className="mt-1 text-sm text-white/65">Les participants le voient. Il n&apos;est pas réaffiché ici, pour éviter l&apos;effet miroir.</p>
              <button onClick={onToggleShare} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-danger px-3 py-1.5 text-sm font-medium hover:bg-danger/85">
                <ScreenShareOff className="size-4" /> Arrêter le partage
              </button>
            </div>
          ) : (
            <>
              <video ref={bindStream(presenter?.stream ?? null)} autoPlay playsInline muted className="absolute inset-0 size-full object-contain" />
              <span className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-xl bg-black/60 px-3 py-1.5 text-sm backdrop-blur">
                <MonitorUp className="size-4 text-success" />
                {`Écran de ${presenter!.party.name}`}
              </span>
            </>
          )}
        </div>

        <div className="flex gap-2 overflow-x-auto px-3 pt-3 [scrollbar-width:none]">
          {peers.map((p) => (
            <div key={p.peerId} className="grid h-24 w-36 shrink-0">
              <Tile
                party={p.party}
                stream={p.stream}
                video={call.video && !p.presenting}
                label={p.presenting ? `${p.party.name} · présente` : p.party.name}
                waiting={!p.connected}
              />
            </div>
          ))}
          <div className="grid h-24 w-36 shrink-0">
            <Tile party={me} stream={call.video && camOn ? localStream : null} video={call.video} mirrored label={myLabel} />
          </div>
        </div>

        <div className="flex items-center justify-center gap-4 px-5 pt-4 pb-8">
          <RoundButton onClick={onToggleMic} label={micOn ? "Couper le micro" : "Réactiver le micro"} caption={micOn ? "Micro" : "Muet"} active={micOn}>
            {micOn ? <Mic className="size-6" /> : <MicOff className="size-6" />}
          </RoundButton>
          {call.video && (
            <RoundButton onClick={onToggleCam} label={camOn ? "Couper la caméra" : "Réactiver la caméra"} caption="Caméra" active={camOn}>
              {camOn ? <Video className="size-6" /> : <VideoOff className="size-6" />}
            </RoundButton>
          )}
          {/* Une seule présentation à la fois : pas de bouton pendant qu'un autre participant présente. */}
          {(sharing || !presenter) && (
            <RoundButton onClick={onToggleShare} label={sharing ? "Arrêter le partage d'écran" : "Partager l'écran"} caption={sharing ? "Arrêter" : "Partager"} active={!sharing} unavailable={shareBlocked}>
              {sharing ? <ScreenShareOff className="size-6" /> : <ScreenShare className="size-6" />}
            </RoundButton>
          )}
          <RoundButton onClick={onHangup} label="Raccrocher" caption="Raccrocher" danger>
            <PhoneOff className="size-6" />
          </RoundButton>
        </div>
      </div>
    );
  }

  const oneToOne = !call.group && peers.length <= 1;
  const remote = peers[0];
  // Grille : 1 à 2 personnes côte à côte, puis 2 colonnes (mobile) ou 3 (ordinateur).
  const tiles = peers.length + 1;
  const grid = tiles <= 2 ? "grid-cols-1 md:grid-cols-2" : tiles <= 4 ? "grid-cols-2" : "grid-cols-2 md:grid-cols-3";

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-[55] flex flex-col bg-[#0d0c12] text-white" role="dialog" aria-modal="true" aria-label={`Appel : ${call.title}`}>
      {oneToOne ? (
        call.video && remote && hasVideo(remote.stream) ? (
          <video ref={bindStream(remote.stream)} autoPlay playsInline muted className="absolute inset-0 size-full object-contain" />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <span className="relative">
              {call.phase !== "active" && <span className="absolute -inset-3 animate-ping rounded-2xl bg-brand/20" aria-hidden />}
              <Avatar name={avatarParty.name} color={avatarParty.avatarColor} src={avatarParty.avatarUrl} size="xl" />
            </span>
          </div>
        )
      ) : null}

      <div className="relative flex items-start gap-3 bg-gradient-to-b from-black/60 to-transparent px-5 pt-5 pb-6">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate text-lg font-semibold">
            {call.group && <Users className="size-5 shrink-0 text-white/70" />} {call.title}
          </p>
          <p className="text-sm text-white/70">
            {call.video ? "Appel vidéo" : "Appel vocal"} · {statusText(call, peers.length)}
          </p>
          {listenOnlyChip}
        </div>
        <button onClick={() => onMinimize(true)} className="inline-flex size-10 items-center justify-center rounded-xl text-white/80 hover:bg-white/10" aria-label="Réduire l'appel">
          <Minimize2 className="size-5" />
        </button>
      </div>

      {!oneToOne && (
        <div className={`relative grid min-h-0 flex-1 auto-rows-fr gap-2 px-3 ${grid}`}>
          {peers.length === 0 && call.phase === "outgoing"
            ? call.invitees.slice(0, 5).map((party) => <Tile key={party.id} party={party} stream={null} video={false} label={`${party.name} · sonne…`} waiting />)
            : peers.map((p) => <Tile key={p.peerId} party={p.party} stream={p.stream} video={call.video} label={p.connected ? p.party.name : `${p.party.name} · connexion…`} waiting={!p.connected} />)}
          <Tile party={{ id: "me", name: "Vous", avatarColor: "#64748b", avatarUrl: null }} stream={call.video && camOn ? localStream : null} video={call.video} mirrored label={myLabel} />
        </div>
      )}

      {oneToOne && call.video && localStream && localStream.getVideoTracks().length > 0 && (
        <video
          ref={bindStream(localStream)}
          autoPlay
          playsInline
          muted
          className={`absolute right-4 bottom-32 z-10 aspect-[3/4] w-28 rounded-2xl bg-black object-cover shadow-[var(--shadow-pop)] -scale-x-100 md:w-44 ${camOn ? "" : "opacity-0"}`}
        />
      )}

      <div className={`relative flex items-center justify-center gap-4 bg-gradient-to-t from-black/70 to-transparent px-5 pt-6 pb-8 ${oneToOne ? "mt-auto" : ""}`}>
        <RoundButton onClick={onToggleMic} label={micOn ? "Couper le micro" : "Réactiver le micro"} caption={micOn ? "Micro" : "Muet"} active={micOn}>
          {micOn ? <Mic className="size-6" /> : <MicOff className="size-6" />}
        </RoundButton>
        {call.video && (
          <RoundButton onClick={onToggleCam} label={camOn ? "Couper la caméra" : "Réactiver la caméra"} caption="Caméra" active={camOn}>
            {camOn ? <Video className="size-6" /> : <VideoOff className="size-6" />}
          </RoundButton>
        )}
        {/* Visible dès la sonnerie : l'écran sera transmis à chaque participant qui décroche. */}
        <RoundButton onClick={onToggleShare} label="Partager l'écran" caption="Partager" unavailable={shareBlocked}>
          <ScreenShare className="size-6" />
        </RoundButton>
        <RoundButton onClick={onHangup} label="Raccrocher" caption="Raccrocher" danger>
          <PhoneOff className="size-6" />
        </RoundButton>
      </div>
    </div>
  );
}
