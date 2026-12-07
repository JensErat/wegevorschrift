import type { Span } from './ast';

export type TokenType =
  | 'text'
  | 'star'
  | 'lparen'
  | 'rparen'
  | 'slash'
  | 'backslash'
  | 'colon'
  | 'tariff';

export interface Token {
  type: TokenType;
  value: string;
  span: Span;
}

const DELIMITERS: Record<string, TokenType> = {
  '*': 'star',
  '(': 'lparen',
  ')': 'rparen',
  '/': 'slash',
  '\\': 'backslash',
  ':': 'colon',
};

// Angle-bracket markers carry tariff/local-transport metadata, e.g.
// "<1080>", "<1181>" or "<565;NE 565>". They never contain route syntax.
const TARIFF = /^<[^<>*()/\\]+>/;

/**
 * Splits a Wegetext into delimiter tokens and text runs.
 *
 * Text runs may contain spaces and hyphens: non-Leitpunkt stations appear as
 * full names such as "Bad Oeynhausen" in official Wegetexte. Embedded tariff
 * markers like "<1181>" become separate tokens.
 */
export function tokenize(input: string, start = 0, end = input.length): Token[] {
  const tokens: Token[] = [];
  let index = start;

  while (index < end) {
    const char = input[index]!;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    const delimiter = DELIMITERS[char];
    if (delimiter) {
      tokens.push({ type: delimiter, value: char, span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }

    if (char === '<') {
      const tariff = TARIFF.exec(input.slice(index, end));
      if (tariff) {
        tokens.push({
          type: 'tariff',
          value: tariff[0],
          span: { start: index, end: index + tariff[0].length },
        });
        index += tariff[0].length;
        continue;
      }
    }

    let runEnd = index;
    while (runEnd < end && !DELIMITERS[input[runEnd]!]) {
      if (input[runEnd] === '<' && TARIFF.test(input.slice(runEnd, end))) break;
      runEnd += 1;
    }
    const chunk = input.slice(index, runEnd);
    const trimmed = chunk.trim();
    if (trimmed.length > 0) {
      const leading = chunk.indexOf(trimmed);
      const tokenStart = index + leading;
      tokens.push({
        type: 'text',
        // Multi-line runs are joined; names never contain meaningful line breaks.
        value: trimmed.replace(/\s+/g, ' '),
        span: { start: tokenStart, end: tokenStart + trimmed.length },
      });
    }
    index = runEnd;
  }

  return tokens;
}
