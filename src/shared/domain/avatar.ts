/**
 * URL de la photo de profil, versionnée par la clé de stockage :
 * une nouvelle photo change l'URL, l'ancienne peut donc rester en cache navigateur.
 */
export function groupIconUrl(conversationId: string, avatarKey: string | null | undefined): string | null {
  if (!avatarKey) return null;
  const version = (avatarKey.split("/").pop() ?? "").split(".")[0].slice(0, 12);
  return `/api/avatars/groups/${conversationId}?v=${version}`;
}

export function avatarUrl(userId: string, avatarKey: string | null | undefined): string | null {
  if (!avatarKey) return null;
  const version = (avatarKey.split("/").pop() ?? "").split(".")[0].slice(0, 12);
  return `/api/avatars/${userId}?v=${version}`;
}
