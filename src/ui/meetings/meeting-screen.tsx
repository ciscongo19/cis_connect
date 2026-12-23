"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, Copy, Crown, Hand, Link2, Lock, MessageSquareOff, MessageSquareText, Mic, MicOff, MonitorUp, PhoneOff, ScreenShare, ScreenShareOff, SendHorizontal, Settings2, SmilePlus, UserMinus, UserPlus, Users, Video, VideoOff, X } from "lucide-react";
import { MAX_MEETING_CHAT_LENGTH, MEETING_REACTIONS } from "@/modules/meetings/domain/meeting";
import type { MeetingParticipant } from "@/realtime/events";
import { shareUnavailableReason } from "@/ui/calls/call-provider";
import { Avatar } from "@/ui/components/avatar";
import { copyText } from "@/ui/lib/clipboard";
import { formatTime } from "@/ui/lib/format";
import { formatClock } from "@/ui/messaging/voice";
import { bestTileWidth, TILE_GAP, TILE_RATIO } from "./gallery-layout";
import type { MeetingRoomApi, RemoteParticipant } from "./use-meeting-room";

type SidePanel = "chat" | "people" | null;

const bindStream = (stream: MediaStream | null) => (el: HTMLMediaElement | null) => {
  if (el && el.srcObject !== stream) el.srcObject = stream;
};

const hasLiveVideo = (stream: MediaStream | null) => !!stream && stream.getVideoTracks().some((t) => t.readyState === "live");

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="tabular-nums">{formatClock((now - since) / 1000)}</span>;
}

