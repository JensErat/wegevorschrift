import { describe, expect, it } from 'vitest';
import { parseWegetext } from '../src/core/parser';
import type { AstNode, PathNode, RoomNode } from '../src/core/ast';

function points(nodes: AstNode[]): string[] {
  return nodes.flatMap((node) =>
    node.kind === 'point' ? [node.value] : node.alternatives.flatMap((alt) => points(alt.elements)),
  );
}

function room(node: AstNode): RoomNode {
  if (node.kind !== 'room') throw new Error(`expected room, got ${node.kind}`);
  return node;
}

function paths(node: AstNode): string[][] {
  return room(node).alternatives.map((alt: PathNode) => points(alt.elements));
}

describe('parseWegetext', () => {
  it('parses the reference example', () => {
    const ast = parseWegetext('(MS*OS/HA*BI)*H*(SDL/MD)*BGS');

    expect(ast.schema).toBe('wegevorschrift/ast@1');
    expect(ast.dialect).toBe('current');
    expect(ast.diagnostics).toEqual([]);
    expect(ast.segments).toHaveLength(4);

    expect(paths(ast.segments[0]!)).toEqual([['MS', 'OS'], ['HA', 'BI']]);
    expect(ast.segments[1]).toMatchObject({ kind: 'point', value: 'H' });
    expect(paths(ast.segments[2]!)).toEqual([['SDL'], ['MD']]);
    expect(ast.segments[3]).toMatchObject({ kind: 'point', value: 'BGS' });
  });

  it('parses multi-station alternatives', () => {
    const ast = parseWegetext('AC*(KO/LM*F)*AB');

    expect(ast.diagnostics).toEqual([]);
    expect(paths(ast.segments[1]!)).toEqual([['KO'], ['LM', 'F']]);
  });

  it('tolerates whitespace and lowercase', () => {
    const ast = parseWegetext('  ( ms * os / ha * bi ) * h  ');

    expect(ast.diagnostics).toEqual([]);
    expect(points(ast.segments)).toEqual(['ms', 'os', 'ha', 'bi', 'h']);
  });

  it('parses full station names with spaces', () => {
    const ast = parseWegetext('Wanne-Eickel Hbf*H');

    expect(ast.diagnostics).toEqual([]);
    expect(ast.segments[0]).toMatchObject({ kind: 'point', value: 'Wanne-Eickel Hbf' });
  });

  it('extracts the Via line from a pasted ticket block', () => {
    const ast = parseWegetext(
      'Verbindung\nDüsseldorf+City - Berlin+City\nVia: <1080>(MS*OS/HA*BI)*H*(SDL/MD)*BGS\nRest',
    );

    expect(ast.prefix).toMatchObject({ kind: 'tariff', value: '1080' });
    expect(ast.segments).toHaveLength(4);
    expect(ast.diagnostics).toEqual([]);
  });

  it('parses a direction prefix', () => {
    const ast = parseWegetext('H: SIN*(OG/S)');

    expect(ast.prefix).toMatchObject({ kind: 'direction', value: 'H' });
    expect(paths(ast.segments[1]!)).toEqual([['OG'], ['S']]);
  });

  it('reports an unclosed group', () => {
    const ast = parseWegetext('(MS*OS');

    expect(ast.diagnostics.map((d) => d.code)).toContain('unclosed-group');
    expect(ast.diagnostics.find((d) => d.code === 'unclosed-group')?.severity).toBe('error');
    expect(ast.segments).toHaveLength(1);
  });

  it('warns about a group without alternatives', () => {
    const ast = parseWegetext('(MS*OS)');

    expect(ast.diagnostics.map((d) => d.code)).toContain('single-alternative');
    expect(ast.segments[0]).toMatchObject({ kind: 'room' });
  });

  it('reports an empty alternative', () => {
    const ast = parseWegetext('(MS*OS/)');

    expect(ast.diagnostics.map((d) => d.code)).toContain('empty-alternative');
  });

  it('reports a stray closing parenthesis', () => {
    const ast = parseWegetext('MS)*OS');

    expect(ast.diagnostics.map((d) => d.code)).toContain('unexpected-closing-paren');
  });

  it('produces exact source spans', () => {
    const ast = parseWegetext('MS*OS');
    const first = ast.segments[0]!;
    const second = ast.segments[1]!;

    expect(first.span).toEqual({ start: 0, end: 2 });
    expect(second.span).toEqual({ start: 3, end: 5 });
  });

  it('handles empty input', () => {
    const ast = parseWegetext('');

    expect(ast.segments).toEqual([]);
    expect(ast.diagnostics).toEqual([]);
  });

  it('marks legacy syntax as such but still parses', () => {
    const ast = parseWegetext('A\\UL\\(S/GOE)');

    expect(ast.dialect).toBe('legacy');
    expect(ast.diagnostics.some((d) => d.code === 'legacy-separator')).toBe(true);
    expect(points(ast.segments)).toEqual(['A', 'UL', 'S', 'GOE']);
  });

  it('tolerates multi-line Via text from wrapped tickets', () => {
    const ast = parseWegetext(
      'Stuttgart Hbf Berlin Hbf\nVia: <1080>(KA*F *GI*HEBO*DIL *SI*KREU*FIN\n*IS*HA*WIT*DO*HAM*RHED*GT*BI*HF*LOEH*MI\n*WUNS*H/WUE*FD*L) \nZugbindung ICE 1274',
    );

    expect(ast.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(ast.prefix).toMatchObject({ kind: 'tariff', value: '1080' });
    expect(points(ast.segments)).toContain('WUNS');
    expect(points(ast.segments)).toContain('L');
    // "Zugbindung ICE 1274" must not leak into the Wegetext.
    expect(points(ast.segments)).not.toContain('ICE');
  });

  it('ignores embedded tariff markers', () => {
    const ast = parseWegetext('M*RO*SALZ<1181>Hallein*GRAZ<1179>');

    expect(ast.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(points(ast.segments)).toEqual(['M', 'RO', 'SALZ', 'Hallein', 'GRAZ']);
  });

  it('ignores tariff markers with local transport codes', () => {
    const ast = parseWegetext('(L*EF*ESA*FD/H*GOE)*F*MT*SIGB<565;NE 565>');

    expect(ast.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(points(ast.segments).at(-1)).toBe('SIGB');
  });

  it('merges station-name parentheses', () => {
    const ast = parseWegetext('GRAZ*Spielfeld(Gr)');

    expect(ast.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(ast.segments[1]).toMatchObject({ kind: 'point', value: 'Spielfeld(Gr)' });
  });

  it('keeps a top-level slash as part of the station name', () => {
    const ast = parseWegetext('Spittal-Millstsee*Velden/Woerthers.*Weststmk.');

    expect(ast.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(points(ast.segments)).toEqual(['Spittal-Millstsee', 'Velden/Woerthers.', 'Weststmk.']);
    expect(ast.segments[1]).toMatchObject({ kind: 'point', value: 'Velden/Woerthers.' });
  });

  it('parses an older ticket format with Über/VIA prefixes', () => {
    const ast = parseWegetext(
      'Hinfahrt: Stuttgart+City Wiesbaden+City, mit ICE\nÜber: VIA: VAI*(KA*WO/BR*HD*MA*DA)*MZ',
    );

    expect(ast.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(points(ast.segments)).toEqual(['VAI', 'KA', 'WO', 'BR', 'HD', 'MA', 'DA', 'MZ']);
  });

  it('parses the international ticket example', () => {
    const ast = parseWegetext(
      'Via: <1080>(SGM*AA*DON/UL)*A*MPAS*M*RO\n*SALZ<1181>Hallein*Spittal-Millstsee*Velden/\nWoerthers.*Weststmk.*GRAZ*Spielfeld(Gr)<1179>',
    );

    expect(ast.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const all = points(ast.segments);
    expect(all).toContain('SGM');
    expect(all).toContain('SALZ');
    expect(all).toContain('Spielfeld(Gr)');
  });
});
