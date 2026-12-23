import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Ouverture d'un média à vue unique : POST (effet de bord, jamais mis en cache), une seule fois par destinataire. */
export const POST = authedRoute<{ id: string }>(async ({ actor, params }) => {
  const { bytes, mimeType } = await container().messaging.openViewOnce(actor, params.id);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "no-store",
    },
  });
});
