/**
 * Nombre de personnes dans une salle : les salles vivent dans le serveur Socket.IO (server.ts),
 * les Route Handlers Next.js les consultent via ce registre, comme pour le hub temps réel.
 */
type PresenceReader = (meetingId: string) => number;

const registry = globalThis as unknown as { __cisMeetingPresence?: PresenceReader };

export function registerMeetingPresence(reader: PresenceReader): void {
  registry.__cisMeetingPresence = reader;
}

export function meetingPresence(meetingId: string): number {
  return registry.__cisMeetingPresence?.(meetingId) ?? 0;
}
