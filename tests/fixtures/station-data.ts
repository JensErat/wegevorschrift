import type {
  LeitpunktDirectory,
  StationGeoDirectory,
} from '../../src/core/directory';
import { GazetteerIndex } from '../../src/core/gazetteer';

const point = (name: string, suffix: number) => ({
  name,
  ibnrSuffix: suffix,
  ibnr: 8_000_000 + suffix,
  verbund: null,
});

export const fixtureDirectory: LeitpunktDirectory = {
  schema: 'leitpunkte/1',
  source: { url: 'fixture', sha256: 'fixture', fetchedAt: 'fixture' },
  points: {
    MS: point('Münster(Westf)Hbf', 1),
    OS: point('Osnabrück Hbf', 2),
    HA: point('Hagen Hbf', 3),
    BI: point('Bielefeld Hbf', 4),
    H: point('Hannover Hbf', 5),
    SDL: point('Stendal Hbf', 6),
    MD: point('Magdeburg Hbf', 7),
    BGS: point('Berlin Gesundbrunnen', 8),
    D: point('Düsseldorf Hbf', 9),
    B: point('Berlin Hbf', 10),
    GI: point('Gießen', 11),
    KO: point('Koblenz Hbf', 12),
    LM: point('Limburg(Lahn)', 13),
    F: point('Frankfurt(Main)Hbf', 14),
    AB: point('Aschaffenburg Hbf', 15),
    S: point('Stuttgart Hbf', 16),
    BN: point('Bonn Hbf', 17),
  },
};

const entry = (code: string, name: string, lat: number, lon: number) => ({
  code,
  name,
  lat,
  lon,
  source: 'override' as const,
  confidence: 1,
  osm: null,
});

export const fixtureStations: StationGeoDirectory = {
  schema: 'stations-geo/1',
  source: { description: 'fixture', fetchedAt: 'fixture' },
  stations: {
    MS: entry('MS', 'Münster(Westf)Hbf', 51.956, 7.635),
    OS: entry('OS', 'Osnabrück Hbf', 52.272, 8.061),
    HA: entry('HA', 'Hagen Hbf', 51.358, 7.472),
    BI: entry('BI', 'Bielefeld Hbf', 52.033, 8.533),
    H: entry('H', 'Hannover Hbf', 52.376, 9.741),
    SDL: entry('SDL', 'Stendal Hbf', 52.594, 11.858),
    MD: entry('MD', 'Magdeburg Hbf', 52.13, 11.627),
    BGS: entry('BGS', 'Berlin Gesundbrunnen', 52.548, 13.389),
    D: entry('D', 'Düsseldorf Hbf', 51.22, 6.793),
    B: entry('B', 'Berlin Hbf', 52.525, 13.369),
    GI: entry('GI', 'Gießen', 50.582, 8.662),
    BN: entry('BN', 'Bonn Hbf', 50.735, 7.097),
  },
};

export const fixtureAliases = {
  schema: 'station-aliases/2' as const,
  aliases: {
    'Bonn SWB': { station: 'BN', label: 'Bonn SWB (Stadtwerke Bonn)' },
    'Weststmk.': { gazetteer: 'Weststeiermark' },
  },
};

export const fixtureCityPoints = {
  schema: 'city-points/1' as const,
  source: { url: 'fixture', sha256: 'fixture', fetchedAt: 'fixture' },
  cities: {
    Bonn: {
      pricingPoint: 'Bonn Hbf',
      pricingIbnr: 17,
      members: ['Bonn Hbf', 'Bonn-Bad Godesberg'],
      station: 'BN',
    },
  },
};

export const fixtureGazetteer = {
  schema: 'station-gazetteer/1' as const,
  source: { description: 'fixture', license: 'ODbL', fetchedAt: 'fixture' },
  stations: [
    ['Hallein', 47.682, 13.096, 'node/1'],
    ['Graz Hauptbahnhof', 47.072, 15.417, 'node/2'],
    ['Spittal-Millstättersee', 46.787, 13.492, 'node/3'],
    ['Neustadt (Weinstraße) Hauptbahnhof', 49.35, 8.14, 'node/4'],
    ['Neustadt (Donau)', 48.85, 11.9, 'node/5'],
    ['Graz Straßgang', 47.02, 15.405, 'node/7'],
    ['Weststeiermark', 46.9, 15.2, 'node/8'],
  ] as Array<[string, number, number, string]>,
};

export const fixtureGazetteerIndex = new GazetteerIndex(fixtureGazetteer);
