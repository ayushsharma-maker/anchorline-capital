// Verifies the system mailbox credentials (SMTP + IMAP login only; sends nothing).
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
const user = process.env.MAIL_ADDRESS, pass = (process.env.MAIL_APP_PASSWORD || "").replace(/\s+/g, "");
try {
  await nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } }).verify();
  console.log("SMTP login: OK");
} catch (e) { console.log("SMTP login: FAILED —", e.response || e.message); }
const c = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass }, logger: false });
try {
  await c.connect(); const s = await c.status("INBOX", { messages: true }); console.log("IMAP login: OK — inbox has", s.messages, "messages"); await c.logout();
} catch (e) { console.log("IMAP login: FAILED —", e.responseText || e.message); }
