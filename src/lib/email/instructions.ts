import "server-only";
import { q, q1 } from "../db";
import { generateJson, geminiConfigured } from "../gemini";
import { DEFAULT_RULES, RULE_DESCRIPTIONS, HARD_BOUNDS, getRules, setRule, clampRule, type Rules } from "../rules";
import { logEvent } from "../log";
import { fetchRecentMail, sendMail, mailConfigured, type InboundMail } from "./mailbox";

type Parsed = {
  is_condition_change: boolean;
  summary: string;
  changes: { rule: string; value_json: string; reason: string }[];
  unsupported_requests: string[];
};

const SCHEMA = {
  type: "object",
  properties: {
    is_condition_change: { type: "boolean", description: "true only if the email changes how the trading pilot should operate" },
    summary: { type: "string", description: "one-sentence plain summary of what the email asks for" },
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          rule: { type: "string", description: "one of the rule keys listed" },
          value_json: { type: "string", description: "new value as JSON, e.g. 5, true, [\"TSLA\"], \"2026-12-18\"" },
          reason: { type: "string" },
        },
        required: ["rule", "value_json", "reason"],
      },
    },
    unsupported_requests: { type: "array", items: { type: "string" }, description: "requests that cannot be expressed as rule changes" },
  },
  required: ["is_condition_change", "summary", "changes", "unsupported_requests"],
};

function authLooksForged(authResults: string) {
  // Gmail stamps Authentication-Results. An explicit SPF *and* DKIM failure means a spoofed sender.
  const a = authResults.toLowerCase();
  return /spf=(fail|softfail)/.test(a) && /dkim=(fail|none)/.test(a) && !/dmarc=pass/.test(a);
}

async function parseInstruction(mail: InboundMail, rules: Rules): Promise<Parsed> {
  const ruleList = (Object.keys(DEFAULT_RULES) as (keyof Rules)[])
    .map((k) => `- ${k} (current: ${JSON.stringify(rules[k])}${HARD_BOUNDS[k] ? `, allowed range ${HARD_BOUNDS[k][0]}–${HARD_BOUNDS[k][1]}` : ""}): ${RULE_DESCRIPTIONS[k]}`)
    .join("\n");
  const r = await generateJson<Parsed>({
    purpose: "email",
    system: `You translate emails from Karthik, investment head at Anchorline Capital, into changes to the rules of an automated paper-trading pilot.
Map each requested change onto the rule keys provided. Percentages are numbers (5% -> 5). Dates are YYYY-MM-DD (the pilot is in December 2026).
"Stop/pause trading" -> trading_enabled=false; "resume" -> true. Ticker lists replace the existing list unless the email says add/remove — then return the full resulting list.
Sector restrictions go into blocked_sectors. Any other standing constraint that has no rule key (e.g. "prefer large caps", "avoid companies reporting earnings") goes into extra_instructions as the FULL resulting list (keep existing items unless told to drop them).
If the email is not about how the pilot should trade (greetings, newsletters, questions, spam), set is_condition_change=false and return no changes.`,
    prompt: `Rules and current values:\n${ruleList}\n\nEMAIL\nFrom: ${mail.from}\nSubject: ${mail.subject}\nDate: ${mail.date.toISOString()}\n\n${mail.text.slice(0, 4000)}`,
    schema: SCHEMA,
    temperature: 0,
  });
  return r.data;
}

