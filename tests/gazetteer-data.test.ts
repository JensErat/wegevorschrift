import { describe, expect, it } from 'vitest';
import { GazetteerIndex, type StationGazetteer } from '../src/core/gazetteer';
import gazetteerJson from '../src/data/station-gazetteer.json';

const index = new GazetteerIndex(gazetteerJson as unknown as StationGazetteer);

describe('committed station gazetteer', () => {
  it('is populated', () => {
    expect(index.size).toBeGreaterThan(10_000);
  });

  it('covers stations of the international ticket example', () => {
    expect(index.lookup('Hallein', null)?.station.name).toBe('Hallein');
    expect(index.lookup('Spittal-Millstsee', null)?.station.name).toBe('Spittal-Millstättersee');
    expect(index.lookup('GRAZ', null)?.station.name).toBe('Graz Hauptbahnhof');
    expect(index.lookup('Spielfeld(Gr)', null)?.station.name).toBe('Spielfeld-Straß');
    expect(index.lookup('Maribor', null)?.station.name).toBe('Maribor');
  });
});
