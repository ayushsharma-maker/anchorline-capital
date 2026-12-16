import "server-only";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

/**
 * Mailbox access over TLS (SMTP 465 / IMAP 993). Credentials come only from server-side
 * environment variables (a revocable Google App Password, never the account password),
 * and are never sent to the browser or committed to the repository.
 */
export function mailConfigured() {
  return Boolean(process.env.MAIL_ADDRESS && process.env.MAIL_APP_PASSWORD);
}

const host = () => {
  const addr = process.env.MAIL_ADDRESS || "";
  return {
    smtp: process.env.MAIL_SMTP_HOST || "smtp.gmail.com",
    imap: process.env.MAIL_IMAP_HOST || (addr.endsWith("@outlook.com") || addr.endsWith("@hotmail.com") ? "outlook.office365.com" : "imap.gmail.com"),
  };
};

const auth = () => ({ user: process.env.MAIL_ADDRESS!, pass: (process.env.MAIL_APP_PASSWORD || "").replace(/\s+/g, "") });

export async function sendMail(opts: { to: string; subject: string; text: string; html?: string; inReplyTo?: string }) {
  const transport = nodemailer.createTransport({ host: host().smtp, port: 465, secure: true, auth: auth() });
  const info = await transport.sendMail({
    from: `Anchorline Capital AI Desk <${process.env.MAIL_ADDRESS}>`,
    to: opts.to,
    subject: opts.subject,
    text: opts.text,
    html: opts.html,
    inReplyTo: opts.inReplyTo,
    references: opts.inReplyTo,
  });
  return info.messageId as string;
}

export type InboundMail = {
  messageId: string;
  from: string;
  subject: string;
  text: string;
  date: Date;
  authResults: string;
};

/** Read recent messages from the inbox (read-only; nothing is deleted or modified). */
export async function fetchRecentMail(sinceDays = 4): Promise<InboundMail[]> {
  const client = new ImapFlow({ host: host().imap, port: 993, secure: true, auth: auth(), logger: false });
  await client.connect();
  const out: InboundMail[] = [];
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const since = new Date(Date.now() - sinceDays * 86400_000);
      const uids = (await client.search({ since }, { uid: true })) || [];
      const recent = uids.slice(-60);
      if (recent.length) {
        for await (const msg of client.fetch(recent, { source: true, envelope: true }, { uid: true })) {
          if (!msg.source) continue;
          const parsed = await simpleParser(msg.source);
          const from = parsed.from?.value?.[0]?.address?.toLowerCase() || "";
          const ar = parsed.headers.get("authentication-results");
          out.push({
            messageId: parsed.messageId || `uid-${msg.uid}`,
            from,
            subject: parsed.subject || "",
            text: (parsed.text || "").slice(0, 8000),
            date: parsed.date || new Date(),
            authResults: typeof ar === "string" ? ar : Array.isArray(ar) ? ar.join(" ") : ar ? JSON.stringify(ar) : "",
          });
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return out;
}
