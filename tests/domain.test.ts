import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROLE_PERMISSIONS, effectivePermissions, PERMISSION_DESCRIPTIONS, PERMISSION_MODULES, PERMISSIONS, PRIVILEGED_PERMISSIONS, type Actor } from "../src/shared/domain/access";
import { isDomainError } from "../src/shared/domain/errors";
import { createHmac as hmacForTurn } from "node:crypto";
import { turnCredentials } from "../src/realtime/turn-credentials";
import { isMeetingReaction, meetingState as roomMeetingState, normalizeGuestName, normalizeMeetingChat, parseMeetingCode, MAX_MEETING_CHAT_LENGTH } from "../src/modules/meetings/domain/meeting";
import { readFileSync } from "node:fs";
import { accentColors, accentShades, ACCENT_CODES, ACCENT_FAMILIES, ACCENTS, contrastWithWhite, isAccent, normalizeHexColor } from "../src/shared/domain/appearance";
import { platformSettingsSchema, DEFAULT_SETTINGS } from "../src/modules/organization/domain/platform-settings";
import { User, type UserProps } from "../src/modules/identity/domain/user";
import { assertPasswordPolicy, baseUsername, normalizeEmail } from "../src/modules/identity/domain/value-objects";
import { Conversation } from "../src/modules/messaging/domain/conversation";
import { aggregateStatus, assertViewOnceContent, extractMentions, groupMentionToken, Message, normalizeMessageBody } from "../src/modules/messaging/domain/message";
import { assertJoinable, generateMeetingCode, isMeetingCode, meetingState, normalizeMeetingDetails } from "../src/modules/meetings/domain/meeting";
import { isStatusBackground, normalizeStatusText } from "../src/modules/statuses/domain/status";
import { sanitizeFileName, validateFile } from "../src/modules/documents/domain/file-policy";
import { lockScreenBody, shouldPush } from "../src/modules/notifications/domain/notification";
import { assertCanPublish } from "../src/modules/announcements/domain/announcement";
import { ContactRequest, normalizeRequestMessage } from "../src/modules/contacts/domain/contact-request";

const now = new Date("2026-10-29T10:00:00Z");

function actor(id: string, role: keyof typeof DEFAULT_ROLE_PERMISSIONS = "COLLABORATOR", departmentId: string | null = null): Actor {
  return { id, email: `${id}@cis.cg`, username: id, firstName: id, lastName: "", avatarColor: "#000", avatarUrl: null, departmentId, roles: [role], permissions: DEFAULT_ROLE_PERMISSIONS[role], sessionId: "s" };
}

function throwsCode(fn: () => unknown, code: string) {
  assert.throws(fn, (e: unknown) => isDomainError(e) && e.code === code);
}

function user(overrides: Partial<UserProps> = {}) {
  return User.restore({
    id: "u1", email: "a@cis.cg", username: "a", firstName: "A", lastName: "B", jobTitle: null, phone: null, avatarColor: "#000", avatarKey: null,
    passwordHash: "x", status: "ACTIVE", departmentId: null, failedLogins: 0, lockedUntil: null, lastLoginAt: null,
    passwordChangedAt: now, presenceMode: "AUTO", pushEnabled: true, pushPreview: false, theme: "DARK", accent: "violet", roles: ["COLLABORATOR"], ...overrides,
  });
}

function group() {
  return Conversation.restore({
    id: "c1", type: "GROUP", directKey: null, title: "Projet", description: null, rules: null, createdById: "owner", onlyAdminsCanSend: false, avatarKey: null,
    members: [
      { userId: "owner", role: "OWNER", pinned: false, muted: false, archived: false, joinedAt: now, leftAt: null },
      { userId: "bob", role: "MEMBER", pinned: false, muted: false, archived: false, joinedAt: now, leftAt: null },
      { userId: "ex", role: "MEMBER", pinned: false, muted: false, archived: false, joinedAt: now, leftAt: now },
    ],
  });
}

/** Groupe avec un second administrateur, nommé par le créateur. */
function groupWithAdmin() {
  const c = group();
  c.addMembers(actor("owner"), ["admin"], now);
  c.setMemberRole(actor("owner"), "admin", "ADMIN");
  return c;
}

