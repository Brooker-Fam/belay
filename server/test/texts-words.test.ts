/**
 * Phase 5's texts: the parent page shows the kid's words for what Belay reads and sends about
 * texts "word for word" (family/texts/words.ts's KID_WORDS). Those words live on the phone, in
 * core's DataCategory.kt; this holds the two together, so neither changes alone. And which texts
 * reach Belay (RCS_WORDS: chats only if Google Messages takes its archival setting, unchecked on a
 * real phone) reads the same on the parent page as in the README, the guide and privacy.md.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARCHIVAL_WORDS, KID_TITLES, KID_WORDS, RCS_WORDS, kidTextWords } from "../src/family/texts/words.js";

/** DataCategory.kt with Kotlin's `"…" +` line joins taken out, so each sentence reads as one string. */
function kotlinWords(): string {
  const source = readFileSync(new URL("../../android/core/src/main/kotlin/family/brooker/belay/core/DataCategory.kt", import.meta.url), "utf8");
  return source.replace(/"\s*\+\s*\n\s*"/g, "");
}

describe("the kid's words for texts", () => {
  it("are the phone's, word for word", () => {
    const kotlin = kotlinWords();
    for (const [name, words] of Object.entries(KID_WORDS)) expect(kotlin, name).toContain(JSON.stringify(words));
    for (const title of Object.values(KID_TITLES)) expect(kotlin).toContain(JSON.stringify(title));
  });

  it("follow the tier and the self-harm alerts as the phone does", () => {
    expect(kidTextWords(1, true)).toEqual({ title: "Who you text", details: [KID_WORDS.counted, KID_WORDS.notRead, KID_WORDS.neverRead] });
    expect(kidTextWords(2, true).details).toEqual([KID_WORDS.counted, KID_WORDS.kinds, KID_WORDS.selfHarmTold, KID_WORDS.neverRead]);
    expect(kidTextWords(3, false)).toEqual({ title: "Possible dangers in texts", details: [KID_WORDS.counted, KID_WORDS.kindsAndLine, KID_WORDS.selfHarmNotTold, KID_WORDS.neverRead] });
  });
});

describe("which texts reach Belay", () => {
  it("reads the same on the parent page as in the README, the guide and privacy.md", () => {
    expect(ARCHIVAL_WORDS).toContain(RCS_WORDS);
    for (const doc of ["../../README.md", "../../docs/guide.md", "../../docs/privacy.md"]) {
      // Markdown wraps its lines anywhere: one space for each run of them.
      const words = readFileSync(new URL(doc, import.meta.url), "utf8").replace(/\s+/g, " ");
      expect(words, doc).toContain(RCS_WORDS);
    }
  });
});
