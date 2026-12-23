import { Fragment } from "react";
import Link from "next/link";
import { ALL_MEMBERS_MENTION } from "@/modules/messaging/domain/message";

const TOKEN = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]|@[a-z0-9][a-z0-9.]{1,58}[a-z0-9])/gi;

/** Lien de réunion de l'application : ouvert dans l'application, quelle que soit l'adresse du serveur dans le lien. */
function meetingPath(url: string): string | null {
  try {
    const { pathname } = new URL(url);
    return /^\/reunions\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(pathname) ? pathname : null;
  } catch {
    return null;
  }
}

/**
 * Texte de message : liens cliquables et mentions mises en valeur. React échappe le reste (anti-XSS).
 * `groupLinks` : jeton de mention → discussion, pour les groupes de l'utilisateur.
 */
export function RichText({ text, selfUsername, groupLinks }: { text: string; selfUsername: string; groupLinks?: Record<string, string> }) {
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        if (part.startsWith("@")) {
          const token = part.slice(1).toLowerCase();
          const group = groupLinks?.[token];
          if (group) {
            return (
              <Link key={i} href={`/messages/${group}`} className="rounded px-0.5 font-medium text-brand underline underline-offset-2">
                {part}
              </Link>
            );
          }
          const self = token === selfUsername || token === ALL_MEMBERS_MENTION;
          return (
            <span key={i} className={`rounded px-0.5 font-medium ${self ? "bg-brand/25 text-ink" : "text-brand"}`}>
              {part}
            </span>
          );
        }
        const meeting = meetingPath(part);
        if (meeting) {
          return (
            <Link key={i} href={meeting} className="break-all text-sky underline underline-offset-2">
              {part}
            </Link>
          );
        }
        return (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-sky underline underline-offset-2">
            {part}
          </a>
        );
      })}
    </>
  );
}
