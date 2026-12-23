"use client";

import { useState } from "react";
import { Send, ShieldCheck } from "lucide-react";
import { Modal } from "@/ui/components/modal";
import { Alert } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";

export type RequestOutcome = { status: "pending"; requestId: string } | { status: "connected"; conversationId: string };

/** `approvers` : qui devra approuver (la personne, ou les administrateurs du groupe). */
export type RequestTarget =
  | { kind: "DIRECT"; userId: string; name: string }
  | { kind: "GROUP_JOIN"; conversationId: string; name: string; approvers: string[] };

export function sendRequest(target: RequestTarget, message: string) {
  const payload = target.kind === "DIRECT" ? { kind: target.kind, userId: target.userId } : { kind: target.kind, conversationId: target.conversationId };
  return api<RequestOutcome>("/api/requests", { json: { ...payload, message: message.trim() || null } });
}

export function respondToRequest(id: string, accept: boolean) {
  return api<RequestOutcome | { status: "declined" }>(`/api/requests/${id}`, { json: { accept } });
}

/** Fenêtre d'envoi d'une demande, avec un mot d'accompagnement facultatif. */
export function RequestDialog({ target, onClose, onDone }: { target: RequestTarget | null; onClose: () => void; onDone: (outcome: RequestOutcome) => void }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setMessage("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await sendRequest(target, message);
      setMessage("");
      onDone(outcome);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const direct = target?.kind === "DIRECT";
  return (
    <Modal
      open={target !== null}
      onClose={close}
      title={direct ? `Discuter avec ${target?.name}` : `Rejoindre « ${target?.name} »`}
      footer={
        <>
          <button className="btn-ghost" onClick={close}>Annuler</button>
          <button className="btn-primary" onClick={submit} disabled={busy}>
            <Send className="size-4" /> Envoyer la demande
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {target && (
          <div className="flex items-start gap-3 rounded-xl bg-brand-soft px-3.5 py-3 text-sm">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" />
            <p>
              <span className="font-semibold">Approbation : </span>
              {target.kind === "DIRECT" ? (
                <><b>{target.name}</b> recevra votre demande. Vous pourrez discuter en privé dès qu&apos;il ou elle l&apos;aura acceptée.</>
              ) : target.approvers.length ? (
                <>le{target.approvers.length > 1 ? "s administrateurs" : " administrateur"} du groupe (<b>{target.approvers.join(", ")}</b>) {target.approvers.length > 1 ? "recevront" : "recevra"} votre demande. Vous serez ajouté(e) dès son acceptation.</>
              ) : (
                <>les administrateurs du groupe recevront votre demande. Vous serez ajouté(e) dès son acceptation.</>
              )}
            </p>
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        <div>
          <label className="label" htmlFor="request-message">Message (facultatif)</label>
          <textarea
            id="request-message"
            className="input min-h-24 resize-y"
            maxLength={500}
            placeholder={direct ? "Bonjour, je souhaiterais échanger avec vous au sujet de…" : "Bonjour, je travaille sur… et j'aimerais suivre ce groupe."}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  );
}
