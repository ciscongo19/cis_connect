import { DomainError } from "@/shared/domain/errors";
import { authedRoute } from "@/server/http";
import { container } from "@/container";

/** Nouvelle photo de profil (multipart/form-data, champ « file »). */
export const POST = authedRoute(async ({ req, actor }) => {
  const form = await req.formData().catch(() => {
    throw DomainError.validation("Formulaire invalide.");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw DomainError.validation("Aucune image reçue.");
  return container().account.setAvatar(actor, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
});

export const DELETE = authedRoute(async ({ actor }) => {
  await container().account.removeAvatar(actor);
});
