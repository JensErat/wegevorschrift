import { describe, expect, it } from 'vitest';
import { buildCorridor } from '../src/core/corridor';
import { parseWegetext } from '../src/core/parser';
import { resolveWegetext } from '../src/core/resolver';
import { fixtureDirectory, fixtureStations } from './fixtures/station-data';

const options = { directory: fixtureDirectory, stations: fixtureStations };

function corridorFor(raw: string, origin?: string, destination?: string) {
  const model = resolveWegetext(parseWegetext(raw), { ...options, origin, destination });
  return buildCorridor(model);
}

describe('buildCorridor', () => {
  it('anchors a room between its neighbours', () => {
    const corridor = corridorFor('(MS*OS/HA*BI)*H');

    expect(corridor.legs).toHaveLength(2);
    const room = corridor.legs[0]!;
    expect(room.kind).toBe('room');
    expect(room.from?.code).toBe('MS');
    expect(room.to?.code).toBe('H');
    expect(room.alternatives.map((alt) => alt.map((station) => station.code))).toEqual([
      ['MS', 'OS'],
      ['HA', 'BI'],
    ]);
    expect(corridor.legs[1]).toMatchObject({ kind: 'required', from: { code: 'H' }, to: { code: 'H' } });
  });

  it('uses origin and destination as outer anchors', () => {
    const corridor = corridorFor('(MS*OS/HA*BI)', 'D', 'B');

    const room = corridor.legs[1]!;
    expect(room.kind).toBe('room');
    expect(room.from?.code).toBe('D');
    expect(room.to?.code).toBe('B');
    expect(corridor.legs[0]).toMatchObject({ kind: 'required', from: null, to: { code: 'D' } });
    expect(corridor.legs[2]).toMatchObject({ kind: 'required', to: { code: 'B' } });
  });

  it('keeps multi-station alternatives intact', () => {
    const corridor = corridorFor('H*(KO/LM*F)*AB');
    const room = corridor.legs[1]!;
    expect(room.alternatives.map((alt) => alt.map((station) => station.code))).toEqual([
      ['KO'],
      ['LM', 'F'],
    ]);
  });

  it('handles consecutive rooms', () => {
    const corridor = corridorFor('(MS/OS)*(H/HA)');

    expect(corridor.legs).toHaveLength(2);
    expect(corridor.legs[0]).toMatchObject({ kind: 'room', from: { code: 'MS' }, to: { code: 'H' } });
    expect(corridor.legs[1]).toMatchObject({ kind: 'room', from: { code: 'H' } });
  });

  it('is empty for empty input', () => {
    expect(corridorFor('').legs).toEqual([]);
  });
});
