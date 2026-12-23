/**
 * Recovery-phrase backup confirmation: pick 3 distinct word positions at
 * random, show those 3 words shuffled as chips, and require the user to
 * tap them in the correct position order. Creation cannot finish until
 * the tapped sequence matches exactly.
 */
export interface PhraseChallenge {
  /** 0-based word positions in random order (displayed as position + 1). */
  positions: number[];
  /** The 3 correct words, shuffled for display as tappable chips. */
  options: string[];
  /** Words in the order they must be tapped. */
  expected: string[];
}

const shuffle = <T,>(arr: T[], rng: () => number): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};

export function makePhraseChallenge(
  phrase: string,
  rng: () => number = Math.random,
): PhraseChallenge {
  const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 3) throw new Error('INVALID_MNEMONIC');
  const picked = new Set<number>();
  while (picked.size < 3) picked.add(Math.floor(rng() * words.length));
  // Random order per wallet (e.g. 8, 11, 9) — never a fixed ascending set.
  const positions = shuffle([...picked], rng);
  const expected = positions.map((p) => words[p] as string);
  let options = shuffle(expected, rng);
  // Never present the chips already in the correct order (when the words
  // differ enough for order to be visible) — reshuffle a few times.
  for (let tries = 0; tries < 8
    && options.join(' ') === expected.join(' ')
    && new Set(expected).size > 1; tries++) {
    options = shuffle(expected, rng);
  }
  return { positions, options, expected };
}

/** True only when exactly the 3 expected words were tapped in order. */
export const isChallengeCorrect = (
  challenge: PhraseChallenge, pickedWords: string[],
): boolean =>
  pickedWords.length === challenge.expected.length
  && pickedWords.every((w, i) => w === challenge.expected[i]);
