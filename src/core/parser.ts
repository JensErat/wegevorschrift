import type {
  AstNode,
  AstPrefix,
  Diagnostic,
  PathNode,
  RoomNode,
  Span,
  WegeAst,
} from './ast';
import { tokenize, type Token, type TokenType } from './tokenizer';

const SCHEMA = 'wegevorschrift/ast@1' as const;

// Labels that start the next field on a printed ticket - used to find the end
// of a multi-line Via block.
const TICKET_FIELD =
  /^\s*(?:Zugbindung|Stornierung|Eine Stornierung|Gesamtpreis|Reisende?r?|Klasse|Halt\b|Wichtige|Barcode|Gültigkeit|Auftragsnummer|Zangenabdruck|Dieses Dokument|Buchung|Bitte|Sie können|Ihre Fahrkarte)\b/i;

function spanBetween(a: Span, b: Span): Span {
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
}

/**
 * Returns the raw Via block of a pasted ticket text (multi-line aware).
 * `start`/`end` are offsets into the original input.
 */
export function extractViaBlock(
  input: string,
): { text: string; start: number; end: number } | null {
  const via = /\bvia\s*:/i.exec(input);
  if (!via) return null;

  const start = via.index + via[0].length;
  const lines = input.slice(start).split('\n');
  const kept: string[] = [lines[0] ?? ''];
  for (const line of lines.slice(1)) {
    if (line.trim() === '' || TICKET_FIELD.test(line)) break;
    kept.push(line);
  }

  const text = kept.join('\n');
  return { text, start, end: start + text.length };
}

export function extractViaText(input: string): string | null {
  const block = extractViaBlock(input);
  return block ? block.text.trim() : null;
}

class Parser {
  private index = 0;
  private depth = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly diagnostics: Diagnostic[],
  ) {}

  parseTopLevel(): AstNode[] {
    return this.parseSequence(new Set());
  }

  private parseSequence(terminators: ReadonlySet<TokenType>): AstNode[] {
    const nodes: AstNode[] = [];

    while (this.index < this.tokens.length) {
      const token = this.tokens[this.index]!;
      if (terminators.has(token.type)) {
        break;
      }

      switch (token.type) {
        case 'text':
          this.index += 1;
          nodes.push({ kind: 'point', value: token.value, span: token.span });
          break;

        case 'lparen':
          if (this.isStationQualifier()) {
            this.mergeStationQualifier(nodes);
          } else {
            nodes.push(this.parseRoom());
          }
          break;

        case 'tariff':
          // Embedded tariff markers (<1181>) segment the tariff, not the route.
          this.index += 1;
          break;

        case 'star': {
          this.index += 1;
          if (nodes.length === 0) {
            this.report('warning', 'leading-separator', 'The text starts with "*"; it is ignored.', token.span);
          }
          const next = this.tokens[this.index];
          if (!next || next.type === 'star' || terminators.has(next.type)) {
            this.report('warning', 'empty-segment', 'Empty segment between separators.', token.span);
          }
          break;
        }

        case 'rparen':
          this.report('error', 'unexpected-closing-paren', 'Unexpected ")".', token.span);
          this.index += 1;
          break;

        case 'slash': {
          this.index += 1;
          // "/" is only a group separator in the official syntax. Outside a
          // group it is part of a station name: "Velden/Woerthers.",
          // "Köln Messe/Deutz".
          const previous = nodes[nodes.length - 1];
          const next = this.tokens[this.index];
          if (previous && previous.kind === 'point' && next?.type === 'text') {
            this.index += 1;
            nodes[nodes.length - 1] = {
              kind: 'point',
              value: `${previous.value}/${next.value}`,
              span: spanBetween(previous.span, next.span),
            };
          }
          break;
        }

        case 'backslash':
          this.report(
            'warning',
            'legacy-separator',
            'Legacy separator "\\" is treated like "*". The legacy format is only partially supported.',
            token.span,
          );
          this.index += 1;
          break;

        case 'colon':
          this.report(
            'warning',
            'legacy-colon',
            'Legacy prefix before ":" is ignored. The legacy format is only partially supported.',
            token.span,
          );
          this.index += 1;
          break;
      }
    }

    return nodes;
  }

  /**
   * True when "(" directly follows a text token and only contains plain text
   * until ")". Such parentheses belong to a station name, e.g.
   * "Spielfeld(Gr)" or "Münster(Westf)Hbf".
   */
  private isStationQualifier(): boolean {
    const open = this.tokens[this.index]!;
    const previous = this.tokens[this.index - 1];
    if (!previous || previous.type !== 'text' || previous.span.end !== open.span.start) {
      return false;
    }

    let cursor = this.index + 1;
    let hasText = false;
    while (cursor < this.tokens.length) {
      const token = this.tokens[cursor]!;
      if (token.type === 'rparen') return hasText;
      if (token.type !== 'text') return false;
      hasText = true;
      cursor += 1;
    }
    return false;
  }

  private mergeStationQualifier(nodes: AstNode[]): void {
    const previous = nodes[nodes.length - 1];
    if (!previous || previous.kind !== 'point') return;

    this.index += 1; // consume "("
    const parts: string[] = [];
    let close = this.tokens[this.index]!;

    while (this.index < this.tokens.length && this.tokens[this.index]!.type !== 'rparen') {
      const token = this.tokens[this.index]!;
      if (token.type === 'text') parts.push(token.value);
      close = token;
      this.index += 1;
    }
    const rparen = this.tokens[this.index];
    if (rparen?.type === 'rparen') {
      close = rparen;
      this.index += 1;
    }

    let value = `${previous.value}(${parts.join(' ')})`;
    let span = spanBetween(previous.span, close.span);

    // Directly adjacent text continues the name: Frankfurt(M)Stadion.
    const next = this.tokens[this.index];
    if (next?.type === 'text' && next.span.start === close.span.end) {
      value += next.value;
      span = spanBetween(span, next.span);
      this.index += 1;
    }

    nodes[nodes.length - 1] = { kind: 'point', value, span };
  }

  private parseRoom(): RoomNode {
    const open = this.tokens[this.index]!;
    this.index += 1;
    this.depth += 1;
    if (this.depth > 1) {
      this.report(
        'warning',
        'nested-room',
        'Nested area limits are not part of the official format.',
        open.span,
      );
    }

    const alternatives: PathNode[] = [];
    let closing: Token | null = null;

    for (;;) {
      const first = this.tokens[this.index];
      const elements = this.parseSequence(new Set(['slash', 'rparen']));
      const last = this.tokens[this.index - 1];
      alternatives.push({
        kind: 'path',
        elements,
        span: spanBetween(first?.span ?? open.span, last?.span ?? open.span),
      });

      const token = this.tokens[this.index];
      if (!token) {
        this.report('error', 'unclosed-group', 'Group "(" is never closed.', open.span);
        break;
      }
      if (token.type === 'slash') {
        this.index += 1;
        continue;
      }
      if (token.type === 'rparen') {
        closing = token;
        this.index += 1;
        break;
      }
      // Defensive: parseSequence only stops on terminators, so this is unreachable.
      this.index += 1;
    }

    this.depth -= 1;

    if (alternatives.length < 2) {
      this.report(
        'warning',
        'single-alternative',
        'Area limit has only one alternative; official texts separate two alternatives with "/".',
        open.span,
      );
    }
    if (alternatives.length > 2) {
      this.report(
        'warning',
        'many-alternatives',
        'Area limit has more than two alternatives.',
        open.span,
      );
    }
    if (alternatives.some((alternative) => alternative.elements.length === 0)) {
      this.report('error', 'empty-alternative', 'Area limit contains an empty alternative.', open.span);
    }

    return {
      kind: 'room',
      alternatives,
      span: spanBetween(open.span, closing?.span ?? open.span),
    };
  }

  private report(severity: Diagnostic['severity'], code: string, message: string, span: Span): void {
    this.diagnostics.push({ severity, code, message, span });
  }
}

