import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { authedRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ text: z.string().max(5000).nullish(), background: z.string().max(20).nullish() });

export const GET = authedRoute(({ actor }) => container().statuses.feed(actor));

/** Publication : JSON (texte sur fond coloré) ou multipart/form-data (image et légende). */
export const POST = authedRoute(async ({ req, actor, ip }) => {
  if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => {
      throw DomainError.validation("Formulaire invalide.");
    });
    const file = form.get("file");
    if (!(file instanceof File)) throw DomainError.validation("Aucune image reçue.");
    await container().statuses.publish(actor, { text: form.get("text")?.toString(), file: { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } }, ip);
    return;
  }
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("Statut invalide.");
  await container().statuses.publish(actor, parsed.data, ip);
});
