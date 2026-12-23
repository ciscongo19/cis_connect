"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LogIn } from "lucide-react";
import { parseMeetingCode } from "@/modules/meetings/domain/meeting";
import { Alert } from "@/ui/components/common";

/** Rejoindre avec un code ou un lien reçu, sans avoir de compte. */
export function JoinByCode() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const code = parseMeetingCode(value);
    if (!code) return setError("Saisissez un code du type abc-defg-hij, ou collez le lien reçu.");
    setError(null);
    router.push(`/reunions/${code}`);
  };

  return (
    <form onSubmit={submit} className="panel space-y-4 p-5">
      <div>
        <h1 className="text-xl font-semibold">Rejoindre une réunion</h1>
        <p className="mt-0.5 text-sm text-muted">Saisissez le code ou le lien envoyé par l&apos;organisateur. Aucun compte n&apos;est nécessaire.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      <div>
        <label className="label" htmlFor="meeting-code">Code de la réunion</label>
        <input id="meeting-code" className="input font-mono" value={value} onChange={(e) => setValue(e.target.value)} placeholder="abc-defg-hij" autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </div>
      <button className="btn-primary w-full py-3" disabled={!value.trim()}>
        <LogIn className="size-4" /> Continuer
      </button>
    </form>
  );
}