describe("Identité", () => {
  it("verrouille le compte après N échecs puis le refuse", () => {
    const u = user();
    for (let i = 0; i < 5; i++) u.recordFailedLogin(now, { maxFailedLogins: 5, lockoutMinutes: 15 });
    assert.equal(u.isLocked(now), true);
    throwsCode(() => u.assertCanAuthenticate(now), "RATE_LIMITED");
    assert.equal(u.isLocked(new Date(now.getTime() + 16 * 60_000)), false);
  });

  it("un compte désactivé ne peut plus ouvrir de session", () => {
    const u = user();
    u.disable();
    throwsCode(() => u.assertCanAuthenticate(now), "UNAUTHENTICATED");
  });

  it("applique la politique de mot de passe", () => {
    throwsCode(() => assertPasswordPolicy("court1", 10), "VALIDATION");
    throwsCode(() => assertPasswordPolicy("sanschiffreici", 10), "VALIDATION");
    assert.doesNotThrow(() => assertPasswordPolicy("Valide2026ok", 10));
  });

  it("normalise e-mails et identifiants", () => {
    assert.equal(normalizeEmail("  Jean.Dupont@CIS.cg "), "jean.dupont@cis.cg");
    throwsCode(() => normalizeEmail("pas-un-email"), "VALIDATION");
    assert.equal(baseUsername("Chloé", "Bouanga"), "chloe.bouanga");
  });
});

