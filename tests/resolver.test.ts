import { describe, expect, it } from 'vitest';
import { parseWegetext } from '../src/core/parser';
import { normalizeStationName, resolveWegetext } from '../src/core/resolver';
import {
  fixtureAliases,
  fixtureCityPoints,
  fixtureDirectory,
  fixtureGazetteerIndex,
  fixtureStations,
} from './fixtures/station-data';

const options = {
  directory: fixtureDirectory,
  stations: fixtureStations,
  aliases: fixtureAliases,
  cities: fixtureCityPoints,
  gazetteer: fixtureGazetteerIndex,
};

describe('normalizeStationName', () => {
  it('strips diacritics, parentheses and casing', () => {
    expect(normalizeStationName('Münster(Westf)Hbf')).toBe('munster westf hbf');
    expect(normalizeStationName('  Gießen  ')).toBe('giessen');
  });
});

describe('resolveWegetext', () => {
  it('resolves codes to names and coordinates', () => {
    const ast = parseWegetext('(MS*OS/HA*BI)*H*(SDL/MD)*BGS');
    const model = resolveWegetext(ast, options);

    expect(model.diagnostics).toEqual([]);
    expect(model.segments).toHaveLength(4);
    const first = model.segments[0]!;
    expect(first.kind).toBe('room');
    if (first.kind === 'room') {
      expect(first.alternatives[0]!.elements[0]).toMatchObject({
        kind: 'point',
        station: { code: 'MS', name: 'Münster(Westf)Hbf', lat: 51.956, lon: 7.635 },
      });
    }
  });

  it('reports unknown stations', () => {
    const ast = parseWegetext('MS*XYZ*H');
    const model = resolveWegetext(ast, options);

    const codes = model.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain('unknown-station');
    const unknown = model.segments[1]!;
    expect(unknown.kind).toBe('point');
    if (unknown.kind === 'point') {
      expect(unknown.station.match).toBe('unknown');
      expect(unknown.station.lat).toBeNull();
    }
  });

  it('reports known stations without coordinates', () => {
    const ast = parseWegetext('MS*H');
    const stationsWithoutH = { ...fixtureStations.stations };
    delete stationsWithoutH.H;
    const model = resolveWegetext(ast, {
      ...options,
      stations: { ...fixtureStations, stations: stationsWithoutH },
    });

    expect(model.diagnostics.map((diagnostic) => diagnostic.code)).toContain('missing-coordinates');
  });

  it('resolves full station names and tolerates +City suffixes', () => {
    const ast = parseWegetext('Gießen*H');
    const model = resolveWegetext(ast, options);

    const first = model.segments[0]!;
    expect(first.kind).toBe('point');
    if (first.kind === 'point') {
      expect(first.station.code).toBe('GI');
      expect(first.station.match).toBe('name');
    }

    const cityAst = parseWegetext('D+City*H');
    const cityModel = resolveWegetext(cityAst, options);
    const city = cityModel.segments[0]!;
    expect(city.kind).toBe('point');
    if (city.kind === 'point') expect(city.station.code).toBe('D');
  });

  it('resolves origin and destination anchors', () => {
    const ast = parseWegetext('(MS*OS/HA*BI)*H');
    const model = resolveWegetext(ast, { ...options, origin: 'D', destination: 'Berlin Hbf' });

    expect(model.origin).toMatchObject({ code: 'D', name: 'Düsseldorf Hbf' });
    expect(model.destination).toMatchObject({ code: 'B', name: 'Berlin Hbf' });
  });

  it('resolves network aliases like Bonn SWB', () => {
    const model = resolveWegetext(parseWegetext('H*MS'), { ...options, destination: 'Bonn SWB' });

    expect(model.destination).toMatchObject({
      code: 'BN',
      match: 'alias',
      name: 'Bonn SWB (Stadtwerke Bonn)',
      lat: 50.735,
    });
    expect(model.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain('unknown-station');
  });

  it('resolves city collective names with operator suffixes', () => {
    // "Bonn VRS" is not a station; "Bonn" is the official city collective name.
    const model = resolveWegetext(parseWegetext('H*MS'), { ...options, destination: 'Bonn VRS' });

    expect(model.destination).toMatchObject({ code: 'BN', match: 'city', name: 'Bonn' });
    expect(model.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain('unknown-station');
  });

  it('resolves international stations from the gazetteer, with warnings', () => {    const model = resolveWegetext(parseWegetext('H*Hallein*Graz*Neustadt'), options);

    const hallein = model.segments[1]!;
    expect(hallein.kind).toBe('point');
    if (hallein.kind === 'point') {
      expect(hallein.station).toMatchObject({ name: 'Hallein', match: 'gazetteer', lat: 47.682 });
    }

    const graz = model.segments[2]!;
    if (graz.kind === 'point') expect(graz.station.name).toBe('Graz Hauptbahnhof');

    // Two Neustadts exist; disambiguation uses the previous stop.
    const neustadt = model.segments[3]!;
    if (neustadt.kind === 'point') {
      expect(neustadt.station.name).toBe('Neustadt (Donau)'); // previous stop is Graz
    }

    const nearHannover = resolveWegetext(parseWegetext('H*Neustadt'), options);
    const other = nearHannover.segments[1]!;
    if (other.kind === 'point') {
      expect(other.station.name).toBe('Neustadt (Weinstraße) Hauptbahnhof');
    }

    const codes = model.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain('gazetteer-fuzzy');
  });

  it('warns when a namesake cannot be disambiguated by context', () => {
    const model = resolveWegetext(parseWegetext('Neustadt'), options);
    expect(model.diagnostics.map((diagnostic) => diagnostic.code)).toContain('gazetteer-ambiguous');
  });

  it('uses confirmed mappings without fuzzy warnings', () => {
    const model = resolveWegetext(parseWegetext('H*Weststmk.'), options);

    const point = model.segments[1]!;
    expect(point.kind).toBe('point');
    if (point.kind === 'point') {
      expect(point.station).toMatchObject({ name: 'Weststeiermark', match: 'gazetteer' });
    }
    expect(model.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain('gazetteer-fuzzy');
  });
});
