import { authedRoute } from "@/server/http";
import { container } from "@/container";

export const GET = authedRoute<{ id: string }>(async ({ actor, params }) => {
  const { bytes, mimeType } = await container().statuses.readMedia(actor, params.id);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
});
