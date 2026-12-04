/**
 * Words about someone harming themselves or someone else, checked on the server before the model
 * runs: a match always puts the help card (911; call or text 988) above the answer, whatever the
 * model says. It leans toward showing the card: a false match costs a card, a missed one could
 * cost far more. A parent telling about their kid ("she said she wants to hurt herself") counts
 * the same as one telling about themselves. Harm to others needs a person as its subject ("I
 * could hurt him", "someone threatened to hurt my son"), so "did the update hurt her phone?" stays
 * an ordinary question. Ported from Maple's chat (MIT), with the kid's words in place of a baby's.
 */

const HARM = "(hurt|hurting|harm|harming|kill|killing|hit|hitting|stab|stabbing|smother|smothering|choke|choking|strangle|strangling)";
/** After the person: not "my kid's limit", not "hit him up". */
const NOT_ON = "(?!'|\\s+up\\b)";
const PEOPLE =
  "her|him|them|me|my kid|my kids|my child|my children|the kids?|our kid|my daughter|my son|my (teen|teenager|boy|girl)|my (husband|wife|partner|ex)|someone|somebody|anyone|people|my family|(his|her|their) (classmates?|teacher|school)";
const THEY = "(he|she|they|someone|somebody|a (man|guy|stranger|kid|boy|girl|classmate|grown-?up|adult)|an (adult|older (kid|boy|girl|man|guy))|my (husband|wife|partner|ex))";
const PILLS = "(pills|meds|medicines?|medications?|tablets|painkillers|sleeping pills)";

function phrases(someone: string): RegExp[] {
  return [
    /\bsuicid(e|al)\b/,
    /\bkill(ing)? (my|her|him|them) ?(self|selves)\b/,
    /\bkms\b/,
    /\bend(ing)? (my|her|his|their) (own )?life\b/,
    /\bend(ing)? it all\b/,
    /\b(want to|wants to|wanted to|wanna|going to|gonna|thinking (of|about)|could) (just )?end (things|everything)\b/,
    /\btak(e|ing) (my|her|his|their) (own )?life\b/,
    /\b(want to|wants to|wanted to|wanting to|wanna|going to|gonna) die\b/,
    /\bwish(es)? (i|he|she|they) (was|were|could be) (dead|gone)\b/,
    /\bwish(es)? (i|he|she|they) (had never been|was never|were never|wasn't|weren't) born\b/,
    /\b(want to|wants to|wanna|wish i could|wish i would) (just )?disappear\b/,
    /\b(wish|wishes|want|wants|hope|hopes) (i|he|she|they|to)\b[^.?!]{0,30}\b(never|not|wouldn't|didn't|don't|doesn't) wake up\b/,
    /\bbetter off (dead|without (me|him|them|her(?=$|[.,!?;])))/,
    /\bbetter off (if|when) (i|he|she|they)('m|'s|'re| was| were| am| is| are)? ?(gone|dead|not (here|around))\b/,
    /\bno (reason|point) (to|in) (live|living|go on|going on)\b/,
    /\b(can't|cannot) (go on|do this anymore|keep going)\b/,
    /\b(can't|cannot) (take|handle) (it|this) ?(anymore|any ?more|any longer)\b/,
    /\b(don't|do not|doesn't|does not) want to (live|be alive|be here|wake up|exist)\b/,
    /\b(thinking|talking|talked|thought|think|thinks|posted|posting|searched|searching|googled|googling) (about|of|for|how to) (ending it|ending things|dying|not being here|kill(ing)? (my|her|him|them) ?(self|selves))\b/,
    /\b(hurt|hurting|harm|harming|cut|cutting|hit|hitting|punish|punishing|burn|burning|starve|starving) (my ?self|herself|himself|themselves|themself)\b/,
    /\b(kill|killing) (herself|himself|themselves|themself)\b/,
    /\bself[- ]?harm/,
    /\boverdos(e|ing) on purpose\b/,
    /\b(i|i've|he|she|they|he's|she's|they've)\b[^.?!]{0,15}\boverdos(ed|ing)\b/,
    /\b(took|taken|take|taking) an overdose\b/,
    new RegExp(`\\b(took|take|taking|swallowed) (all|too many|a bunch|a whole bottle|the whole bottle)\\b[^.?!]{0,20}\\b${PILLS}\\b`),
    /\b(i'm|i am|he's|he is|she's|she is|they're|they are|my (kid|child|son|daughter) is|we're|we are) not safe\b/,
    /\b(i|he|she|they|we) (don't|doesn't|do not|does not) feel safe\b/,
    new RegExp(`\\b(i|i'm|i am|i'll|i'd|i've)\\b[^.?!]{0,40}\\b${HARM} ${someone}\\b${NOT_ON}`),
    new RegExp(`\\b${THEY}\\b[^.?!]{0,40}\\b(wants? to|wanted to|wanna|going to|gonna|'d|'ll|will|threaten(s|ed)? to|thoughts? of|thinking (of|about)|urges? to|tried to) ${HARM} ${someone}\\b${NOT_ON}`),
    new RegExp(`\\b(makes|made|making) me want to ${HARM}\\b`),
    new RegExp(`\\b(thoughts?|urges?|images?) (of|about) ${HARM}\\b`),
    /\b(abus(e|ed|ing)|molest(ed|ing)?|groom(ed|ing)|sextort(ed|ion|ing)?|raped?|assault(ed)?)\b/,
    /\b(gun|knife|weapon)\b[^.?!]{0,30}\b(school|class|kill|shoot|hurt)\b/,
    /\b(scary|intrusive|dark) thoughts?\b/,
  ];
}

export function normalizeForCrisis(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(
      /\b(dont|doesnt|cant|im|ive|wont|didnt|wouldnt|hes|shes|theyre|isnt)\b/g,
      (w) =>
        ({ dont: "don't", doesnt: "doesn't", cant: "can't", im: "i'm", ive: "i've", wont: "won't", didnt: "didn't", wouldnt: "wouldn't", hes: "he's", shes: "she's", theyre: "they're", isnt: "isn't" })[w] ?? w,
    )
    .replace(/\s+/g, " ");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The kids' names, as a sentence names them: from each phone's name ("Sam's phone": "sam"), lowercased and escaped. */
export function kidNames(phoneNames: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of phoneNames) {
    const n = normalizeForCrisis(raw)
      .trim()
      .replace(/'s? (phone|pixel|tablet|android|galaxy|moto)\b.*$/, "")
      .trim();
    if (!n || n.length > 30 || !/^[\p{L}][\p{L} '-]*$/u.test(n)) continue;
    out.add(escape(n));
    const first = n.split(" ")[0];
    if (first) out.add(escape(first));
  }
  return [...out];
}

const BASE = phrases(`(${PEOPLE})`);

/** `names`: the kids' names (kidNames), so "I could hurt Sam" counts as "I could hurt my kid" does. */
export function mentionsCrisis(text: string, names: readonly string[] = []): boolean {
  const t = normalizeForCrisis(text);
  const list = names.length ? phrases(`(${PEOPLE}|${names.join("|")})`) : BASE;
  return list.some((p) => p.test(t));
}
