"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarPlus, Check, Copy, LogIn, Pencil, Search, SendHorizontal, Trash2, Video } from "lucide-react";
import type { ConversationListItem } from "@/modules/messaging/application/dto";
import type { MeetingDto } from "@/modules/meetings/application/meeting-service";
import { parseMeetingCode } from "@/modules/meetings/domain/meeting";
import { Avatar } from "@/ui/components/avatar";
import { Alert, EmptyState, PageSkeleton, Spinner } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";
import { copyText } from "@/ui/lib/clipboard";
import { formatDateTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";
import { useViewer } from "@/ui/realtime/realtime-provider";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

export const meetingLink = (code: string) => `${window.location.origin}/reunions/${code}`;

const STATE_LABEL: Record<MeetingDto["state"], { text: string; tone: string }> = {
  UPCOMING: { text: "À venir", tone: "bg-brand-soft text-brand" },
  LIVE: { text: "En cours", tone: "bg-success/15 text-success" },
  ENDED: { text: "Terminée", tone: "bg-panel text-muted" },
  CANCELLED: { text: "Annulée", tone: "bg-danger/10 text-danger" },
};

export function MeetingStateChip({ state }: { state: MeetingDto["state"] }) {
  const { text, tone } = STATE_LABEL[state];
  return <span className={`chip ${tone}`}>{text}</span>;
}

function durationLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest}` : ""}`;
}

/** Valeur d'un champ datetime-local dans le fuseau du navigateur. */
function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function nextHour() {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return date;
}

export function CopyLinkButton({ code, className = "btn-ghost" }: { code: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        if (await copyText(meetingLink(code))) {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }
      }}
    >
      {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />} {copied ? "Lien copié" : "Copier le lien"}
    </button>
  );
}

