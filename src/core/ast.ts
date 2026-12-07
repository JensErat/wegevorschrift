/** Source span in the original user input (0-based, end exclusive). */
export interface Span {
  start: number;
  end: number;
}

export type Severity = 'error' | 'warning';

export interface Diagnostic {
  severity: Severity;
  /** Stable machine-readable identifier, e.g. "unclosed-group". */
  code: string;
  /** Human readable, English; the UI localises by code where a translation exists. */
  message: string;
  span: Span;
  /** Optional values for localised messages, e.g. the station a token matched. */
  context?: Record<string, string>;
}

export interface PointNode {
  kind: 'point';
  /** Code or full station name exactly as written (whitespace trimmed). */
  value: string;
  span: Span;
}

export interface PathNode {
  kind: 'path';
  elements: AstNode[];
  span: Span;
}

export interface RoomNode {
  kind: 'room';
  /** Officially exactly two alternatives (left and right room border). */
  alternatives: PathNode[];
  span: Span;
}

export type AstNode = PointNode | RoomNode;

export type AstPrefix =
  | { kind: 'direction'; value: 'H' | 'R'; span: Span }
  | { kind: 'tariff'; value: string; span: Span };

/** Versioned machine-readable representation of a parsed Wegetext. */
export interface WegeAst {
  schema: 'wegevorschrift/ast@1';
  raw: string;
  dialect: 'current' | 'legacy';
  prefix: AstPrefix | null;
  segments: AstNode[];
  diagnostics: Diagnostic[];
}