describe("Messagerie", () => {
  it("un non-membre ou ancien membre n'accède pas au fil", () => {
    const c = group();
    throwsCode(() => c.assertMember("intrus"), "NOT_FOUND");
    throwsCode(() => c.assertMember("ex"), "NOT_FOUND");
    assert.ok(c.assertMember("bob"));
  });

  it("seuls les administrateurs du groupe le gèrent, quel que soit leur rôle dans le système", () => {
    const c = groupWithAdmin();
    throwsCode(() => c.addMembers(actor("bob"), ["zoe"], now), "FORBIDDEN");
    // L'administrateur du système n'a aucun droit sur un groupe : ni membre, ni simple membre.
    assert.equal(c.canManage(actor("intrus", "SUPER_ADMIN")), false);
    throwsCode(() => c.addMembers(actor("intrus", "SUPER_ADMIN"), ["zoe"], now), "FORBIDDEN");
    throwsCode(() => c.addMembers(actor("bob", "SUPER_ADMIN"), ["zoe"], now), "FORBIDDEN");
    throwsCode(() => c.removeMember(actor("intrus", "SUPER_ADMIN"), "bob", now), "FORBIDDEN");
    throwsCode(() => c.setMemberRole(actor("intrus", "ADMIN"), "bob", "ADMIN"), "FORBIDDEN");
    throwsCode(() => c.setOnlyAdminsCanSend(actor("intrus", "SUPER_ADMIN"), true), "FORBIDDEN");
    assert.deepEqual(c.addMembers(actor("owner"), ["zoe", "bob"], now), ["zoe"]);
    assert.deepEqual(c.addMembers(actor("admin"), ["ex"], now), ["ex"]);
  });

  it("le créateur ne peut pas être retiré, même par un administrateur du groupe", () => {
    const c = groupWithAdmin();
    throwsCode(() => c.removeMember(actor("admin"), "owner", now), "FORBIDDEN");
    c.removeMember(actor("admin"), "bob", now);
    assert.equal(c.isMember("bob"), false);
  });

  it("un administrateur du groupe peut nommer un membre et lui retirer ce rôle", () => {
    const c = groupWithAdmin();
    c.setMemberRole(actor("owner"), "bob", "ADMIN");
    assert.equal(c.canManage(actor("bob")), true);
    c.setMemberRole(actor("bob"), "admin", "MEMBER");
    assert.equal(c.canManage(actor("admin")), false);
    throwsCode(() => c.setMemberRole(actor("bob"), "owner", "MEMBER"), "FORBIDDEN");
  });

  it("« seuls les admins écrivent » : le membre lit mais n'envoie plus, le réglage est réversible", () => {
    const c = groupWithAdmin();
    assert.equal(c.canSend("bob"), true);
    throwsCode(() => c.setOnlyAdminsCanSend(actor("bob"), true), "FORBIDDEN");
    assert.equal(c.setOnlyAdminsCanSend(actor("owner"), true), true);
    assert.equal(c.setOnlyAdminsCanSend(actor("admin"), true), false);
    throwsCode(() => c.assertCanSend("bob"), "FORBIDDEN");
    throwsCode(() => c.assertCanSend("intrus"), "NOT_FOUND");
    c.assertCanSend("owner");
    c.assertCanSend("admin");
    c.setMemberRole(actor("owner"), "bob", "ADMIN");
    assert.equal(c.canSend("bob"), true);
    c.setOnlyAdminsCanSend(actor("owner"), false);
    assert.equal(c.canSend("admin"), true);
  });

  it("un membre ne voit que les messages envoyés depuis son arrivée", () => {
    const c = group();
    const before = new Date(now.getTime() - 60_000);
    const later = new Date(now.getTime() + 60_000);
    assert.equal(c.canSeeMessage("bob", before), false);
    assert.equal(c.canSeeMessage("bob", now), true);
    assert.equal(c.canSeeMessage("bob", later), true);
    assert.equal(c.canSeeMessage("ex", later), false);
    assert.equal(c.canSeeMessage("intrus", later), false);
  });

  it("revenir dans un groupe repart de la date du retour", () => {
    const c = group();
    const back = new Date(now.getTime() + 3_600_000);
    c.addMembers(actor("owner"), ["ex"], back);
    assert.equal(c.canSeeMessage("ex", now), false);
    assert.equal(c.canSeeMessage("ex", back), true);
  });

  it("transmet la responsabilité quand le propriétaire quitte le groupe", () => {
    const c = group();
    c.removeMember(actor("owner"), "owner", now);
    assert.equal(c.isMember("owner"), false);
    assert.equal(c.member("bob")?.role, "OWNER");
  });

  it("clé directe indépendante de l'ordre des participants", () => {
    assert.equal(Conversation.directKey("b", "a"), Conversation.directKey("a", "b"));
  });

  it("modification limitée à l'auteur et à la fenêtre de temps", () => {
    const m = Message.restore({ id: "m", conversationId: "c", authorId: "bob", kind: "TEXT", body: "Bonjour", replyToId: null, forwarded: false, viewOnce: false, pinnedAt: null, editedAt: null, deletedAt: null, createdAt: now });
    throwsCode(() => m.edit("alice", "x", now, 15), "FORBIDDEN");
    throwsCode(() => m.edit("bob", "x", new Date(now.getTime() + 20 * 60_000), 15), "FORBIDDEN");
    m.edit("bob", "Bonjour à tous", new Date(now.getTime() + 60_000), 15);
    assert.equal(m.snapshot().body, "Bonjour à tous");
    assert.ok(m.snapshot().editedAt);
  });

  it("suppression logique réservée à l'auteur ou au modérateur", () => {
    const m = Message.restore({ id: "m", conversationId: "c", authorId: "bob", kind: "TEXT", body: "x", replyToId: null, forwarded: false, viewOnce: false, pinnedAt: null, editedAt: null, deletedAt: null, createdAt: now });
    throwsCode(() => m.delete("alice", now, false), "FORBIDDEN");
    m.delete("alice", now, true);
    assert.equal(m.isDeleted, true);
  });

  it("valide le contenu et détecte les mentions", () => {
    throwsCode(() => normalizeMessageBody("   ", false), "VALIDATION");
    assert.equal(normalizeMessageBody("", true), "");
    throwsCode(() => normalizeMessageBody("a".repeat(4001), false), "VALIDATION");
    assert.deepEqual(extractMentions("Salut @jean.dupont et @Sarah.Ibara, mail a@b.cg"), ["jean.dupont", "sarah.ibara"]);
  });

  it("calcule le statut agrégé des accusés", () => {
    assert.equal(aggregateStatus([{ deliveredAt: null, readAt: null }]), "SENT");
    assert.equal(aggregateStatus([{ deliveredAt: now, readAt: null }, { deliveredAt: now, readAt: now }]), "DELIVERED");
    assert.equal(aggregateStatus([{ deliveredAt: now, readAt: now }]), "READ");
  });
});

