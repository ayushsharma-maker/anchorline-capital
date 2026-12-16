// Securely writes secrets into .env.local without echoing them.
// Usage: node scripts/set-secrets.mjs ALPACA_KEY_ID ALPACA_SECRET_KEY
// Each value is typed/pasted at a hidden prompt; nothing is printed, logged or saved elsewhere.
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import { stdin, stdout } from "node:process";

const FILE = new URL("../.env.local", import.meta.url);
const keys = process.argv.slice(2);
if (!keys.length) {
  console.error("Usage: node scripts/set-secrets.mjs NAME [NAME...]");
  process.exit(1);
}

function hiddenPrompt(label) {
  return new Promise((resolve) => {
    stdout.write(`${label} (input hidden, press Enter when done): `);
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";
    const onData = (buf) => {
      for (const ch of buf.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          return resolve(value.trim());
        }
        if (ch === "\u0003") process.exit(130); // Ctrl+C
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

let env = readFileSync(FILE, "utf8");
for (const k of keys) {
  if (!/^[A-Z0-9_]+$/.test(k)) throw new Error(`Bad variable name ${k}`);
  let v = "";
  while (!v) {
    v = await hiddenPrompt(k);
    // Google shows App Passwords as "abcd efgh ijkl mnop"; the spaces are not part of the password.
    if (k === "MAIL_APP_PASSWORD") v = v.replace(/\s+/g, "");
    if (!v) console.log("  Empty value — try again.");
    else if (/\s/.test(v)) {
      console.log("  Value contains spaces — try again.");
      v = "";
    }
  }
  const line = `${k}=${v}`;
  const re = new RegExp(`^${k}=.*$`, "m");
  env = re.test(env) ? env.replace(re, () => line) : `${env.trimEnd()}\n${line}\n`;
  console.log(`  ✓ ${k} saved (${v.length} characters)`);
}
writeFileSync(FILE, env);
chmodSync(FILE, 0o600);
console.log("\nSaved to .env.local (private file, git-ignored). You can close this tab.");
