/**
 * Registration-number patterns. A pattern is the text before the trailing digits, compared ignoring case:
 * "1612" has the empty pattern, "BISE-M-105" has the pattern "BISE-M-". Each pattern is numbered on its own,
 * so a senior-class code never disturbs the plain-number sequence (and the other way round).
 */
export interface RegPattern {
  /** Prefix in the stored casing (of the highest number in the pattern). */
  prefix: string;
  /** How many registration numbers use this pattern. */
  count: number;
  /** The highest number in the pattern and the Reg # as stored. */
  lastNum: number;
  last: string;
  /** What to suggest next, keeping the zero padding of the last one. */
  next: string;
}

const parse = (regNo?: string | null) => {
  const m = (regNo || '').trim().match(/^(.*?)(\d+)$/);
  if (!m) return null;
  return { prefix: m[1], num: parseInt(m[2], 10), width: m[2].length, padded: m[2].length > 1 && m[2][0] === '0', raw: (regNo || '').trim() };
};

/** All patterns in use, most used first (ties: the one holding the highest number). */
export function regPatterns(regNos: Array<string | null | undefined>): RegPattern[] {
  const byKey = new Map<string, { best: NonNullable<ReturnType<typeof parse>>; count: number }>();
  for (const r of regNos) {
    const p = parse(r);
    if (!p) continue;
    const key = p.prefix.toLowerCase();
    const cur = byKey.get(key);
    if (!cur) byKey.set(key, { best: p, count: 1 });
    else {
      cur.count += 1;
      if (p.num > cur.best.num) cur.best = p;
    }
  }
  return [...byKey.values()]
    .map(({ best, count }) => {
      const n = best.num + 1;
      const next = `${best.prefix}${best.padded ? String(n).padStart(best.width, '0') : String(n)}`;
      return { prefix: best.prefix, count, lastNum: best.num, last: best.raw, next };
    })
    .sort((a, b) => b.count - a.count || b.lastNum - a.lastNum);
}

/**
 * The suggestions to show for what has been typed so far:
 * nothing typed: every pattern; digits only: the plain-number pattern; text followed by digits ("bise-m-10"):
 * that exact pattern; text only ("bise"): every pattern starting with it. No match: none.
 */
export function regSuggestions(patterns: RegPattern[], typed: string): RegPattern[] {
  const t = (typed || '').trim().toLowerCase();
  if (!t) return patterns;
  const m = t.match(/^(.*?)(\d*)$/);
  const prefix = m ? m[1] : t;
  const digits = m ? m[2] : '';
  if (!prefix) return patterns.filter((p) => p.prefix === '');
  if (digits) return patterns.filter((p) => p.prefix.toLowerCase() === prefix);
  return patterns.filter((p) => p.prefix.toLowerCase().startsWith(prefix));
}

/** What a new student form starts with: the next number of the most used pattern. */
export function defaultRegNo(patterns: RegPattern[]): string {
  return patterns.length ? patterns[0].next : 'REG-1001';
}