describe("Documents", () => {
  const policy = { maxFileSizeMb: 1, allowedExtensions: ["pdf", "png", "txt"] };
  const pdf = new TextEncoder().encode("%PDF-1.7 contenu");

  it("accepte un fichier conforme et impose le type MIME serveur", () => {
    const file = validateFile({ name: "rapport.pdf", bytes: pdf }, policy);
    assert.equal(file.mimeType, "application/pdf");
  });

  it("refuse extension interdite, contenu falsifié et taille excessive", () => {
    throwsCode(() => validateFile({ name: "virus.exe", bytes: pdf }, policy), "VALIDATION");
    throwsCode(() => validateFile({ name: "faux.pdf", bytes: new TextEncoder().encode("MZ...") }, policy), "VALIDATION");
    throwsCode(() => validateFile({ name: "gros.txt", bytes: new Uint8Array(2 * 1024 * 1024).fill(65) }, policy), "VALIDATION");
  });

  it("admet les messages vocaux hors liste d'extensions, avec signature vérifiée", () => {
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);
    assert.equal(validateFile({ name: "vocal.webm", bytes: webm, voice: true }, policy).mimeType, "audio/webm");
    throwsCode(() => validateFile({ name: "vocal.webm", bytes: webm }, policy), "VALIDATION");
    throwsCode(() => validateFile({ name: "vocal.webm", bytes: pdf, voice: true }, policy), "VALIDATION");
    throwsCode(() => validateFile({ name: "vocal.pdf", bytes: pdf, voice: true }, { ...policy, allowedExtensions: ["png"] }), "VALIDATION");
  });

  it("neutralise les chemins dans les noms de fichiers", () => {
    assert.equal(sanitizeFileName("..\\..\\windows\\system32.pdf"), "system32.pdf");
    assert.equal(sanitizeFileName("../../etc/passwd"), "passwd");
  });
});

describe("Notifications et annonces", () => {
  it("respecte « Ne pas déranger » et masque le contenu sur écran verrouillé", () => {
    const pref = { userId: "u", pushEnabled: true, pushPreview: false, presenceMode: "AUTO" as const };
    assert.equal(shouldPush(pref), true);
    assert.equal(shouldPush({ ...pref, presenceMode: "DND" }), false);
    assert.equal(lockScreenBody(pref, "Salaire confidentiel", "Nouveau message"), "Nouveau message");
    assert.equal(lockScreenBody({ ...pref, pushPreview: true }, "Bonjour", "Nouveau message"), "Bonjour");
  });

  it("annonces : direction pour tous, responsable pour son seul service", () => {
    assert.doesNotThrow(() => assertCanPublish(actor("dg", "DIRECTION"), null));
    throwsCode(() => assertCanPublish(actor("chef", "MANAGER", "it"), null), "FORBIDDEN");
    assert.doesNotThrow(() => assertCanPublish(actor("chef", "MANAGER", "it"), "it"));
    throwsCode(() => assertCanPublish(actor("chef", "MANAGER", "it"), "rh"), "FORBIDDEN");
    throwsCode(() => assertCanPublish(actor("bob"), "it"), "FORBIDDEN");
  });
});

describe("Inscription et invitations", () => {
  it("un compte en attente ne peut pas se connecter, puis le peut une fois validé", () => {
    const u = user({ status: "PENDING" });
    throwsCode(() => u.assertCanAuthenticate(now), "UNAUTHENTICATED");
    u.enable();
    assert.doesNotThrow(() => u.assertCanAuthenticate(now));
  });

  it("une inscription en attente peut être refusée", () => {
    const u = user({ status: "PENDING" });
    u.disable();
    assert.equal(u.status, "DISABLED");
  });

  it("l'invitation fait entrer dans un groupe, sans doublon ni conversation privée", () => {
    const c = group();
    assert.equal(c.admitInvited("nouveau", now), true);
    assert.equal(c.member("nouveau")?.role, "MEMBER");
    assert.equal(c.admitInvited("nouveau", now), false);
    assert.equal(c.admitInvited("ex", now), true);
    const direct = Conversation.restore({ ...c.snapshot(), type: "DIRECT" });
    assert.equal(direct.admitInvited("autre", now), false);
  });
});

