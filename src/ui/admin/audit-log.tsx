"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, ShieldCheck, ShieldX } from "lucide-react";
import { Alert, Skeleton, Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";
import { formatDateTime } from "@/ui/lib/format";
import { useApi } from "@/ui/lib/use-api";

interface Row {
  id: string;
  createdAt: string;
  action: string;
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  metadata: unknown;
}

const PAGE_SIZE = 50;

export function AuditLog({ actions }: { actions: string[] }) {
  const [filters, setFilters] = useState({ action: "", actor: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [verify, setVerify] = useState<{ ok: boolean; checked: number; brokenAt?: string } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const qs = new URLSearchParams({ ...filters, to: filters.to ? `${filters.to}T23:59:59` : "", page: String(page) });
  const { data } = useApi<{ rows: Row[]; total: number }>(`/api/admin/audit?${qs}`);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  const update = (key: keyof typeof filters, value: string) => {
    setFilters({ ...filters, [key]: value });
    setPage(1);
  };

  const runVerify = async () => {
    setVerifying(true);
    setError(null);
    try {
      setVerify(await api("/api/admin/audit/verify", { method: "POST" }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="panel flex flex-wrap items-center gap-3 p-4">
        <p className="flex-1 text-sm text-soft">
          Journal en ajout seul, chaîné par HMAC : toute modification ou suppression d&apos;une entrée est détectée par la vérification d&apos;intégrité.
        </p>
        <button className="btn-ghost" onClick={runVerify} disabled={verifying}>
          {verifying ? <Spinner className="size-4" /> : <ShieldCheck className="size-4" />} Vérifier l&apos;intégrité
        </button>
        {verify &&
          (verify.ok ? (
            <span className="chip bg-success/15 py-1 text-success"><ShieldCheck className="size-3.5" /> Intègre · {verify.checked} entrées</span>
          ) : (
            <span className="chip bg-danger/15 py-1 text-danger"><ShieldX className="size-3.5" /> Altération détectée à l&apos;entrée #{verify.brokenAt}</span>
          ))}
      </div>
      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap gap-3">
        <select className="input w-auto bg-surface" value={filters.action} onChange={(e) => update("action", e.target.value)} aria-label="Action">
          <option value="">Toutes les actions</option>
          {actions.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <input className="input w-56 bg-surface" placeholder="Auteur (nom, e-mail)" value={filters.actor} onChange={(e) => update("actor", e.target.value)} />
        <input type="date" className="input w-auto bg-surface" value={filters.from} onChange={(e) => update("from", e.target.value)} aria-label="Depuis" />
        <input type="date" className="input w-auto bg-surface" value={filters.to} onChange={(e) => update("to", e.target.value)} aria-label="Jusqu'au" />
      </div>

      {data === null ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Auteur</th>
                <th className="px-4 py-3 font-medium">Cible</th>
                <th className="px-4 py-3 font-medium">IP</th>
                <th className="px-4 py-3 font-medium">Détails</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap text-muted">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-2.5">
                    <span className={`chip font-mono ${r.action.includes("failed") || r.action.includes("blocked") || r.action.includes("disabled") ? "bg-danger/15 text-danger" : "bg-panel text-soft"}`}>{r.action}</span>
                  </td>
                  <td className="px-4 py-2.5">{r.actorName ?? <span className="text-faint">Anonyme</span>}</td>
                  <td className="px-4 py-2.5 text-xs text-muted">{r.targetType ? `${r.targetType} · ${r.targetId}` : "—"}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-muted">{r.ip ?? "—"}</td>
                  <td className="max-w-72 px-4 py-2.5 font-mono text-[11px] break-all text-faint">{r.metadata ? JSON.stringify(r.metadata) : ""}</td>
                </tr>
              ))}
              {data.rows.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">Aucune entrée.</td></tr>
              )}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-muted">
            <span>{data.total} entrées</span>
            <span className="flex items-center gap-2">
              <button className="icon-btn size-8" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Page précédente"><ChevronLeft className="size-4" /></button>
              Page {page} / {pages}
              <button className="icon-btn size-8" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Page suivante"><ChevronRight className="size-4" /></button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