function Control({ onClick, label, caption, active = true, danger, highlighted, disabled, badge, children }: {
  onClick: () => void;
  label: string;
  caption: string;
  active?: boolean;
  danger?: boolean;
  highlighted?: boolean;
  disabled?: boolean;
  badge?: number;
  children: ReactNode;
}) {
  return (
    <button onClick={onClick} disabled={disabled} aria-label={label} aria-pressed={highlighted} title={label} className="group flex min-w-0 flex-1 flex-col items-center gap-1 disabled:cursor-not-allowed disabled:opacity-40 sm:w-16 sm:flex-none">
      <span
        className={`relative inline-flex size-9 items-center justify-center rounded-full transition min-[360px]:size-10 sm:size-12 ${
          danger
            ? "bg-danger text-white group-hover:bg-danger/85"
            : highlighted
              ? "bg-brand text-white"
              : active
                ? "bg-white/10 text-white group-hover:bg-white/20"
                : "bg-white text-black group-hover:bg-white/85"
        }`}
      >
        {children}
        {!!badge && <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-amber px-1 text-center text-[11px] leading-5 font-semibold text-black">{badge}</span>}
      </span>
      <span className="hidden max-w-full truncate text-[11px] text-white/75 sm:block">{caption}</span>
    </button>
  );
}

function Tile({ participant, stream, showVideo, mirrored, label, onExpel }: { participant: MeetingParticipant; stream: MediaStream | null; showVideo: boolean; mirrored?: boolean; label: string; onExpel?: () => void }) {
  return (
    <div className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-2xl bg-white/5 ring-1 ring-white/10">
      {showVideo && hasLiveVideo(stream) ? (
        <video ref={bindStream(stream)} autoPlay playsInline muted className={`absolute inset-0 size-full object-cover ${mirrored ? "-scale-x-100" : ""}`} />
      ) : (
        <Avatar name={participant.party.name} color={participant.party.avatarColor} src={participant.party.avatarUrl} size="xl" />
      )}
      <span className="absolute bottom-2 left-2 inline-flex max-w-[85%] items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-xs backdrop-blur">
        {!participant.mic && <MicOff className="size-3.5 shrink-0 text-danger" aria-label="Micro coupé" />}
        <span className="truncate">{label}</span>
      </span>
      {onExpel && (
        <button className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-xs backdrop-blur hover:bg-danger" onClick={onExpel} title={`Expulser ${participant.party.name}`} aria-label={`Expulser ${participant.party.name}`}>
          <UserMinus className="size-3.5" /> Expulser
        </button>
      )}
      {participant.hand !== null && (
        <span className="absolute top-2 right-2 inline-flex size-8 items-center justify-center rounded-full bg-amber text-black" title="Main levée">
          <Hand className="size-4" aria-label="Main levée" />
        </span>
      )}
    </div>
  );
}

/** Vignettes centrées, recalculées quand la place change (panneau ouvert, rotation du téléphone). */
function Gallery({ count, children }: { count: number; children: (style: { width: number; height: number }) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const width = bestTileWidth(count, size.width, size.height);
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-wrap content-center items-center justify-center overflow-hidden" style={{ gap: TILE_GAP }}>
      {width > 0 && children({ width, height: Math.floor(width / TILE_RATIO) })}
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{label}</span>
        <span className="block text-[11px] text-white/55">{hint}</span>
      </span>
      <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function PeopleBadges({ participant }: { participant: MeetingParticipant }) {
  return (
    <>
      {participant.host && (
        <span className="inline-flex items-center gap-1 text-[11px] text-gold">
          <Crown className="size-3" /> Organisateur
        </span>
      )}
      {participant.guest && <span className="text-[11px] text-sky">Invité externe</span>}
    </>
  );
}

function PeoplePanel({ room, code, isHost, onExpel }: { room: MeetingRoomApi; code: string; isHost: boolean; onExpel: (peerId: string) => void }) {
  const everyone: MeetingParticipant[] = [...(room.self ? [room.self] : []), ...room.peers];
  // Mains levées d'abord, dans l'ordre où elles se sont levées.
  const ordered = [...everyone].sort((a, b) => (a.hand ?? Infinity) - (b.hand ?? Infinity));
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const copy = async (kind: "link" | "code") => {
    if (await copyText(kind === "link" ? `${window.location.origin}/reunions/${code}` : code)) {
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    }
  };

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-3">
      <section className="rounded-xl bg-white/5 p-3">
        <p className="mb-2 text-xs font-medium text-white/70">Inviter des personnes, même hors de l&apos;entreprise</p>
        <p className="mb-2 font-mono text-sm tracking-wide">{code}</p>
        <div className="grid grid-cols-2 gap-2">
          <button className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 py-2 text-xs hover:bg-white/20" onClick={() => void copy("link")}>
            {copied === "link" ? <Check className="size-3.5 text-success" /> : <Link2 className="size-3.5" />} {copied === "link" ? "Copié" : "Copier le lien"}
          </button>
          <button className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 py-2 text-xs hover:bg-white/20" onClick={() => void copy("code")}>
            {copied === "code" ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />} {copied === "code" ? "Copié" : "Copier le code"}
          </button>
        </div>
      </section>

      {isHost && room.lobby.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold text-amber">Salle d&apos;attente ({room.lobby.length})</h3>
          <ul className="space-y-1.5">
            {room.lobby.map((guest) => (
              <li key={guest.peerId} className="flex items-center gap-2 rounded-xl bg-amber/10 px-2.5 py-2">
                <UserPlus className="size-4 shrink-0 text-amber" />
                <span className="min-w-0 flex-1 truncate text-sm">{guest.name}</span>
                <button className="rounded-lg bg-success px-2.5 py-1 text-xs font-medium text-white hover:bg-success/85" onClick={() => room.admit(guest.peerId, true)}>Admettre</button>
                <button className="rounded-lg bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20" onClick={() => room.admit(guest.peerId, false)}>Refuser</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-white/70">Dans la réunion ({everyone.length})</h3>
          {isHost && (
            <button className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] hover:bg-white/20" onClick={() => room.mute(null)}>
              <MicOff className="size-3" /> Couper tous les micros
            </button>
          )}
        </div>
        <ul className="space-y-0.5">
          {ordered.map((p) => {
            const mine = p.peerId === room.self?.peerId;
            return (
              <li key={p.peerId} className="flex items-center gap-2 rounded-xl px-1.5 py-1.5 hover:bg-white/5">
                <Avatar name={p.party.name} color={p.party.avatarColor} src={p.party.avatarUrl} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{mine ? `${p.party.name} (vous)` : p.party.name}</span>
                  <PeopleBadges participant={p} />
                </span>
                {p.hand !== null &&
                  (isHost && !mine ? (
                    <button className="inline-flex size-7 items-center justify-center rounded-lg bg-amber text-black" onClick={() => room.lowerHand(p.peerId)} title={`Baisser la main de ${p.party.name}`} aria-label={`Baisser la main de ${p.party.name}`}>
                      <Hand className="size-3.5" />
                    </button>
                  ) : (
                    <Hand className="size-4 text-amber" aria-label="Main levée" />
                  ))}
                {isHost && !mine ? (
                  <>
                    <button
                      className={`inline-flex size-7 items-center justify-center rounded-lg ${p.mic ? "bg-white/10 hover:bg-white/20" : "text-white/40"}`}
                      disabled={!p.mic}
                      onClick={() => room.mute(p.peerId)}
                      title={p.mic ? `Couper le micro de ${p.party.name}` : "Micro déjà coupé"}
                      aria-label={p.mic ? `Couper le micro de ${p.party.name}` : `Micro de ${p.party.name} coupé`}
                    >
                      {p.mic ? <Mic className="size-3.5" /> : <MicOff className="size-3.5" />}
                    </button>
                    {!p.host && (
                      <button
                        className="inline-flex size-7 items-center justify-center rounded-lg text-white/60 hover:bg-danger/20 hover:text-danger"
                        onClick={() => onExpel(p.peerId)}
                        title={`Expulser ${p.party.name}`}
                        aria-label={`Expulser ${p.party.name}`}
                      >
                        <UserMinus className="size-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  !p.mic && <MicOff className="size-3.5 text-white/40" aria-label="Micro coupé" />
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {isHost && (
        <section>
          <h3 className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-white/70">
            <Settings2 className="size-3.5" /> Réglages de la réunion
          </h3>
          <Toggle label="Réactions emoji" hint="Les participants peuvent envoyer des emojis." checked={room.settings.reactionsEnabled} onChange={(reactionsEnabled) => room.updateSettings({ reactionsEnabled })} />
          <Toggle label="Discussion" hint="Les participants peuvent écrire dans le chat." checked={room.settings.chatEnabled} onChange={(chatEnabled) => room.updateSettings({ chatEnabled })} />
          <Toggle label="Invités externes" hint="Les personnes sans compte peuvent demander à entrer." checked={room.settings.allowGuests} onChange={(allowGuests) => room.updateSettings({ allowGuests })} />
        </section>
      )}
    </div>
  );
}

function ChatPanel({ room, isHost }: { room: MeetingRoomApi; isHost: boolean }) {
  const [text, setText] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const blocked = !room.settings.chatEnabled && !isHost;

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [room.chat.length]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || blocked) return;
    room.sendChat(text);
    setText("");
  };

  return (
    <>
      <p className="mx-3 mt-2 flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-white/60">
        <Lock className="size-3 shrink-0" /> Visible par les participants présents, non conservé après la réunion.
      </p>
      <ul ref={list} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite" aria-label="Discussion de la réunion">
        {room.chat.length === 0 && <li className="py-8 text-center text-sm text-white/50">Aucun message pour l&apos;instant.</li>}
        {room.chat.map((m) => (
          <li key={m.id}>
            <p className="flex items-baseline gap-1.5 text-xs">
              <span className="max-w-[70%] truncate font-semibold">{m.peerId === room.self?.peerId ? "Vous" : m.name}</span>
              {m.guest && <span className="text-[10px] text-sky">invité</span>}
              <span className="text-[10px] text-white/45">{formatTime(m.at)}</span>
            </p>
            <p className="mt-0.5 text-sm break-words whitespace-pre-wrap text-white/90">{m.text}</p>
          </li>
        ))}
      </ul>
      {blocked ? (
        <p className="flex items-center justify-center gap-2 border-t border-white/10 p-3 text-xs text-white/55">
          <MessageSquareOff className="size-4" /> L&apos;organisateur a désactivé la discussion.
        </p>
      ) : (
        <form onSubmit={submit} className="flex items-center gap-2 border-t border-white/10 p-3">
          <input
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-brand focus:outline-none"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MAX_MEETING_CHAT_LENGTH}
            placeholder="Écrire à tous…"
            aria-label="Message à tous les participants"
          />
          <button className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand text-white disabled:opacity-40" disabled={!text.trim()} aria-label="Envoyer">
            <SendHorizontal className="size-4" />
          </button>
        </form>
      )}
    </>
  );
}

/** Écran de réunion, en plein écran : grille ou présentation, chat, participants, commandes. */
export function MeetingScreen({ room, code, title }: { room: MeetingRoomApi; code: string; title: string }) {
  const [panel, setPanel] = useState<SidePanel>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [expellingId, setExpellingId] = useState<string | null>(null);
  const [readCount, setReadCount] = useState(0);
  const me = room.self;
  const isHost = me?.host === true;

  // Messages lus : tout ce qui est arrivé tant que le panneau de discussion est ouvert.
  const seen = panel === "chat" ? room.chat.length : readCount;
  if (seen !== readCount) setReadCount(seen);
  const unread = Math.max(0, room.chat.length - seen);

  if (!me) return null;

  const presenter = room.peers.find((p) => p.presenting && hasLiveVideo(p.stream));
  const sharing = room.screenStream !== null;
  const shareBlocked = shareUnavailableReason();
  const reactionsBlocked = !room.settings.reactionsEnabled && !isHost;
  const raised = me.hand !== null;
  const hands = [me, ...room.peers].filter((p) => p.hand !== null).length;
  const self = { ...me, mic: room.mic };
  const myLabel = room.localStream && room.localStream.getAudioTracks().length === 0 ? "Vous · écoute seule" : "Vous";
  const tiles = room.peers.length + 1;
  const togglePanel = (next: Exclude<SidePanel, null>) => setPanel((current) => (current === next ? null : next));
  // Parti entre-temps : la confirmation disparaît avec lui.
  const expelling = room.peers.find((p) => p.peerId === expellingId);
  const expelAction = (p: MeetingParticipant) => (isHost && !p.host ? () => setExpellingId(p.peerId) : undefined);
  const peerTile = (p: RemoteParticipant) => <Tile participant={p} stream={p.stream} showVideo={p.cam || p.presenting} label={p.connected ? p.party.name : `${p.party.name} · connexion…`} onExpel={expelAction(p)} />;
  const lastMessage = room.chat.at(-1);
  // Chat fermé : le dernier message reste visible tant qu'il n'est pas lu.
  const chatPreview = unread > 0 && lastMessage && lastMessage.peerId !== me.peerId ? lastMessage : null;

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-[55] flex flex-col bg-[#0d0c12] text-white" role="main" aria-label={`Réunion : ${title}`}>
      {/* Son de chaque participant : toujours monté, quel que soit l'affichage. */}
      {room.peers.map((p) => p.stream && <audio key={p.peerId} ref={bindStream(p.stream)} autoPlay hidden />)}

      <header className="flex items-center gap-3 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{title}</p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-white/65">
            {room.connectedAt && <Clock since={room.connectedAt} />}· {tiles} participant{tiles > 1 ? "s" : ""}
            {hands > 0 && <span className="inline-flex items-center gap-1 text-amber">· <Hand className="size-3" /> {hands}</span>}
          </p>
        </div>
      </header>

      {room.mediaWarning && <p className="mx-3 mb-2 rounded-lg bg-amber/15 px-3 py-1.5 text-xs text-amber">{room.mediaWarning}</p>}
      {isHost && room.lobby.length > 0 && panel !== "people" && (
        <div className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber/15 px-3 py-2 text-sm">
          <UserPlus className="size-4 shrink-0 text-amber" />
          <span className="min-w-0 flex-1 truncate">
            {room.lobby.length === 1 ? `${room.lobby[0].name} demande à entrer` : `${room.lobby.length} personnes demandent à entrer`}
          </span>
          {room.lobby.length === 1 && (
            <>
              <button className="rounded-lg bg-success px-2.5 py-1 text-xs font-medium text-white" onClick={() => room.admit(room.lobby[0].peerId, true)}>Admettre</button>
              <button className="rounded-lg bg-white/10 px-2.5 py-1 text-xs" onClick={() => room.admit(room.lobby[0].peerId, false)}>Refuser</button>
            </>
          )}
          {room.lobby.length > 1 && <button className="rounded-lg bg-white/10 px-2.5 py-1 text-xs" onClick={() => setPanel("people")}>Voir</button>}
        </div>
      )}

      {/* Son propre écran n'est jamais réaffiché : la capture se filmerait elle-même (effet miroir). */}
      {sharing && (
        <div className="mx-3 mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-success/15 px-3 py-2" role="status">
          <MonitorUp className="size-5 shrink-0 text-success" />
          <span className="min-w-0 flex-1 basis-56">
            <span className="block text-sm font-medium">Vous présentez votre écran</span>
            <span className="block text-xs text-white/65">Les participants le voient. Il n&apos;est pas réaffiché ici, pour éviter l&apos;effet miroir.</span>
          </span>
          <button className="inline-flex items-center gap-1.5 rounded-lg bg-danger px-3 py-1.5 text-xs font-medium text-white hover:bg-danger/85" onClick={() => void room.toggleShare()}>
            <ScreenShareOff className="size-3.5" /> Arrêter la présentation
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-2 px-3">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {presenter ? (
            <>
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
                <video ref={bindStream(presenter.stream)} autoPlay playsInline muted className="absolute inset-0 size-full object-contain" />
                <span className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-xl bg-black/60 px-3 py-1.5 text-sm backdrop-blur">
                  <MonitorUp className="size-4 text-success" /> {`Écran de ${presenter.party.name}`}
                </span>
              </div>
              <div className="flex h-24 shrink-0 gap-2 overflow-x-auto [scrollbar-width:none]">
                {room.peers.map((p) => (
                  <div key={p.peerId} className="grid h-full w-36 shrink-0">
                    <Tile participant={p} stream={p.stream} showVideo={p.cam && !p.presenting} label={p.party.name} onExpel={expelAction(p)} />
                  </div>
                ))}
                <div className="grid h-full w-36 shrink-0">
                  <Tile participant={self} stream={room.localStream} showVideo={room.cam} mirrored label={myLabel} />
                </div>
              </div>
            </>
          ) : (
            <Gallery count={tiles}>
              {(style) => (
                <>
                  {room.peers.map((p) => (
                    <div key={p.peerId} className="grid" style={style}>
                      {peerTile(p)}
                    </div>
                  ))}
                  <div className="grid" style={style}>
                    <Tile participant={self} stream={room.localStream} showVideo={room.cam} mirrored label={myLabel} />
                  </div>
                </>
              )}
            </Gallery>
          )}

          {/* Réactions : elles montent le long de la vidéo, au-dessus du nom affiché dans la vignette. */}
          <div className="pointer-events-none absolute bottom-12 left-3 flex flex-col-reverse items-start gap-1" aria-live="polite">
            {room.reactions.slice(-6).map((r) => (
              <span key={r.id} className="meeting-reaction inline-flex items-center gap-1.5 rounded-full bg-black/60 py-1 pr-3 pl-2 backdrop-blur">
                <span className="text-2xl leading-none">{r.emoji}</span>
                <span className="max-w-28 truncate text-xs">{r.name}</span>
              </span>
            ))}
          </div>

          {emojiOpen && !reactionsBlocked && (
            <div className="absolute inset-x-0 bottom-2 z-10 flex justify-center px-2">
              <div className="flex flex-wrap justify-center gap-1 rounded-2xl bg-[#2b2a36] p-1.5 shadow-[var(--shadow-pop)]" role="group" aria-label="Réactions">
                {MEETING_REACTIONS.map((emoji) => (
                  <button key={emoji} className="rounded-xl p-2 text-2xl leading-none transition hover:scale-110 hover:bg-white/10" onClick={() => room.react(emoji)} aria-label={`Réagir avec ${emoji}`}>
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}

          {room.notice && (
            <div className="pointer-events-none absolute inset-x-0 bottom-20 z-10 flex justify-center px-4">
              <p className="rounded-full bg-[#2b2a36] px-4 py-2 text-sm shadow-[var(--shadow-pop)]" role="status">{room.notice}</p>
            </div>
          )}

          {chatPreview && (
            <button
              className="absolute top-2 right-2 z-10 max-w-[min(20rem,calc(100%-1rem))] rounded-2xl bg-[#2b2a36] px-3 py-2 text-left shadow-[var(--shadow-pop)] transition hover:bg-[#34333f]"
              onClick={() => setPanel("chat")}
              aria-label={`Ouvrir la discussion : message de ${chatPreview.name}`}
            >
              <span className="block truncate text-xs font-semibold">{chatPreview.name}</span>
              <span className="line-clamp-2 text-sm break-words text-white/85">{chatPreview.text}</span>
            </button>
          )}
        </div>

        {panel && (
          <aside className="absolute inset-0 z-20 flex flex-col bg-[#16151d] md:static md:w-80 md:shrink-0 md:rounded-2xl md:ring-1 md:ring-white/10" aria-label={panel === "chat" ? "Discussion" : "Participants"}>
            <header className="flex items-center justify-between border-b border-white/10 py-2 pr-2 pl-4">
              <h2 className="text-sm font-semibold">{panel === "chat" ? "Discussion" : "Participants"}</h2>
              <button className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-white/10" onClick={() => setPanel(null)} aria-label="Fermer le panneau">
                <X className="size-4" />
              </button>
            </header>
            {panel === "chat" ? <ChatPanel room={room} isHost={isHost} /> : <PeoplePanel room={room} code={code} isHost={isHost} onExpel={setExpellingId} />}
          </aside>
        )}
      </div>

      {/* Commandes : code à gauche, réunion au centre, panneaux à droite ; sur téléphone, tout tient sur une rangée. */}
      <div className="flex items-start px-2 py-3 sm:justify-center sm:gap-2 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <span className="hidden self-center pl-2 font-mono text-xs text-white/55 lg:block">{code}</span>
        <div className="contents sm:flex sm:items-start sm:gap-2">
          <Control onClick={room.toggleMic} label={room.mic ? "Couper le micro" : "Réactiver le micro"} caption={room.mic ? "Micro" : "Muet"} active={room.mic}>
            {room.mic ? <Mic className="size-5" /> : <MicOff className="size-5" />}
          </Control>
          <Control onClick={room.toggleCam} label={room.cam ? "Couper la caméra" : "Réactiver la caméra"} caption="Caméra" active={room.cam}>
            {room.cam ? <Video className="size-5" /> : <VideoOff className="size-5" />}
          </Control>
          <Control onClick={() => void room.toggleShare()} label={sharing ? "Arrêter le partage d'écran" : shareBlocked ?? "Partager l'écran"} caption={sharing ? "Arrêter" : "Partager"} active={!sharing} disabled={!sharing && (!!presenter || !!shareBlocked)}>
            {sharing ? <ScreenShareOff className="size-5" /> : <ScreenShare className="size-5" />}
          </Control>
          <Control onClick={() => room.raiseHand(!raised)} label={raised ? "Baisser la main" : "Lever la main"} caption={raised ? "Baisser" : "Main"} highlighted={raised}>
            <Hand className="size-5" />
          </Control>
          <Control onClick={() => setEmojiOpen((o) => !o)} label={reactionsBlocked ? "Réactions désactivées par l'organisateur" : "Envoyer une réaction"} caption="Réagir" disabled={reactionsBlocked} highlighted={emojiOpen}>
            <SmilePlus className="size-5" />
          </Control>
          <Control onClick={() => (isHost ? setLeaving(true) : room.leave())} label="Quitter la réunion" caption="Quitter" danger>
            <PhoneOff className="size-5" />
          </Control>
        </div>
        <div className="contents sm:flex sm:items-start sm:gap-2 lg:justify-end">
          <Control onClick={() => togglePanel("chat")} label="Discussion" caption="Chat" highlighted={panel === "chat"} badge={unread}>
            <MessageSquareText className="size-5" />
          </Control>
          <Control onClick={() => togglePanel("people")} label="Participants" caption="Personnes" highlighted={panel === "people"} badge={isHost ? room.lobby.length : 0}>
            <Users className="size-5" />
          </Control>
        </div>
      </div>

      {expelling && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={`Expulser ${expelling.party.name}`}>
          <div className="w-full max-w-sm rounded-2xl bg-[#1e1d27] p-5">
            <p className="font-semibold break-words">Expulser {expelling.party.name} ?</p>
            <p className="mt-1 text-sm text-white/65">
              {expelling.guest ? "Cette personne quitte la réunion immédiatement. Si elle redemande à entrer, vous pourrez refuser." : "Cette personne quitte la réunion immédiatement et ne pourra plus revenir tant que la réunion n'est pas terminée."}
            </p>
            <div className="mt-4 grid gap-2">
              <button
                className="rounded-xl bg-danger py-2.5 text-sm font-medium text-white hover:bg-danger/85"
                onClick={() => {
                  room.remove(expelling.peerId);
                  setExpellingId(null);
                }}
              >
                Expulser
              </button>
              <button className="rounded-xl py-2 text-sm text-white/65 hover:text-white" onClick={() => setExpellingId(null)}>Annuler</button>
            </div>
          </div>
        </div>
      )}

      {leaving && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Quitter la réunion">
          <div className="w-full max-w-sm rounded-2xl bg-[#1e1d27] p-5">
            <p className="font-semibold">Quitter la réunion ?</p>
            <p className="mt-1 text-sm text-white/65">Si vous partez sans la terminer, les autres peuvent continuer, mais personne ne pourra admettre de nouveaux invités.</p>
            <div className="mt-4 grid gap-2">
              <button className="rounded-xl bg-danger py-2.5 text-sm font-medium text-white hover:bg-danger/85" onClick={room.endForAll}>Terminer pour tout le monde</button>
              <button className="rounded-xl bg-white/10 py-2.5 text-sm hover:bg-white/20" onClick={room.leave}>Quitter seulement</button>
              <button className="rounded-xl py-2 text-sm text-white/65 hover:text-white" onClick={() => setLeaving(false)}>Rester</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