describe("Logique WhatsApp", () => {
  const msg = (overrides: Partial<Parameters<typeof Message.restore>[0]> = {}) =>
    Message.restore({ id: "m", conversationId: "c", authorId: "bob", kind: "TEXT", body: "Salut", replyToId: null, forwarded: false, viewOnce: false, pinnedAt: null, editedAt: null, deletedAt: null, createdAt: now, ...overrides });

  it("supprimer pour tout le monde : l'auteur dans les 48 h, le responsable à tout moment", () => {
    assert.doesNotThrow(() => msg().delete("bob", new Date(now.getTime() + 47 * 3_600_000), false));
    throwsCode(() => msg().delete("bob", new Date(now.getTime() + 49 * 3_600_000), false), "FORBIDDEN");
    assert.doesNotThrow(() => msg().delete("chef", new Date(now.getTime() + 30 * 86_400_000), true));
    throwsCode(() => msg().delete("alice", now, false), "FORBIDDEN");
  });

  it("transfert interdit pour un message supprimé ou système", () => {
    assert.doesNotThrow(() => msg().assertForwardable());
    throwsCode(() => msg({ deletedAt: now }).assertForwardable(), "CONFLICT");
    throwsCode(() => msg({ kind: "SYSTEM" }).assertForwardable(), "VALIDATION");
  });

  it("archivage : désépingle, et un nouveau message ressort la discussion sauf en sourdine", () => {
    const c = group();
    c.setPinned("bob", true);
    c.setArchived("bob", true);
    assert.equal(c.member("bob")?.pinned, false);
    assert.deepEqual(c.recipientsToUnarchive("owner"), ["bob"]);
    c.setMuted("bob", true);
    assert.deepEqual(c.recipientsToUnarchive("owner"), []);
    assert.deepEqual(c.recipientsToUnarchive("bob"), []);
  });
});

describe("Permissions individuelles", () => {
  it("chaque permission appartient à exactement un module", () => {
    const listed = PERMISSION_MODULES.flatMap((m) => m.permissions.map((p) => p.code));
    assert.equal(new Set(listed).size, listed.length);
    assert.deepEqual([...listed].sort(), Object.values(PERMISSIONS).sort());
    for (const code of listed) assert.ok(PERMISSION_DESCRIPTIONS[code], code);
  });

  it("l'attribution des permissions est elle-même une permission sensible", () => {
    assert.ok(PRIVILEGED_PERMISSIONS.includes("permissions.manage"));
    assert.ok(PRIVILEGED_PERMISSIONS.includes("admins.manage"));
    assert.ok(!DEFAULT_ROLE_PERMISSIONS.COLLABORATOR.includes("permissions.manage"));
  });

  it("le superadministrateur détient tout ; un collaborateur garde ses fonctions de communication", () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.SUPER_ADMIN.length, Object.values(PERMISSIONS).length);
    for (const code of ["messages.send", "files.send", "calls.start", "meetings.create", "meetings.join", "statuses.publish", "groups.create"] as const) {
      assert.ok(DEFAULT_ROLE_PERMISSIONS.COLLABORATOR.includes(code), code);
    }
  });

  it("un retrait individuel d'un module ne touche pas les autres", () => {
    const result = effectivePermissions(DEFAULT_ROLE_PERMISSIONS.COLLABORATOR, [{ permission: "calls.start", effect: "DENY" }]);
    assert.ok(!result.includes("calls.start"));
    assert.ok(result.includes("messages.send"));
    assert.ok(result.includes("meetings.join"));
  });

  it("ajoute les permissions accordées et retire les permissions retirées", () => {
    const result = effectivePermissions(DEFAULT_ROLE_PERMISSIONS.MANAGER, [
      { permission: "groups.create", effect: "GRANT" },
      { permission: "messages.send", effect: "DENY" },
    ]);
    assert.ok(result.includes("groups.create"));
    assert.ok(result.includes("announcements.publish.department"));
    assert.ok(!result.includes("messages.send"));
    assert.deepEqual(result.sort(), DEFAULT_ROLE_PERMISSIONS.MANAGER.filter((p) => p !== "messages.send").sort());
  });

  it("sans ajustement, conserve exactement les permissions du rôle", () => {
    assert.deepEqual(effectivePermissions(DEFAULT_ROLE_PERMISSIONS.AUDITOR, []).sort(), [...DEFAULT_ROLE_PERMISSIONS.AUDITOR].sort());
  });
});

