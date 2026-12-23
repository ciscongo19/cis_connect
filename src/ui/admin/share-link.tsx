"use client";

import { useState } from "react";
import { Copy, Mail, MessageCircle, Send, Share2 } from "lucide-react";

/**
 * Transmission d'un lien sans serveur d'e-mail : copie, WhatsApp, SMS, e-mail
 * ou partage natif du téléphone (Web Share API).
 */
export function ShareLink({ link, email, message }: { link: string; email?: string; message: string }) {
  const [copied, setCopied] = useState(false);
  const text = `${message}\n${link}`;
  const subject = "Invitation à rejoindre CIS Connect";

  const share = async () => {
    if (navigator.share) await navigator.share({ title: subject, text: message, url: link }).catch(() => {});
    else await navigator.clipboard.writeText(text).then(() => setCopied(true));
  };

  const action = "btn-ghost flex-1 py-2 text-xs";
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className="input font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Lien" />
        <button className="btn-ghost" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
          <Copy className="size-4" /> {copied ? "Copié" : "Copier"}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <a className={action} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
          <MessageCircle className="size-4 text-success" /> WhatsApp
        </a>
        <a className={action} href={`sms:?&body=${encodeURIComponent(text)}`}>
          <Send className="size-4 text-sky" /> SMS
        </a>
        <a className={action} href={`mailto:${email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}>
          <Mail className="size-4 text-amber" /> E-mail
        </a>
        <button className={action} onClick={share}>
          <Share2 className="size-4 text-brand" /> Partager
        </button>
      </div>
    </div>
  );
}
