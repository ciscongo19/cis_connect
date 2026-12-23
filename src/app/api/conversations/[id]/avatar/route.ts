import { DomainError } from "@/shared/domain/errors";
import { authedRoute } from "@/server/http";
import { container } from "@/container";

type Params = { id: string };

/** Nouvelle icône du groupe (multipart/form-data, champ « file ») : administrateurs du groupe. */
export const POST = authedRoute<Params>(async ({ req, actor, params, ip }) => {
  const form = await req.formData().catch(() => {
    throw DomainError.validation("Formulaire invalide.");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw DomainError.validation("Aucune image reçue.");
  await container().messaging.setGroupIcon(actor, params.id, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, ip);
});

export const DELETE = authedRoute<Params>(async ({ actor, params, ip }) => {
  await container().messaging.removeGroupIcon(actor, params.id, ip);
});
