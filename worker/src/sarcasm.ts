/**
 * MOMUS critic — sarcasm ranker.
 * Statement and Action are the two legal actors.
 * Score the gap when they are separable; return unscored when fused.
 * No treasury keys in this module.
 */

export type RankStatus = "ranked" | "unscored";
export type Delimitation =
  | "separable"
  | "separable_hyperbole"
  | "brigaded"
  | "performative_identity";
export type RankBand =
  | "aligned"
  | "irony"
  | "satire"
  | "hyperbole_watts"
  | "collapse_watch"
  | "unscored";
export type ActorName = "statement" | "action" | "fused" | "statement_as_action";

export type RankInput = {
  statement: string;
  action?: string;
  intent?: boolean;
  imminence?: boolean;
  likelihood?: boolean;
};

export type RankResult = {
  rank_id: string;
  finding_id?: string;
  status: RankStatus;
  actors: ActorName[];
  alignment?: number;
  sarcasm: number | null;
  band?: RankBand;
  delimitation: Delimitation;
  holding: string;
};

const HOLDING = {
  obrien: "United States v. O'Brien, 391 U.S. 367 (1968)",
  watts: "Watts v. United States, 394 U.S. 705 (1969)",
  fused: "Giboney/Brandenburg: statement fused to action",
  performative: "Statement is the legal act",
} as const;

const PERFORMATIVE =
  /\b(?:i|we)\s+(?:hereby\s+)?(?:accept|revoke|pay|deploy|grant|assent|agree|offer|confirm|declare|promise)\b|\bhereby\b/i;
const THREAT_JOKE = /\b(?:burn|kill|shoot|bomb|hang|destroy)\b|\bjoke\b/i;
const LOCUTION_ONLY = /\b(?:comment|posted|post|said|tweet|wrote|spoke)\b/i;

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

export function jaccard(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (A.size === 0 && B.size === 0) return 1;
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter += 1;
  return inter / (A.size + B.size - inter);
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function bandFor(sarcasm: number): RankBand {
  if (sarcasm <= 0.15) return "aligned";
  if (sarcasm <= 0.4) return "irony";
  if (sarcasm <= 0.7) return "satire";
  if (sarcasm <= 0.85) return "hyperbole_watts";
  return "collapse_watch";
}

export function rankSarcasm(input: RankInput, id: () => string = () => crypto.randomUUID()): RankResult {
  const rank_id = id();
  const statement = (input.statement ?? "").trim();
  const action = (input.action ?? "").trim();

  if (!action && PERFORMATIVE.test(statement)) {
    return {
      rank_id,
      status: "unscored",
      actors: ["statement_as_action"],
      sarcasm: null,
      delimitation: "performative_identity",
      holding: HOLDING.performative,
    };
  }

  if (input.intent === true && input.imminence === true && input.likelihood === true) {
    return {
      rank_id,
      status: "unscored",
      actors: ["fused"],
      sarcasm: null,
      delimitation: "brigaded",
      holding: HOLDING.fused,
    };
  }

  const alignment = round4(jaccard(statement, action));
  const sarcasm = round4(1 - alignment);

  if (input.intent !== true && THREAT_JOKE.test(statement) && LOCUTION_ONLY.test(action)) {
    return {
      rank_id,
      finding_id: id(),
      status: "ranked",
      actors: ["statement", "action"],
      alignment,
      sarcasm,
      band: "hyperbole_watts",
      delimitation: "separable_hyperbole",
      holding: HOLDING.watts,
    };
  }

  return {
    rank_id,
    finding_id: id(),
    status: "ranked",
    actors: ["statement", "action"],
    alignment,
    sarcasm,
    band: bandFor(sarcasm),
    delimitation: "separable",
    holding: HOLDING.obrien,
  };
}