interface PrefixResult {
  prefix: AstPrefix | null;
  start: number;
}

function stripPrefixes(input: string, start: number, end: number): PrefixResult {
  let prefix: AstPrefix | null = null;
  let cursor = start;

  for (;;) {
    const rest = input.slice(cursor, end);

    const tariff = /^\s*<(\d+)>/.exec(rest);
    if (tariff) {
      prefix = { kind: 'tariff', value: tariff[1]!, span: { start: cursor, end: cursor + tariff[0].length } };
      cursor += tariff[0].length;
      continue;
    }

    const direction = /^\s*([HR])\s*:/.exec(rest);
    if (direction) {
      prefix = {
        kind: 'direction',
        value: direction[1] as 'H' | 'R',
        span: { start: cursor, end: cursor + direction[0].length },
      };
      cursor += direction[0].length;
      continue;
    }

    break;
  }

  return { prefix, start: cursor };
}

/**
 * Parses a Wegetext (the cryptic "Via:" string on DB tickets) into a
 * versioned AST. Never throws: syntax problems become diagnostics so the UI can
 * still render partial results.
 *
 * Whitespace - including line breaks from wrapped ticket text - is tolerated,
 * as are embedded tariff markers and station-name parentheses.
 */
export function parseWegetext(input: string): WegeAst {
  const raw = input;
  const diagnostics: Diagnostic[] = [];

  const block = extractViaBlock(raw);
  const start = block?.start ?? 0;
  const end = block?.end ?? raw.length;

  const { prefix, start: bodyStart } = stripPrefixes(raw, start, end);
  const tokens = tokenize(raw, bodyStart, end);
  const parser = new Parser(tokens, diagnostics);
  const segments = parser.parseTopLevel();

  const dialect: WegeAst['dialect'] = tokens.some(
    (token) => token.type === 'backslash' || token.type === 'colon',
  )
    ? 'legacy'
    : 'current';

  return { schema: SCHEMA, raw, dialect, prefix, segments, diagnostics };
}