describe("Demandes de mise en relation", () => {
  const request = (kind: "DIRECT" | "GROUP_JOIN" | "GROUP_INVITE" = "DIRECT") =>
    ContactRequest.restore({
      id: "r1", kind, status: "PENDING", fromUserId: "alice", toUserId: kind === "GROUP_JOIN" ? null : "bob",
      conversationId: kind === "DIRECT" ? null : "g1", message: null, respondedById: null, createdAt: now, respondedAt: null,
    });

  it("le destinataire autorisé accepte une seule fois", () => {
    const r = request();
    r.respond("bob", true, true, now);
    assert.equal(r.status, "ACCEPTED");
    throwsCode(() => r.respond("bob", false, true, now), "CONFLICT");
  });

  it("refuse une réponse non autorisée", () => {
    throwsCode(() => request().respond("eve", true, false, now), "FORBIDDEN");
  });

  it("seul l'expéditeur annule sa demande", () => {
    const r = request();
    throwsCode(() => r.cancel("bob", now), "FORBIDDEN");
    r.cancel("alice", now);
    assert.equal(r.status, "CANCELLED");
  });

  it("désigne qui rejoint le groupe selon le type de demande", () => {
    assert.equal(request("GROUP_JOIN").beneficiaryId, "alice");
    assert.equal(request("GROUP_INVITE").beneficiaryId, "bob");
  });

  it("normalise le message d'accompagnement", () => {
    assert.equal(normalizeRequestMessage("  Bonjour   à  vous "), "Bonjour à vous");
    assert.equal(normalizeRequestMessage("   "), null);
    throwsCode(() => normalizeRequestMessage("x".repeat(501)), "VALIDATION");
  });
});

describe("Vu unique, mentions de groupe, icône", () => {
  const image = { isImage: true, mimeType: "image/png" };
  const voice = { isImage: false, mimeType: "audio/webm" };
  const pdf = { isImage: false, mimeType: "application/pdf" };
  const viewOnceMessage = () =>
    Message.restore({ id: "m", conversationId: "c1", authorId: "owner", kind: "IMAGE", body: "", replyToId: null, forwarded: false, viewOnce: true, pinnedAt: null, editedAt: null, deletedAt: null, createdAt: now });

  it("accepte une seule photo ou un seul vocal, sans légende", () => {
    assert.doesNotThrow(() => assertViewOnceContent("", [image]));
    assert.doesNotThrow(() => assertViewOnceContent("", [voice]));
    throwsCode(() => assertViewOnceContent("légende", [image]), "VALIDATION");
    throwsCode(() => assertViewOnceContent("", [image, image]), "VALIDATION");
    throwsCode(() => assertViewOnceContent("", [pdf]), "VALIDATION");
    throwsCode(() => assertViewOnceContent("", []), "VALIDATION");
  });

  it("un média à vue unique ne se transfère pas et ne se modifie pas", () => {
    throwsCode(() => viewOnceMessage().assertForwardable(), "VALIDATION");
    throwsCode(() => viewOnceMessage().edit("owner", "texte", now, 15), "FORBIDDEN");
  });

  it("produit un jeton de mention lisible par la syntaxe @", () => {
    assert.equal(groupMentionToken("Équipe Informatique"), "equipe.informatique");
    assert.equal(groupMentionToken("RH"), "groupe.rh");
    assert.deepEqual(extractMentions(`Bonjour @${groupMentionToken("Équipe Informatique")} et @tous`), ["equipe.informatique", "tous"]);
  });

  it("seul un administrateur du groupe change l'icône", () => {
    const c = group();
    throwsCode(() => c.setAvatar(actor("bob"), "cle.png"), "FORBIDDEN");
    assert.equal(c.setAvatar(actor("owner"), "cle.png"), null);
    assert.equal(c.setAvatar(actor("owner"), "autre.png"), "cle.png");
  });
});