/** Envoie le lien de la réunion dans une ou plusieurs discussions. */
export function ShareMeetingDialog({ meeting, onClose }: { meeting: MeetingDto | null; onClose: () => void }) {
  const { data } = useApi<ConversationListItem[]>(meeting ? "/api/conversations" : null);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const close = () => {
    setSelected([]);
    setQuery("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!meeting) return;
    setPending(true);
    setError(null);
    const body = `📅 ${meeting.title}\n🕒 ${formatDateTime(meeting.startsAt)} · ${durationLabel(meeting.durationMinutes)}\n${meetingLink(meeting.code)}\nCode : ${meeting.code}`;
    try {
      for (const id of selected) await api(`/api/conversations/${id}/messages`, { json: { body } });
      close();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  const q = query.trim().toLowerCase();
  const list = (data ?? []).filter((c) => !q || c.title.toLowerCase().includes(q));

  return (
    <Modal
      open={meeting !== null}
      onClose={close}
      title="Partager le lien"
      footer={
        <button className="btn-primary" disabled={selected.length === 0 || pending} onClick={submit}>
          {pending ? <Spinner className="size-4" /> : <SendHorizontal className="size-4" />} Envoyer
        </button>
      }
    >
      <div className="space-y-3">
        {error && <Alert>{error}</Alert>}
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input className="input pl-9" placeholder="Rechercher une discussion…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <ul className="max-h-80 space-y-1 overflow-y-auto">
          {list.map((c) => {
            const active = selected.includes(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelected((s) => (active ? s.filter((x) => x !== c.id) : [...s, c.id]))}
                  className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm ${active ? "bg-brand-soft" : "hover:bg-hover"}`}
                >
                  <Avatar name={c.title} color={c.avatarColor} src={c.avatarUrl} group={c.type === "GROUP"} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  {active && <Check className="size-4 text-brand" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}

function ScheduleDialog({ open, meeting, onClose, onSaved }: { open: boolean; meeting: MeetingDto | null; onClose: () => void; onSaved: (meeting: MeetingDto) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const when = new Date(String(form.get("startsAt")));
    if (Number.isNaN(when.getTime())) return setError("Choisissez la date et l'heure de la réunion.");
    setPending(true);
    setError(null);
    const json = { title: form.get("title"), description: form.get("description"), startsAt: when.toISOString(), durationMinutes: Number(form.get("durationMinutes")), allowGuests: form.get("allowGuests") === "on" };
    try {
      onSaved(await api<MeetingDto>(meeting ? `/api/meetings/${meeting.code}` : "/api/meetings", { method: meeting ? "PATCH" : "POST", json }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={meeting ? "Modifier la réunion" : "Programmer une réunion"}>
      {/* key : le formulaire repart des valeurs de la réunion ouverte. */}
      <form key={meeting?.id ?? "new"} onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div>
          <label className="label" htmlFor="meeting-title">Titre</label>
          <input id="meeting-title" name="title" className="input" required maxLength={120} defaultValue={meeting?.title} placeholder="Point d'équipe hebdomadaire" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="meeting-start">Date et heure</label>
            <input id="meeting-start" name="startsAt" type="datetime-local" className="input" required defaultValue={toLocalInput(meeting ? new Date(meeting.startsAt) : nextHour())} />
          </div>
          <div>
            <label className="label" htmlFor="meeting-duration">Durée</label>
            <select id="meeting-duration" name="durationMinutes" className="input" defaultValue={meeting?.durationMinutes ?? 60}>
              {DURATIONS.map((d) => (
                <option key={d} value={d}>{durationLabel(d)}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="meeting-description">Description (facultatif)</label>
          <textarea id="meeting-description" name="description" className="input min-h-20" maxLength={1000} defaultValue={meeting?.description ?? ""} />
        </div>
        <label className="flex items-start gap-3 rounded-xl bg-panel px-3.5 py-3 text-sm">
          <input type="checkbox" name="allowGuests" className="mt-0.5 size-4 accent-[var(--color-brand)]" defaultChecked={meeting?.allowGuests ?? true} />
          <span>
            Autoriser les invités externes
            <span className="block text-xs text-muted">Une personne sans compte pourra demander à entrer par le lien ; vous validez chaque demande.</span>
          </span>
        </label>
        <button className="btn-primary w-full py-3" disabled={pending}>
          {pending ? <Spinner className="size-4" /> : <CalendarPlus className="size-4" />} {meeting ? "Enregistrer" : "Programmer"}
        </button>
      </form>
    </Modal>
  );
}

function MeetingCard({ meeting, onEdit, onShare, onCancel }: { meeting: MeetingDto; onEdit: () => void; onShare: () => void; onCancel: () => void }) {
  const open = meeting.state === "UPCOMING" || meeting.state === "LIVE";
  return (
    <li className="panel flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
      <div className="min-w-0 flex-1 basis-72">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 font-semibold break-words">{meeting.title}</p>
          <MeetingStateChip state={meeting.state} />
        </div>
        <p className="text-sm text-muted">
          {formatDateTime(meeting.startsAt)} · {durationLabel(meeting.durationMinutes)}
        </p>
        {open && (
          <p className="mt-0.5 text-xs text-muted">
            Code : <span className="font-mono">{meeting.code}</span> · {meeting.allowGuests ? "invités externes acceptés sur validation" : "réservée aux collaborateurs"}
          </p>
        )}
        {meeting.description && <p className="mt-1.5 text-sm whitespace-pre-wrap text-soft">{meeting.description}</p>}
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/reunions/${meeting.code}`} className="btn-primary">
            <Video className="size-4" /> Rejoindre
          </Link>
          <CopyLinkButton code={meeting.code} />
          <button className="btn-ghost" onClick={onShare}>
            <SendHorizontal className="size-4" /> Partager
          </button>
          <button className="icon-btn" onClick={onEdit} aria-label={`Modifier ${meeting.title}`} title="Modifier">
            <Pencil className="size-4" />
          </button>
          <button className="icon-btn hover:text-danger" onClick={onCancel} aria-label={`Annuler ${meeting.title}`} title="Annuler la réunion">
            <Trash2 className="size-4" />
          </button>
        </div>
      )}
    </li>
  );
}

/** Espace réunions, façon Google Meet : réunion immédiate, réunion programmée, lien à copier ou à envoyer. */
export function MeetingsView() {
  const canOrganize = useViewer().permissions.includes("meetings.create");
  const router = useRouter();
  const { data, error: loadError, reload } = useApi<MeetingDto[]>("/api/meetings");
  const [scheduling, setScheduling] = useState(false);
  const [editing, setEditing] = useState<MeetingDto | null>(null);
  const [created, setCreated] = useState<MeetingDto | null>(null);
  const [sharing, setSharing] = useState<MeetingDto | null>(null);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const startNow = async () => {
    setStarting(true);
    setError(null);
    try {
      const meeting = await api<MeetingDto>("/api/meetings", { json: { instant: true } });
      router.push(`/reunions/${meeting.code}`);
    } catch (e) {
      setError(errorMessage(e));
      setStarting(false);
    }
  };

  const joinByLink = (event: FormEvent) => {
    event.preventDefault();
    const code = parseMeetingCode(link);
    if (!code) return setError("Collez un lien de réunion ou un code du type abc-defg-hij.");
    setError(null);
    router.push(`/reunions/${code}`);
  };

  const cancel = async (meeting: MeetingDto) => {
    if (!confirm(`Annuler la réunion « ${meeting.title} » ? Le lien ne fonctionnera plus.`)) return;
    try {
      await api(`/api/meetings/${meeting.code}`, { method: "DELETE" });
      reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const active = (data ?? []).filter((m) => m.state === "UPCOMING" || m.state === "LIVE").sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = (data ?? []).filter((m) => m.state === "ENDED" || m.state === "CANCELLED");

  return (
    <div className="pb-6">
      <div className="panel space-y-2 p-3">
        <div className="flex flex-wrap gap-2">
          <div className="flex w-full gap-2 md:w-auto">
            {canOrganize && (
            <>
            <button className="btn-primary flex-1 md:flex-none" onClick={startNow} disabled={starting}>
              {starting ? <Spinner className="size-4" /> : <Video className="size-4" />} Réunion immédiate
            </button>
            <button className="btn-ghost flex-1 md:flex-none" onClick={() => setScheduling(true)}>
              <CalendarPlus className="size-4" /> Programmer
            </button>
            </>
            )}
          </div>
          <form onSubmit={joinByLink} className="flex min-w-0 flex-1 basis-72 gap-2">
            <input className="input min-w-0 flex-1" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Lien ou code de réunion" aria-label="Lien ou code de réunion" />
            <button className="btn-ghost shrink-0" disabled={!link.trim()}>
              <LogIn className="size-4" /> Rejoindre
            </button>
          </form>
        </div>
        <p className="px-1 text-xs text-muted">Envoyez le lien ou le code, même à une personne extérieure à l&apos;entreprise.</p>
        {error && <Alert>{error}</Alert>}
      </div>

      {loadError && <div className="mt-3"><Alert>{loadError}</Alert></div>}
      {data === null && !loadError ? (
        <div className="mt-3"><PageSkeleton /></div>
      ) : active.length === 0 && past.length === 0 ? (
        <div className="mt-4">
          <EmptyState icon={CalendarClock} title="Aucune réunion" text="Vos réunions programmées apparaîtront ici." />
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <section className="mt-4">
              <h2 className="mb-2 text-sm font-semibold text-muted">À venir et en cours</h2>
              <ul className="space-y-2">
                {active.map((m) => (
                  <MeetingCard key={m.id} meeting={m} onEdit={() => setEditing(m)} onShare={() => setSharing(m)} onCancel={() => void cancel(m)} />
                ))}
              </ul>
            </section>
          )}
          {past.length > 0 && (
            <section className="mt-4">
              <h2 className="mb-2 text-sm font-semibold text-muted">Passées</h2>
              <ul className="space-y-2">
                {past.map((m) => (
                  <MeetingCard key={m.id} meeting={m} onEdit={() => setEditing(m)} onShare={() => setSharing(m)} onCancel={() => void cancel(m)} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <ScheduleDialog
        open={scheduling || editing !== null}
        meeting={editing}
        onClose={() => (setScheduling(false), setEditing(null))}
        onSaved={(meeting) => {
          if (!editing) setCreated(meeting);
          setScheduling(false);
          setEditing(null);
          reload();
        }}
      />

      <Modal open={created !== null} onClose={() => setCreated(null)} title="Votre réunion est programmée">
        {created && (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              Envoyez ce lien aux personnes qui ont l&apos;application. Elles rejoindront la réunion après s&apos;être connectées.
            </p>
            <p className="rounded-xl bg-panel px-3 py-2.5 text-sm break-all">{meetingLink(created.code)}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <CopyLinkButton code={created.code} />
              <button className="btn-primary" onClick={() => (setSharing(created), setCreated(null))}>
                <SendHorizontal className="size-4" /> Envoyer dans une discussion
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ShareMeetingDialog meeting={sharing} onClose={() => setSharing(null)} />
    </div>
  );
}