export async function processInbox() {
  const result = { checked: 0, applied: 0, ignored: 0, errors: 0 };
  if (!mailConfigured()) return { ...result, note: "mailbox not configured" };
  const self = (process.env.MAIL_ADDRESS || "").toLowerCase();
  const allowed = (process.env.INSTRUCTIONS_FROM || "squad_1@pg27.mesaschool.co").toLowerCase().split(",").map((s) => s.trim());
  const mails = await fetchRecentMail(4);
  for (const mail of mails.sort((a, b) => a.date.getTime() - b.date.getTime())) {
    if (mail.from === self) continue;
    const seen = await q1(`select 1 from emails where message_id = $1`, [mail.messageId]);
    if (seen) continue;
    result.checked++;
    const base = [mail.messageId, mail.from, self, mail.subject.slice(0, 300), mail.text.slice(0, 6000), mail.date.toISOString()];
    if (!allowed.includes(mail.from)) {
      await q(`insert into emails (direction, message_id, kind, from_addr, to_addr, subject, body, received_at, status, notes) values ('in',$1,'unrelated',$2,$3,$4,$5,$6,'ignored','Sender is not the authorised Anchorline address')`, base);
      result.ignored++;
      continue;
    }
    if (authLooksForged(mail.authResults)) {
      await q(`insert into emails (direction, message_id, kind, from_addr, to_addr, subject, body, received_at, status, notes) values ('in',$1,'suspicious',$2,$3,$4,$5,$6,'ignored','SPF and DKIM both failed — possible spoofed sender')`, base);
      await logEvent("email", `Ignored possibly spoofed email "${mail.subject}"`, null, "warn");
      result.ignored++;
      continue;
    }
    // Claim the message first so a parallel run can never apply it twice.
    const row = await q1<{ id: number }>(
      `insert into emails (direction, message_id, kind, from_addr, to_addr, subject, body, received_at, status) values ('in',$1,'instruction',$2,$3,$4,$5,$6,'processing') on conflict (message_id) do nothing returning id`,
      base,
    );
    if (!row) continue;
    try {
      if (!geminiConfigured()) throw new Error("Gemini not configured — cannot interpret instructions yet");
      const rules = await getRules();
      const parsed = await parseInstruction(mail, rules);
      if (!parsed.is_condition_change || !parsed.changes.length) {
        await q(`update emails set kind='unrelated', status='no_change', notes=$2 where id=$1`, [row.id, parsed.summary + (parsed.unsupported_requests.length ? ` | Not supported: ${parsed.unsupported_requests.join("; ")}` : "")]);
        if (parsed.unsupported_requests.length && parsed.is_condition_change) await ack(mail, [], [], parsed);
        result.ignored++;
        continue;
      }
      const applied: string[] = [];
      const rejected: string[] = [];
      for (const c of parsed.changes) {
        const key = c.rule as keyof Rules;
        if (!(key in DEFAULT_RULES)) {
          rejected.push(`${c.rule}: not a recognised rule`);
          continue;
        }
        let value: unknown;
        try {
          value = JSON.parse(c.value_json);
        } catch {
          value = c.value_json;
        }
        const chk = clampRule(key, value);
        if (!chk.ok) {
          rejected.push(chk.error!);
          continue;
        }
        const res = await setRule(key, chk.value, `Email from ${mail.from} (“${mail.subject}”): ${c.reason}`, row.id);
        if (res.changed) applied.push(`${key}: ${JSON.stringify(res.old)} → ${JSON.stringify(res.value)}`);
      }
      await q(`update emails set status=$2, notes=$3 where id=$1`, [row.id, applied.length ? "applied" : "no_change", [parsed.summary, ...applied, ...rejected.map((r) => `REJECTED ${r}`)].join(" | ")]);
      await logEvent("rules", `Instruction email applied: ${applied.join("; ") || "no effective change"}`, { emailId: row.id, rejected }, applied.length ? "warn" : "info");
      await ack(mail, applied, rejected, parsed);
      result.applied += applied.length;
    } catch (e) {
      result.errors++;
      // Release the claim so the next cycle retries.
      await q(`delete from emails where id=$1 and status='processing'`, [row.id]);
      await logEvent("email", `Could not process instruction "${mail.subject}": ${(e as Error).message}`, null, "error");
    }
  }
  return result;
}

async function ack(mail: InboundMail, applied: string[], rejected: string[], parsed: Parsed) {
  const lines = [
    `Hello Karthik,`,
    ``,
    `The Anchorline AI desk received your email “${mail.subject}”.`,
    `Understood as: ${parsed.summary}`,
    ``,
    applied.length ? `Applied from now on:\n${applied.map((a) => `  • ${a}`).join("\n")}` : `No rule needed to change.`,
    rejected.length ? `\nNot applied (outside the hard-coded safety limits or not recognised):\n${rejected.map((a) => `  • ${a}`).join("\n")}` : ``,
    parsed.unsupported_requests.length ? `\nCannot be automated:\n${parsed.unsupported_requests.map((a) => `  • ${a}`).join("\n")}` : ``,
    ``,
    `Every change is recorded in the rule-change log on the dashboard.`,
    `— Anchorline Capital AI Desk (paper-trading pilot)`,
  ].filter((l) => l !== undefined);
  const text = lines.join("\n");
  const subject = `Re: ${mail.subject}`.slice(0, 200);
  try {
    const id = await sendMail({ to: mail.from, subject, text, inReplyTo: mail.messageId });
    await q(`insert into emails (direction, message_id, kind, from_addr, to_addr, subject, body, status) values ('out',$1,'ack',$2,$3,$4,$5,'sent')`, [id, process.env.MAIL_ADDRESS, mail.from, subject, text]);
  } catch (e) {
    await logEvent("email", `Acknowledgement failed: ${(e as Error).message}`, null, "error");
  }
}
