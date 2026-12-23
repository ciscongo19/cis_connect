"use client";

import { useState } from "react";
import { Modal } from "@/ui/components/modal";
import { UserPicker } from "@/ui/components/user-picker";
import { Alert, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";
import { useViewer } from "@/ui/realtime/realtime-provider";

export function NewConversationDialog({
  mode,
  onClose,
  onCreated,
}: {
  mode: "direct" | "group" | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const viewer = useViewer();
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const close = () => {
    setSelected([]);
    setTitle("");
    setDescription("");
    setError(null);
    onClose();
  };

  async function submit(ids = selected) {
    setPending(true);
    setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/conversations", {
        json: mode === "direct" ? { type: "DIRECT", userId: ids[0] } : { type: "GROUP", title, description, memberIds: ids },
      });
      setSelected([]);
      setTitle("");
      setDescription("");
      onCreated(id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={mode !== null}
      onClose={close}
      title={mode === "group" ? "Nouveau groupe" : "Nouvelle discussion"}
      footer={
        mode === "group" && (
          <>
            <button className="btn-ghost" onClick={close}>Annuler</button>
            <button className="btn-primary" disabled={pending || title.trim().length < 2} onClick={() => submit()}>
              {pending && <Spinner className="size-4" />} Créer le groupe ({selected.length + 1})
            </button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        {mode === "group" && (
          <>
            <div>
              <label className="label" htmlFor="group-title">Nom du groupe</label>
              <input id="group-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ex. Projet Data Center" />
            </div>
            <div>
              <label className="label" htmlFor="group-description">Description (facultatif)</label>
              <textarea id="group-description" className="input min-h-20" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
            </div>
            <p className="label">Membres</p>
            <p className="-mt-3 text-xs text-muted">Vous serez l&apos;administrateur du groupe. Les personnes marquées « Invitation » le rejoindront après avoir accepté.</p>
          </>
        )}
        <UserPicker
          multiple={mode === "group"}
          markInvitations={mode === "group"}
          selected={selected}
          exclude={[viewer.id]}
          onChange={(ids) => {
            setSelected(ids);
            if (mode === "direct" && ids[0]) void submit(ids);
          }}
        />
      </div>
    </Modal>
  );
}
