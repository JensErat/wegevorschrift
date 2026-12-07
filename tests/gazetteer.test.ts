import { describe, expect, it } from 'vitest';
import { GazetteerIndex, haversineKm, type StationGazetteer } from '../src/core/gazetteer';

const gazetteer: StationGazetteer = {
  schema: 'station-gazetteer/1',
  source: { description: 'fixture', license: 'ODbL', fetchedAt: 'fixture' },
  stations: [
    ['Hallein', 47.682, 13.096, 'node/1'],
    ['Graz Hauptbahnhof', 47.072, 15.417, 'node/2'],
    ['Spittal-Millstättersee', 46.787, 13.492, 'node/3'],
    ['Neustadt (Weinstraße) Hauptbahnhof', 49.35, 8.14, 'node/4'],
    ['Neustadt (Donau)', 48.85, 11.9, 'node/5'],
    ['Graz Hauptbahnhof', 47.072, 15.417, 'node/6'],
    ['Graz Straßgang', 47.02, 15.405, 'node/7'],
  ],
};

const index = new GazetteerIndex(gazetteer);

describe('GazetteerIndex', () => {
  it('matches exact names', () => {
    const match = index.lookup('Hallein', null);
    expect(match).toMatchObject({ score: 1, station: { name: 'Hallein', osm: 'node/1' } });
  });

  it('matches abbreviated names by prefix', () => {
    const match = index.lookup('Neustadt', null);
    expect(match?.station.name).toMatch(/^Neustadt/);
    expect(match?.score).toBeLessThan(1);
  });

  it('treats a bare city name as its main station', () => {
    const match = index.lookup('Graz', null);
    expect(match?.station.name).toBe('Graz Hauptbahnhof');
    expect(match?.score).toBe(1);
  });

  it('matches fuzzy spellings', () => {
    expect(index.lookup('Spittal-Millstsee', null)?.station.name).toBe('Spittal-Millstättersee');
  });

  it('returns null for unrelated names', () => {
    expect(index.lookup('Entenhausen', null)).toBeNull();
  });

  it('disambiguates namesakes by context', () => {
    const nearWeinstrasse = index.lookup('Neustadt', { lat: 49.4, lon: 8.2 });
    expect(nearWeinstrasse?.station.name).toBe('Neustadt (Weinstraße) Hauptbahnhof');
    // Context clearly separates the two cities (hundreds of km apart).
    expect(nearWeinstrasse?.ambiguous).toBe(false);

    const nearDonau = index.lookup('Neustadt', { lat: 48.9, lon: 11.8 });
    expect(nearDonau?.station.name).toBe('Neustadt (Donau)');
  });

  it('prefers the Hauptbahnhof among nearby namesakes', () => {
    // Context is closest to Graz Straßgang, but Graz Hbf is the better anchor.
    expect(index.lookup('Graz', { lat: 47.0, lon: 15.4 })?.station.name).toBe('Graz Hauptbahnhof');
    expect(index.lookup('Graz', null)?.station.name).toBe('Graz Hauptbahnhof');
  });
});

describe('haversineKm', () => {
  it('measures Hamburg to Munich plausibly', () => {
    const distance = haversineKm({ lat: 53.55, lon: 9.99 }, { lat: 48.14, lon: 11.56 });
    expect(distance).toBeGreaterThan(600);
    expect(distance).toBeLessThan(800);
  });
});
