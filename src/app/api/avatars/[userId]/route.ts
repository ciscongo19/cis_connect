import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Photo de profil : réservée aux utilisateurs connectés ; l'URL change à chaque nouvelle photo (cache long). */
export const GET = authedRoute<{ userId: string }>(async ({ params }) => {
  const { bytes, mimeType } = await container().account.readAvatar(params.userId);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});
