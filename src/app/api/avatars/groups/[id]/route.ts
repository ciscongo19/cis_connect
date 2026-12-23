import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Icône de groupe : l'URL change à chaque nouvelle image (cache long). */
export const GET = authedRoute<{ id: string }>(async ({ params }) => {
  const { bytes, mimeType } = await container().messaging.readGroupIcon(params.id);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});
