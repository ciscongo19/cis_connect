"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Network, Pencil, Plus, Trash2 } from "lucide-react";
import { Alert, EmptyState } from "@/ui/components/common";
import { Modal } from "@/ui/components/modal";
import { api, errorMessage } from "@/ui/lib/api";

interface Department {
  id: string;
  name: string;
  description: string | null;
  managerId: string | null;
  managerName: string | null;
  memberCount: number;
}

export function DepartmentsAdmin({
  departments,
  managers,
  matrix,
}: {
  departments: Department[];
  managers: { id: string; name: string }[];
  matrix: { roles: { code: string; label: string }[]; permissions: { code: string; description: string; roles: string[] }[] };
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Department | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (form: FormData) => {
    setError(null);
    const json = { name: form.get("name"), description: form.get("description") || null, managerId: form.get("managerId") || null };
    try {
      if (editing === "new") await api("/api/admin/departments", { json });
      else if (editing) await api(`/api/admin/departments/${editing.id}`, { method: "PATCH", json });
      setEditing(null);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const remove = async (d: Department) => {
    if (!confirm(`Supprimer le service « ${d.name} » ? Ses membres resteront actifs, sans service.`)) return;
    try {
      await api(`/api/admin/departments/${d.id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const current = editing === "new" ? null : editing;

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Services et départements</h2>
          <button className="btn-primary" onClick={() => (setError(null), setEditing("new"))}>
            <Plus className="size-4" /> Nouveau service
          </button>
        </div>
        {error && !editing && <Alert>{error}</Alert>}
        {departments.length === 0 ? (
          <div className="panel"><EmptyState icon={Network} title="Aucun service" /></div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {departments.map((d) => (
              <li key={d.id} className="panel flex flex-col p-5">
                <div className="flex items-start gap-3">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl bg-gold/15 text-gold"><Network className="size-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{d.name}</p>
                    <p className="text-xs text-muted">{d.memberCount} membre{d.memberCount > 1 ? "s" : ""} actif{d.memberCount > 1 ? "s" : ""}</p>
                  </div>
                  <button className="icon-btn size-8" onClick={() => (setError(null), setEditing(d))} aria-label={`Modifier ${d.name}`}><Pencil className="size-4" /></button>
                  <button className="icon-btn size-8 hover:text-danger" onClick={() => remove(d)} aria-label={`Supprimer ${d.name}`}><Trash2 className="size-4" /></button>
                </div>
                {d.description && <p className="mt-3 text-sm text-soft">{d.description}</p>}
                <p className="mt-auto pt-3 text-xs text-muted">Responsable : <span className="text-soft">{d.managerName ?? "non désigné"}</span></p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="font-semibold">Rôles et permissions</h2>
          <p className="text-xs text-muted">Permissions accordées par défaut à chaque rôle, contrôlées côté serveur. Les rôles s&apos;attribuent depuis la page Utilisateurs ; les ajustements individuels se font ci-dessous.</p>
        </div>
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="px-4 py-3 text-left font-medium">Permission</th>
                {matrix.roles.map((r) => <th key={r.code} className="px-2 py-3 text-center font-medium">{r.label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {matrix.permissions.map((p) => (
                <tr key={p.code}>
                  <td className="px-4 py-2.5">
                    <p>{p.description}</p>
                    <p className="font-mono text-[10px] text-faint">{p.code}</p>
                  </td>
                  {matrix.roles.map((r) => (
                    <td key={r.code} className="px-2 py-2.5 text-center">
                      {p.roles.includes(r.code) ? <Check className="mx-auto size-4 text-success" aria-label="Oui" /> : <span className="text-faint" aria-label="Non">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={current ? "Modifier le service" : "Nouveau service"}>
        <form action={save} className="space-y-3">
          {error && <Alert>{error}</Alert>}
          <div>
            <label className="label">Nom</label>
            <input name="name" className="input" defaultValue={current?.name} required maxLength={120} />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea name="description" className="input min-h-20" defaultValue={current?.description ?? ""} maxLength={500} />
          </div>
          <div>
            <label className="label">Responsable</label>
            <select name="managerId" className="input" defaultValue={current?.managerId ?? ""}>
              <option value="">Non désigné</option>
              {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="flex justify-end">
            <button className="btn-primary">Enregistrer</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
