"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Trash2 } from "lucide-react";
import { Avatar } from "@/ui/components/avatar";
import { Spinner } from "@/ui/components/common";
import { api, errorMessage } from "@/ui/lib/api";

const OUTPUT_SIZE = 512;
const MAX_SOURCE_MB = 20;

/** Recadrage carré centré + redimensionnement dans le navigateur : envoi léger, aucune dépendance serveur. */
async function toSquareImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) throw new Error("Choisissez une image (JPEG, PNG, WebP…).");
  if (file.size > MAX_SOURCE_MB * 1024 * 1024) throw new Error(`Image trop lourde (${MAX_SOURCE_MB} Mo maximum).`);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Format d'image non pris en charge par ce navigateur.");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(OUTPUT_SIZE, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Traitement de l'image impossible.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();

  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.88));
  // Safari ancien ne sait pas encoder en WebP : il renvoie du PNG, on préfère alors le JPEG.
  let blob = await encode("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await encode("image/jpeg");
  if (!blob) throw new Error("Traitement de l'image impossible.");
  return new File([blob], blob.type === "image/webp" ? "avatar.webp" : "avatar.jpg", { type: blob.type });
}

export function AvatarEditor({ name, color, avatarUrl, onChange }: { name: string; color: string; avatarUrl: string | null; onChange: () => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
      onChange();
      router.refresh(); // met à jour l'avatar de la barre latérale (session relue par la mise en page)
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File) =>
    run(async () => {
      const form = new FormData();
      form.set("file", await toSquareImage(file));
      await api("/api/me/avatar", { form });
    });

  return (
    <div className="flex items-center gap-4">
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className="group relative rounded-xl" aria-label="Changer la photo de profil">
        <Avatar name={name} color={color} src={avatarUrl} size="xl" />
        <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/50 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
          {busy ? <Spinner /> : <Camera className="size-6" />}
        </span>
      </button>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost px-3 py-2" onClick={() => input.current?.click()} disabled={busy}>
            <Camera className="size-4" /> {avatarUrl ? "Changer la photo" : "Ajouter une photo"}
          </button>
          {avatarUrl && (
            <button type="button" className="btn-danger px-3 py-2" onClick={() => run(() => api("/api/me/avatar", { method: "DELETE" }))} disabled={busy}>
              <Trash2 className="size-4" /> Retirer
            </button>
          )}
        </div>
        <p className="text-xs text-muted">Recadrée en carré automatiquement · visible par vos collègues.</p>
        {error && <p className="text-xs text-danger" role="alert">{error}</p>}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }}
      />
    </div>
  );
}