describe("Réunions", () => {
  const details = { title: "Point d'équipe", startsAt: new Date(now.getTime() + 3_600_000), durationMinutes: 60 };

  it("génère des codes de lien valides", () => {
    const code = generateMeetingCode();
    assert.ok(isMeetingCode(code), code);
    assert.equal(isMeetingCode("../../etc"), false);
  });

  it("valide titre, date et durée", () => {
    assert.equal(normalizeMeetingDetails(details, now).durationMinutes, 60);
    throwsCode(() => normalizeMeetingDetails({ ...details, title: " " }, now), "VALIDATION");
    throwsCode(() => normalizeMeetingDetails({ ...details, startsAt: new Date(now.getTime() - 3_600_000) }, now), "VALIDATION");
    throwsCode(() => normalizeMeetingDetails({ ...details, startsAt: new Date("pas une date") }, now), "VALIDATION");
    throwsCode(() => normalizeMeetingDetails({ ...details, durationMinutes: 5 }, now), "VALIDATION");
  });

  it("suit l'état de la réunion : on peut entrer en avance, pas après la fin ni si elle est annulée", () => {
    const meeting = { startsAt: details.startsAt, durationMinutes: 60, cancelledAt: null };
    assert.equal(meetingState(meeting, now), "UPCOMING");
    assert.doesNotThrow(() => assertJoinable(meeting, now));
    assert.equal(meetingState(meeting, new Date(details.startsAt.getTime() + 60_000)), "LIVE");
    const later = new Date(details.startsAt.getTime() + 4 * 3_600_000);
    assert.equal(meetingState(meeting, later), "ENDED");
    throwsCode(() => assertJoinable(meeting, later), "CONFLICT");
    throwsCode(() => assertJoinable({ ...meeting, cancelledAt: now }, now), "CONFLICT");
  });
});

describe("Statuts", () => {
  it("exige un texte ou une image, et limite la longueur", () => {
    assert.equal(normalizeStatusText("  Bonjour  ", false), "Bonjour");
    assert.equal(normalizeStatusText("", true), null);
    throwsCode(() => normalizeStatusText(" ", false), "VALIDATION");
    throwsCode(() => normalizeStatusText("x".repeat(701), false), "VALIDATION");
  });

  it("n'accepte que les fonds connus", () => {
    assert.equal(isStatusBackground("ocean"), true);
    assert.equal(isStatusBackground("constructor"), false);
  });
});

