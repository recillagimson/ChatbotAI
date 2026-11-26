/**
 * Deterministic floor under the AI disqualify screen (lib/conversation-screen.ts) for
 * the two cases a person should never have to say twice: a plain "not interested" and
 * an insult aimed at us.
 *
 * Why it exists (live, 2026-11-26): the screen does tag "not interested" as a
 * rejection, but its two-strike grace (decideDisqualify) let the FIRST rejection from
 * any lead the bot had already answered through, so the bot replied "no worries..."
 * and, because the thread was never tagged, the follow-up drip kept messaging people
 * who had said no. 11 of 14 such leads on one bot got a reply and/or a follow-up.
 *
 * Three verdicts:
 * - "rejection": the newest message is ONLY a refusal ("not interested", "Sorry not
 *   interested anymore", "I'm not interested right now", "leave me alone", "remove me").
 *   Certain: silence now, no grace.
 * - "abuse": an insult aimed at the reader ("f*** you", "f*** off", "stfu"). Certain.
 *   Swearing about their own situation ("my credit is f***ed") is NOT here; the AI
 *   screen keeps treating that as a frustrated lead.
 * - "decline": a bare "no thanks" / "no thank you". It can turn down the whole offer or
 *   just a small one ("want me to send some results?" "no thanks"), so it stays with
 *   the AI screen, which reads it against the bot's last message. Only when the screen
 *   ALSO calls it a rejection is it treated as certain (no grace).
 *
 * Whole-message by design: "not interested in getting credit, just clean up my file" is
 * a lead choosing their goal, so anything beyond the refusal and polite filler
 * ("sorry", "thanks", "right now", "anymore") falls through to the AI screen. A burst
 * (several lines joined by "\n") is judged on its NEWEST line only.
 *
 * Pure, multi-tenant (no client wording), never throws.
 */
import { normalizeShortReply } from "./conversation-screen";

export type RejectionVerdict = "rejection" | "abuse" | "decline" | null;

/** Refusals that mean "stop" on their own, once surrounding filler is removed. */
const CORE_REJECTIONS = new Set<string>([
  "not interested",
  "no interest",
  "no longer interested",
  "not interested anymore",
  "im not interested",
  "i am not interested",
  "im no longer interested",
  "not for me",
  "this is not for me",
  "this isnt for me",
  "its not for me",
  "leave me alone",
  "please leave me alone",
  "stop messaging me",
  "stop texting me",
  "stop contacting me",
  "stop sending me messages",
  "dont message me",
  "do not message me",
  "dont text me",
  "do not text me",
  "dont contact me",
  "do not contact me",
  "dont message me again",
  "do not message me again",
  "remove me",
  "remove me from your list",
  "take me off your list",
  "lose my number",
  "i dont want it",
  "i dont want this",
  "i do not want this",
  "not looking for this",
  "not looking for help",
  "i dont need this",
  "i dont need help",
  "dont need it",
  "dont need this",
  // Spanish (accents are folded by normalizeShortReply)
  "no me interesa",
  "ya no me interesa",
  "no estoy interesado",
  "no estoy interesada",
  "no gracias no me interesa",
  "dejame en paz",
  "no me escribas",
  "no me escribas mas",
]);

/** A bare polite decline: needs the AI screen to agree before it is final. */
const DECLINES = new Set<string>([
  "no thanks",
  "no thank you",
  "nah thanks",
  "nah thank you",
  "no thanks im good",
  "no thank you im good",
  "no im good thank you",
  "no thx",
  "no ty",
  "nope thanks",
  "no gracias",
]);

/** Filler that may sit in front of a refusal ("Sorry not interested", "Oh no thanks"). */
const LEADING = [
  "sorry", "im sorry", "oh", "ok", "okay", "hey", "hi", "hello", "well", "um", "uh",
  "honestly", "actually", "but", "yeah", "ya", "no", "nah", "nope", "thanks", "thank you",
  "please", "pls", "plz", "lo siento", "perdon", "hola", "pero", "por favor",
];

/** Filler that may follow a refusal ("not interested right now, thanks"). */
const TRAILING = [
  "anymore", "any more", "right now", "rn", "now", "at this time", "at the moment",
  "atm", "for now", "at all", "though", "tho", "sorry", "thanks", "thank you", "thx",
  "ty", "but thanks", "but thank you", "bye", "please", "pls", "plz", "really",
  "man", "sir", "maam", "bro", "good luck", "god bless", "have a good day",
  "have a great day", "have a nice day", "appreciate it", "anyways", "anyway",
  "gracias", "por favor", "ahora", "ahorita",
];

/** Insults aimed at the reader: matched as whole words anywhere in the message. */
const ABUSE = [
  "fuck you", "fuck u", "fuck off", "fuck yourself", "go fuck yourself", "fuck outta here",
  "fuck out of here", "fuck this bot", "fuck your", "fuk you", "fck you", "fk you",
  "stfu", "shut the fuck up", "shut up bitch", "suck my dick", "kiss my ass",
  "eat shit", "piece of shit", "son of a bitch", "screw you", "go to hell", "kys",
  "kill yourself", "dumb bitch", "stupid bitch", "you bitch", "ur a bitch",
  "youre a bitch", "bitch ass", "motherfucker", "mother fucker",
  "chinga tu madre", "vete a la mierda", "hijo de puta",
];

/**
 * Peel filler off both ends one word-group at a time (longest first, so "but thank you"
 * beats "but") and return the FIRST verdict any intermediate form matches. Checking at
 * every step matters: "oh no thanks" must stop at "no thanks" before "no" is peeled too.
 */
function classifyStripped(s: string): "rejection" | "decline" | null {
  const verdict = (x: string) =>
    CORE_REJECTIONS.has(x) ? "rejection" : DECLINES.has(x) ? "decline" : null;
  const lead = [...LEADING].sort((a, b) => b.length - a.length);
  const trail = [...TRAILING].sort((a, b) => b.length - a.length);
  let cur = s.trim();
  for (let guard = 0; guard < 20; guard++) {
    const v = verdict(cur);
    if (v) return v;
    let next: string | null = null;
    for (const w of lead) {
      if (cur.startsWith(`${w} `)) {
        next = cur.slice(w.length + 1).trim();
        break;
      }
    }
    if (next === null) {
      for (const w of trail) {
        if (cur.endsWith(` ${w}`)) {
          next = cur.slice(0, cur.length - w.length - 1).trim();
          break;
        }
      }
    }
    if (!next || next === cur) return null;
    cur = next;
  }
  return null;
}

/** The newest non-empty line of a (possibly burst) message, normalized. */
function newestLine(text: string): string {
  const lines = String(text ?? "")
    .split("\n")
    .map(normalizeShortReply)
    .filter((l) => l.length > 0);
  return lines.length ? lines[lines.length - 1] : "";
}

export function detectRejection(text: string | null | undefined): RejectionVerdict {
  try {
    if (typeof text !== "string" || !text.trim()) return null;
    // Abuse anywhere in the whole message (any line).
    const whole = ` ${normalizeShortReply(text.replace(/\n/g, " "))} `;
    for (const phrase of ABUSE) {
      if (whole.includes(` ${phrase} `)) return "abuse";
    }
    const line = newestLine(text);
    if (!line) return null;
    return classifyStripped(line);
  } catch {
    return null; // fail-open: the AI screen still runs
  }
}
