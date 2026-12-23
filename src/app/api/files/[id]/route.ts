import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Types sûrs pouvant s'afficher dans le navigateur ; tout le reste est forcé en téléchargement. */
const INLINE_SAFE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "audio/webm", "audio/ogg", "audio/mp4"]);

/**
 * Téléchargement contrôlé : appartenance à la conversation vérifiée côté serveur,
 * aucun lien public, type MIME imposé par le serveur.
 */
export const GET = authedRoute<{ id: string }>(async ({ req, actor, params, ip }) => {
  const download = req.nextUrl.searchParams.get("download") === "1";
  const { attachment, bytes } = await container().documents.open(actor, params.id, { download, ip });
  const inline = !download && INLINE_SAFE.has(attachment.mimeType);
  const filename = encodeURIComponent(attachment.originalName);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": attachment.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${filename}`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
});
