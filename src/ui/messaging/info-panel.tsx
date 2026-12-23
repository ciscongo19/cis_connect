"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BellOff, Camera, Crown, FileText, Lock, LogOut, Pencil, Phone, Pin, PinOff, Shield, ShieldOff, UserMinus, UserPlus, Video, X } from "lucide-react";
import type { ConversationDetail, MessageDto, MessagePage } from "@/modules/messaging/application/dto";
import { useCall } from "@/ui/calls/call-provider";
import { Avatar, presenceLabel } from "@/ui/components/avatar";
import { Alert, Spinner } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { UserPicker } from "@/ui/components/user-picker";
import { api, errorMessage } from "@/ui/lib/api";
import { formatBytes, formatListDate } from "@/ui/lib/format";
import { useRealtime } from "@/ui/realtime/realtime-provider";

interface FileItem {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  uploaderName: string;
}

const ROLE_LABEL = { OWNER: "Créateur · administrateur", ADMIN: "Administrateur", MEMBER: "Membre" } as const;

export function InfoPanel({ detail, onClose, onChanged }: { detail: ConversationDetail; onClose: () => void; onChanged: () => void }) {
  const { viewer, presence } = useRealtime();
  const calls = useCall();
  const router = useRouter();
  const [tab, setTab] = useState<"members" | "files" | "pinned">(detail.type === "GROUP" ? "members" : "files");
  const [files, setFiles] = useState<FileItem[] | null>(null);
  const [pinned, setPinned] = useState<MessageDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ title: detail.title, description: detail.description ?? "", rules: detail.rules ?? "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "files") api<FileItem[]>(`/api/files?conversation=${detail.id}`).then(setFiles).catch(() => setFiles([]));
    if (tab === "pinned") api<MessagePage>(`/api/conversations/${detail.id}/messages?pinned=1`).then((p) => setPinned(p.messages)).catch(() => setPinned([]));
  }, [tab, detail.id]);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await action();
      onChanged();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const setPreference = (prefs: { pinned?: boolean; muted?: boolean }) =>
    run(() => api(`/api/conversations/${detail.id}/preferences`, { method: "PATCH", json: prefs }));

  const changeIcon = (file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    void run(() => api(`/api/conversations/${detail.id}/avatar`, { form }));
  };

  const leave = async () => {
    if (!confirm("Quitter ce groupe ? Vous n'aurez plus accès à son historique.")) return;
    if (await run(() => api(`/api/conversations/${detail.id}/members/${viewer.id}`, { method: "DELETE" }))) router.push("/messages");
  };

  return (
    <aside className="flex h-full w-full flex-col bg-surface xl:w-80 xl:border-l xl:border-line">
      <header className="flex items-center justify-between px-5 py-4">
        <h2 className="font-semibold">Informations</h2>
        <button className="icon-btn size-8" onClick={onClose} aria-label="Fermer le panneau">
          <X className="size-4" />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto px-5 pb-6">
        <div className="flex flex-col items-center py-4 text-center">
          <div className="relative">
            <Avatar name={detail.title} color={detail.avatarColor} src={detail.avatarUrl} size="xl" group={detail.type === "GROUP"} />
            {detail.canManage && (
              <label className="bg-brand-gradient absolute -right-1 -bottom-1 inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-white shadow-md" title="Changer l'icône du groupe">
                <Camera className="size-4" />
                <span className="sr-only">Changer l&apos;icône du groupe</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    changeIcon(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          {detail.canManage && detail.avatarUrl && (
            <button className="mt-2 text-xs text-muted hover:text-danger" disabled={busy} onClick={() => void run(() => api(`/api/conversations/${detail.id}/avatar`, { method: "DELETE" }))}>
              Retirer l&apos;icône
            </button>
          )}
          <h3 className="mt-3 font-semibold">{detail.title}</h3>
          {detail.peer ? (
            <p className="text-xs text-muted">
              {[detail.peer.jobTitle, detail.peer.departmentName].filter(Boolean).join(" · ")} — {presenceLabel(presence[detail.peer.id])}
            </p>
          ) : (
            <p className="text-xs text-muted">{detail.members.length} membres</p>
          )}
          {detail.description && <p className="mt-3 text-sm text-soft">{detail.description}</p>}
          {detail.canSend && viewer.permissions.includes("calls.start") && (
            <div className="mt-4 grid w-full grid-cols-2 gap-2">
              <button className="btn-primary py-2.5" onClick={() => void calls.startCall(detail.id, false)} disabled={calls.busy}>
                <Phone className="size-4" /> Appel vocal
              </button>
              <button className="btn-primary py-2.5" onClick={() => void calls.startCall(detail.id, true)} disabled={calls.busy}>
                <Video className="size-4" /> Appel vidéo
              </button>
            </div>
          )}
        </div>

        {error && <Alert>{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <div className="my-3 grid grid-cols-2 gap-2">
          <button className="btn-ghost py-2 text-xs" onClick={() => setPreference({ pinned: !detail.pinned })} disabled={busy}>
            {detail.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />} {detail.pinned ? "Désépingler" : "Épingler"}
          </button>
          <button className="btn-ghost py-2 text-xs" onClick={() => setPreference({ muted: !detail.muted })} disabled={busy}>
            {detail.muted ? <Bell className="size-4" /> : <BellOff className="size-4" />} {detail.muted ? "Réactiver" : "Sourdine"}
          </button>
        </div>

        {detail.rules && (
          <details className="mb-3 rounded-xl bg-panel px-3 py-2 text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted">Règles du groupe</summary>
            <p className="mt-2 whitespace-pre-wrap text-soft">{detail.rules}</p>
          </details>
        )}

        <div className="mb-3 flex gap-1 rounded-xl bg-panel p-1 text-xs">
          {(detail.type === "GROUP" ? (["members", "files", "pinned"] as const) : (["files", "pinned"] as const)).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`flex-1 rounded-lg py-2 ${tab === t ? "bg-elevated font-medium text-ink" : "text-muted"}`}>
              {t === "members" ? "Membres" : t === "files" ? "Fichiers" : "Épinglés"}
            </button>
          ))}
        </div>

        {tab === "members" && (
          <>
            {detail.canManage && (
              <div className="mb-3 flex gap-2">
                <button className="btn-ghost flex-1 py-2 text-xs" onClick={() => setAdding(true)}>
                  <UserPlus className="size-4" /> Ajouter
                </button>
                <button className="btn-ghost flex-1 py-2 text-xs" onClick={() => setEditing(true)}>
                  <Pencil className="size-4" /> Modifier
                </button>
              </div>
            )}
            {detail.canManage && (
              <label className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-panel px-3 py-2.5 text-sm">
                <span>
                  <span className="flex items-center gap-1.5 font-medium"><Lock className="size-3.5 text-muted" /> Seuls les admins écrivent</span>
                  <span className="block text-xs text-muted">Les autres membres lisent, sans envoyer de messages ni lancer d&apos;appels.</span>
                </span>
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-[var(--color-brand)]"
                  checked={detail.onlyAdminsCanSend}
                  disabled={busy}
                  onChange={(e) => {
                    const onlyAdminsCanSend = e.target.checked;
                    void run(() => api(`/api/conversations/${detail.id}/settings`, { method: "PATCH", json: { onlyAdminsCanSend } }));
                  }}
                />
              </label>
            )}
            <ul className="space-y-1">
              {detail.members.map((m) => (
                <li key={m.id} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-hover/60">
                  <Avatar name={m.name} color={m.avatarColor} src={m.avatarUrl} size="sm" presence={presence[m.id] ?? "offline"} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{m.id === viewer.id ? `${m.name} (vous)` : m.name}</span>
                    <span className="flex items-center gap-1 text-[11px] text-muted">
                      {m.role === "OWNER" && <Crown className="size-3 text-gold" />}
                      {m.role === "ADMIN" && <Shield className="size-3 text-brand" />}
                      {ROLE_LABEL[m.role]}
                    </span>
                  </span>
                  {detail.canManage && m.id !== viewer.id && m.role !== "OWNER" && (
                    <span className="flex transition md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                      <button
                        className="icon-btn size-8"
                        title={m.role === "ADMIN" ? "Retirer le rôle d'administrateur" : "Nommer administrateur du groupe"}
                        aria-label={`${m.role === "ADMIN" ? "Retirer le rôle d'administrateur à" : "Nommer administrateur :"} ${m.name}`}
                        onClick={() => run(() => api(`/api/conversations/${detail.id}/members/${m.id}`, { method: "PATCH", json: { role: m.role === "ADMIN" ? "MEMBER" : "ADMIN" } }))}
                      >
                        {m.role === "ADMIN" ? <ShieldOff className="size-4" /> : <Shield className="size-4" />}
                      </button>
                      <button
                        className="icon-btn size-8 hover:text-danger"
                        title="Retirer du groupe"
                        aria-label={`Retirer ${m.name} du groupe`}
                        onClick={() => confirm(`Retirer ${m.name} du groupe ?`) && run(() => api(`/api/conversations/${detail.id}/members/${m.id}`, { method: "DELETE" }))}
                      >
                        <UserMinus className="size-4" />
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <button className="btn-danger mt-4 w-full" onClick={leave} disabled={busy}>
              <LogOut className="size-4" /> Quitter le groupe
            </button>
          </>
        )}

        {tab === "files" &&
          (files === null ? (
            <Spinner />
          ) : files.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Aucun fichier partagé.</p>
          ) : (
            <ul className="space-y-1">
              {files.map((f) => (
                <li key={f.id}>
                  <a href={`/api/files/${f.id}?download=1`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-hover/60">
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
                      <FileText className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{f.originalName}</span>
                      <span className="block text-[11px] text-muted">
                        {formatBytes(f.size)} · {f.uploaderName} · {formatListDate(f.createdAt)}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ))}

        {tab === "pinned" &&
          (pinned === null ? (
            <Spinner />
          ) : pinned.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Aucun message épinglé.</p>
          ) : (
            <ul className="space-y-2">
              {pinned.map((m) => (
                <li key={m.id}>
                  <a href={`#m-${m.id}`} className="block rounded-xl bg-panel px-3 py-2 text-sm hover:bg-hover">
                    <span className="block text-xs font-medium text-gold">{m.author.name}</span>
                    <span className="line-clamp-3 text-soft">{m.body || "Pièce jointe"}</span>
                  </a>
                </li>
              ))}
            </ul>
          ))}
      </div>

      <Modal
        open={adding}
        onClose={() => (setAdding(false), setSelected([]))}
        title="Ajouter des membres"
        footer={
          <button
            className="btn-primary"
            disabled={selected.length === 0 || busy}
            onClick={async () => {
              let result: { added: number; invited: number } | undefined;
              const ok = await run(async () => {
                result = await api<{ added: number; invited: number }>(`/api/conversations/${detail.id}/members`, { json: { userIds: selected } });
              });
              if (ok) {
                setAdding(false);
                setSelected([]);
                if (result?.invited) setNotice(`${result.invited} invitation${result.invited > 1 ? "s envoyées" : " envoyée"} : la personne rejoindra le groupe après acceptation.`);
              }
            }}
          >
            Ajouter ({selected.length})
          </button>
        }
      >
        <UserPicker selected={selected} onChange={setSelected} exclude={detail.members.map((m) => m.id)} markInvitations />
        {viewer.permissions.includes("users.manage") && (
          <p className="mt-4 rounded-xl bg-panel px-3 py-2.5 text-xs text-muted">
            La personne n&apos;a pas encore de compte ?{" "}
            <Link href={`/admin/utilisateurs?invite=${detail.id}`} className="font-medium text-brand hover:underline">
              Lui envoyer un lien d&apos;invitation vers ce groupe
            </Link>
          </p>
        )}
      </Modal>

      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title="Modifier le groupe"
        footer={
          <button
            className="btn-primary"
            disabled={busy}
            onClick={async () => {
              if (await run(() => api(`/api/conversations/${detail.id}`, { method: "PATCH", json: form }))) setEditing(false);
            }}
          >
            Enregistrer
          </button>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Nom</label>
            <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea className="input min-h-20" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={1000} />
          </div>
          <div>
            <label className="label">Règles du groupe</label>
            <textarea className="input min-h-28" value={form.rules} onChange={(e) => setForm({ ...form, rules: e.target.value })} maxLength={5000} />
          </div>
        </div>
      </Modal>
    </aside>
  );
}
