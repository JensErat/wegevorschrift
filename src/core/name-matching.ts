/** Shared station-name normalisation and fuzzy matching. */

export function normalizeStationName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface PreparedName {
  normalized: string;
  tokens: Set<string>;
  /** The raw name was cut off (ends with "."), e.g. "Garmisch-Partenk.". */
  truncated: boolean;
}

const EXPANSIONS: Record<string, string> = {
  hbf: 'hauptbahnhof',
  bhf: 'bahnhof',
  bf: 'bahnhof',
  str: 'strasse',
};

/** Aggressive normalisation used only for fuzzy station matching. */
export function matchName(value: string): string {
  return normalizeStationName(value)
    .replace(/[.,;:!?'"`´\-/]/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((token) => EXPANSIONS[token] ?? token)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function prepareName(value: string): PreparedName {
  const normalized = matchName(value);
  return {
    normalized,
    tokens: new Set(normalized.split(' ').filter(Boolean)),
    truncated: /\.\s*$/.test(value.trim()),
  };
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost);
    }
    previous = current;
  }
  return previous[b.length]!;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return (2 * shared) / (a.size + b.size);
}

/** Similarity in [0, 1] between two prepared station names. */
export function similarity(a: PreparedName, b: PreparedName): number {
  if (a.normalized === b.normalized) return 1;

  if (a.normalized.length >= 4 && b.normalized.length >= 4) {
    const [shorter, longer] =
      a.normalized.length <= b.normalized.length
        ? [a.normalized, b.normalized]
        : [b.normalized, a.normalized];
    if (longer.startsWith(shorter)) {
      const next = longer[shorter.length];
      // A prefix only counts at a word boundary - "Wels" must not match
      // "Welschneureuter Straße". Truncated names ("...Partenk.") may.
      if (next === undefined || next === ' ' || a.truncated || b.truncated) {
        return 0.9;
      }
    }
  }

  const tokenScore = dice(a.tokens, b.tokens);
  if (tokenScore < 0.2) return tokenScore * 0.95;

  const maxLength = Math.max(a.normalized.length, b.normalized.length);
  const levScore = (1 - levenshtein(a.normalized, b.normalized) / maxLength) * 0.8;
  return Math.max(tokenScore * 0.95, levScore);
}
