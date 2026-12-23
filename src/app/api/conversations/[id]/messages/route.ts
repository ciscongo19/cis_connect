import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import type { IncomingFile } from "@/modules/documents/domain/file-policy";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

type Params = { id: string };

export const GET = authedRoute<Params>(({ req, actor, params }) => {
  const q = req.nextUrl.searchParams;
  return container().messaging.listMessages(actor, params.id, {
    before: q.get("before") ?? undefined,
    pinnedOnly: q.get("pinned") === "1",
  });
});

const jsonSchema = z.object({
  body: z.string().max(10_000).nullish(),
  replyToId: z.string().max(30).nullish(),
});

/** Envoi d'un message : JSON (texte) ou multipart/form-data (texte + fichiers, ou message vocal). */
export const POST = authedRoute<Params>(async ({ req, actor, params }) => {
  let body: string | null | undefined;
  let replyToId: string | null | undefined;
  const files: IncomingFile[] = [];
  let viewOnce = false;

  if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => {
      throw DomainError.validation("Formulaire invalide.");
    });
    body = form.get("body")?.toString();
    replyToId = form.get("replyToId")?.toString() || null;
    viewOnce = form.get("viewOnce") === "1";
    for (const entry of form.getAll("files")) {
      if (entry instanceof File) files.push({ name: entry.name, bytes: new Uint8Array(await entry.arrayBuffer()) });
    }
    const voice = form.get("voice");
    if (voice instanceof File) files.push({ name: voice.name, bytes: new Uint8Array(await voice.arrayBuffer()), voice: true });
  } else {
    const parsed = jsonSchema.safeParse(await readJson(req));
    if (!parsed.success) throw DomainError.validation("Message invalide.");
    ({ body, replyToId } = parsed.data);
  }

  return container().messaging.sendMessage(actor, { conversationId: params.id, body, replyToId, files, viewOnce });
});