describe("Apparence", () => {
  it("accepte les palettes et les couleurs #rrggbb, rien d'autre", () => {
    assert.ok(isAccent("violet"));
    assert.ok(isAccent("#2056d5"));
    for (const value of ["toString", "constructor", "#fff", "#GGGGGG", "#2056D5", "red", "#2056d5;x", ""]) assert.equal(isAccent(value), false, value);
  });

  it("normalise la saisie libre d'une couleur", () => {
    assert.equal(normalizeHexColor(" 2056D5 "), "#2056d5");
    assert.equal(normalizeHexColor("#2056d5"), "#2056d5");
    assert.equal(normalizeHexColor("#20"), null);
    assert.equal(normalizeHexColor("url(x)"), null);
  });

  it("déduit onze nuances, du plus clair au plus foncé, la couleur étant la nuance 500", () => {
    const shades = accentShades("#2056d5");
    assert.equal(shades.length, 11);
    assert.equal(shades[5], "#2056d5");
    assert.ok(shades.every((shade) => /^#[0-9a-f]{6}$/.test(shade)));
    assert.ok(contrastWithWhite(shades[0]) < contrastWithWhite(shades[5]) && contrastWithWhite(shades[5]) < contrastWithWhite(shades[10]));
  });

  it("dérive une seconde teinte plus foncée pour une couleur personnalisée", () => {
    const { color, to } = accentColors("#2056d5");
    assert.equal(color, "#2056d5");
    assert.ok(contrastWithWhite(to) > contrastWithWhite(color));
  });

  it("mesure le contraste avec le blanc", () => {
    assert.ok(Math.abs(contrastWithWhite("#000000") - 21) < 0.01);
    assert.ok(Math.abs(contrastWithWhite("#ffffff") - 1) < 0.01);
  });

  it("classe chaque palette dans une famille et lui associe sa règle CSS", () => {
    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
    const families = ACCENT_FAMILIES.map((f) => f.id as string);
    for (const code of ACCENT_CODES) {
      assert.ok(families.includes(ACCENTS[code].family), code);
      // Violet : valeurs par défaut du thème, sans règle dédiée.
      if (code !== "violet") assert.ok(css.includes(`[data-accent="${code}"] { --color-brand: ${ACCENTS[code].color};`), code);
    }
  });

  it("refuse une couleur invalide dans les paramètres de l'entreprise", () => {
    assert.ok(platformSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, defaultAccent: "#2056d5" }).success);
    assert.equal(platformSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, defaultAccent: "rouge" }).success, false);
  });
});

describe("Salles de réunion", () => {
  it("reconnaît un code, avec ou sans tirets, ou dans un lien complet", () => {
    assert.equal(parseMeetingCode("abc-defg-hij"), "abc-defg-hij");
    assert.equal(parseMeetingCode(" ABCDEFGHIJ "), "abc-defg-hij");
    assert.equal(parseMeetingCode("https://connect.cis-congo.cg/reunions/abc-defg-hij"), "abc-defg-hij");
    assert.equal(parseMeetingCode("abc"), null);
    assert.equal(parseMeetingCode("abc-defg-hi1"), null);
  });

  it("exige un nom d'invité lisible et retire les caractères de contrôle", () => {
    assert.equal(normalizeGuestName("  Marie   Dupont\u0007 "), "Marie Dupont");
    throwsCode(() => normalizeGuestName(" a "), "VALIDATION");
    throwsCode(() => normalizeGuestName("x".repeat(61)), "VALIDATION");
    throwsCode(() => normalizeGuestName(42), "VALIDATION");
  });

  it("ignore un message de chat vide et limite sa longueur", () => {
    assert.equal(normalizeMeetingChat("   "), null);
    assert.equal(normalizeMeetingChat(12), null);
    assert.equal(normalizeMeetingChat(" salut "), "salut");
    assert.equal(normalizeMeetingChat("x".repeat(600))?.length, MAX_MEETING_CHAT_LENGTH);
  });

  it("n'accepte que les réactions proposées", () => {
    assert.ok(isMeetingReaction("👍"));
    assert.equal(isMeetingReaction("<script>"), false);
    assert.equal(isMeetingReaction(undefined), false);
  });

  it("considère terminée une réunion à laquelle l'organisateur a mis fin", () => {
    const meeting = { startsAt: now, durationMinutes: 60, cancelledAt: null };
    assert.equal(roomMeetingState(meeting, now), "LIVE");
    assert.equal(roomMeetingState({ ...meeting, endedAt: now }, now), "ENDED");
  });
});

describe("Relais TURN", () => {
  it("calcule des identifiants temporaires au format attendu par coturn", () => {
    const { username, credential } = turnCredentials("secret", 1_000_000, 3600);
    assert.equal(username, "4600");
    assert.equal(credential, hmacForTurn("sha1", "secret").update("4600").digest("base64"));
  });

  it("change d'identifiants avec le temps : ils expirent", () => {
    assert.notEqual(turnCredentials("secret", 1_000_000).username, turnCredentials("secret", 9_000_000).username);
  });
});
