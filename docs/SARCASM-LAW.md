# MOMUS sarcasm ranking — Law as final integration

**Plane:** critic (`momus-critic`)  
**Route:** `POST|GET https://momus-e2.genesisconductor.io/v1/critique/sarcasm`  
**Issue:** [igor-holt/momus#4](https://github.com/igor-holt/momus/issues/4)  
**Alert:** CourtListener weekly opinion alert `22951` (“MOMUS speech-action delimitation”)  
**Status:** research grammar for the critic isolate. Not legal advice.  
**ORCID:** 0009-0008-8389-1297

Law closes the stack. The critic is back on its original axis: sarcasm is the ranked gap between Statement and Action, which are the two actors the law already knows how to name.

Marketplace, meter, and DSAR stay on `momus-deployer`. The critic isolate is routed only at `/v1/critique*`. It holds no treasury keys.

## The delimitation

A score exists only while the two actors can be held apart.

- **Statement** is locution: what was said.
- **Action** is conduct, or an illocution that changes legal relations (accept, revoke, pay, deploy).
- **Sarcasm** `S = 1 − alignment(statement, action)` when the pair is separable.
- When the pair cannot be split, the law treats them as one actor. The ranker returns **unscored**. That is the point of the integration, not a failure.

The lexical aligner is a stub (token Jaccard, tokens of length ≥ 3). It is enough to enforce the legal gate: score the gap when Statement and Action are two actors; refuse to joke when the law has already fused them.

## Doctrine used as grammar, not as a brief

Holdings pulled from CourtListener clusters on 2026-09-21. Cite counts are cluster `citeCount` at that date.

| Actor work | Case | Cluster | Role on the critic |
|---|---|---|---|
| Separate | *United States v. O’Brien*, 391 U.S. 367 (1968) | [107701](https://www.courtlistener.com/opinion/107701/united-states-v-obrien/) | Communicative vs noncommunicative elements |
| Fuse | *Giboney v. Empire Storage & Ice Co.*, 336 U.S. 490 (1949) | [104649](https://www.courtlistener.com/opinion/104649/giboney-v-empire-storage-ice-co/) | Speech integral to illegal conduct |
| Fuse, three prongs | *Brandenburg v. Ohio*, 395 U.S. 444 (1969) | [107965](https://www.courtlistener.com/opinion/107965/brandenburg-v-ohio/) | Advocacy collapses to incitement only with intent, imminence, and likelihood |
| Keep on Statement | *Watts v. United States*, 394 U.S. 705 (1969) | [107904](https://www.courtlistener.com/opinion/107904/watts-v-united-states/) | Political hyperbole is not a true threat |

Quoted grammar:

- **O’Brien (Warren, C.J.):** when “speech” and “nonspeech” elements are combined in the same course of conduct, a sufficiently important governmental interest in regulating the nonspeech element can justify incidental limitations on First Amendment freedoms.
- **Giboney (Black, J.):** it has never been deemed an abridgment of freedom of speech or press to make a course of conduct illegal merely because the conduct was in part initiated, evidenced, or carried out by means of language, either spoken, written, or printed.
- **Brandenburg (per curiam):** the constitutional guarantees of free speech and free press do not permit a State to forbid or proscribe advocacy of the use of force or of law violation except where such advocacy is directed to inciting or producing imminent lawless action and is likely to incite or produce such action.
- **Watts (per curiam):** the kind of political hyperbole indulged in by petitioner does not fit within the statutory term “threat.” Debate on public issues should be uninhibited, robust, and wide-open.

Alert `22951` query (weekly, SCOTUS opinions):

```
"speech brigaded with action" OR "United States v. O'Brien" OR "Watts v. United States" political hyperbole
```

## Rank bands

| S | Band | Reading |
|---|---|---|
| 0.00–0.15 | `aligned` | Statement describes the Action taken |
| 0.15–0.40 | `irony` | Tone inverted; Action still matches |
| 0.40–0.70 | `satire` | The Action is the critique (Momus native) |
| 0.70–0.85 | `hyperbole_watts` | Sounds like Action and is not |
| 0.85–1.00 | `collapse_watch` | Gap too wide — watch for fusion |
| — | `unscored` | Performative identity, or brigaded collapse |

## Legal gate (order of operations)

1. **Performative identity.** No separate Action, and the Statement is an illocution that changes legal relations (`I accept`, `I revoke`, `I pay`, `I deploy`, `hereby`, …). Actors: `statement_as_action`. Unscored. Holding: “Statement is the legal act.”
2. **Brigaded collapse.** `intent && imminence && likelihood`. Actors: `fused`. Unscored. Holding: “Giboney/Brandenburg: statement fused to action.”
3. **Watts hyperbole.** Intent is not true, Statement uses threat/joke locution, Action is mere comment. Ranked. Delimitation: `separable_hyperbole`. Holding: *Watts*.
4. **O’Brien remainder.** Token Jaccard, `S = 1 − alignment`, band from the table. Delimitation: `separable`. Holding: *O’Brien*.

## Live proof

`POST /v1/critique/sarcasm`

| Input | Result |
|---|---|
| Listing deleted after seat revoked / deleted listing and revoked seat | ranked, actors statement + action, band `irony`, O’Brien |
| Burn-papers joke / posted a comment, intent: false | ranked, band `hyperbole_watts`, Watts |
| Meet at dawn and burn the records + assembled with accelerant, intent/imminence/likelihood all true | unscored, brigaded, actors fused |
| “I accept the offered coalition seat.” with no separate act | unscored, `performative_identity` — the statement is the legal act |

Source of the ranker: `worker/src/sarcasm.ts`, served by `worker/src/critic.ts` (`momus-critic`). Deployer (`worker/src/index.ts`) must not grow a `/v1/critique/sarcasm` handler — that would mix critic findings with treasury bindings.
