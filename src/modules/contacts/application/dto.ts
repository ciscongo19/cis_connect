import type { ContactRequestKind } from "../domain/contact-request";

export interface RequestParty {
  id: string;
  name: string;
  username: string;
  avatarColor: string;
  avatarUrl: string | null;
  jobTitle: string | null;
}

export interface RequestDto {
  id: string;
  kind: ContactRequestKind;
  message: string | null;
  createdAt: string;
  from: RequestParty;
  to: RequestParty | null;
  /** `managers` : administrateurs du groupe, qui approuvent les demandes d'adhésion. */
  group: { id: string; title: string; avatarColor: string; memberCount: number; managers: string[] } | null;
}

/** Relation de l'utilisateur avec un collègue, pour l'annuaire. */
export type RelationStatus =
  | { state: "connected" }
  | { state: "outgoing" | "incoming"; requestId: string };

export type GroupStatus =
  | { state: "member" | "manager" | "none" }
  | { state: "requested" | "invited"; requestId: string };

export interface DiscoverableGroup {
  id: string;
  title: string;
  description: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  memberCount: number;
  ownerName: string | null;
  /** Administrateurs du groupe (créateur compris) : ce sont eux qui approuvent les adhésions. */
  managerNames: string[];
  lastMessageAt: string;
  status: GroupStatus;
}

export interface ContactQueries {
  requests(userId: string): Promise<{ incoming: RequestDto[]; outgoing: RequestDto[] }>;
  pendingIncomingCount(userId: string): Promise<number>;
  relations(userId: string): Promise<Record<string, RelationStatus>>;
  discoverGroups(userId: string, query?: string): Promise<DiscoverableGroup[]>;
  /** Les deux utilisateurs partagent-ils déjà une conversation (privée ou groupe) ? */
  connected(a: string, b: string): Promise<boolean>;
  /** Partagent-ils un groupe ? (critère d'ajout direct dans un groupe, comme dans la messagerie). */
  sharesGroup(a: string, b: string): Promise<boolean>;
}
