import {
  matchName,
  normalizeStationName,
  similarity,
  type PreparedName,
} from './name-matching';

/**
 * German station abbreviations transliterate umlauts (Woerthers., Gaenserndorf),
 * while OSM names use the umlauts themselves - normalise both to ae/oe/ue.
 */
function transliterateUmlauts(value: string): string {
  return value
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue');
}

function normalizeGazetteerName(value: string): string {
  return normalizeStationName(transliterateUmlauts(value));
}

function prepareGazetteerName(value: string): PreparedName {
  const normalized = matchName(transliterateUmlauts(value));
  return {
    normalized,
    tokens: new Set(normalized.split(' ').filter(Boolean)),
    truncated: /\.\s*$/.test(value.trim()),
  };
}

// Main station markers, most specific first. Used when a city name ties
// between several stations of the same city.
const MAIN_STATION_PATTERNS = [
  /hauptbahnhof|\bhbf\b/i,
  /hlavní nádraží/i,
  /gare centrale|centraal\b|centrale\b/i,
  /centralstation|hovedbanegård/i,
  /stazione centrale/i,
  /glavni kolodvor|glavna železniška/i,
  /dworzec główny|główny/i,
  /hlavná stanica/i,
];

function mainStationRank(name: string): number {
  for (let index = 0; index < MAIN_STATION_PATTERNS.length; index += 1) {
    if (MAIN_STATION_PATTERNS[index]!.test(name)) return index;
  }
  return Number.POSITIVE_INFINITY;
}

export interface GazetteerStation {
  name: string;
  lat: number;
  lon: number;
  osm: string | null;
}

/** Serialized row: [name, lat, lon, osm]. */
export type GazetteerRow = [string, number, number, string];

/**
 * Static directory of international railway stations built from OSM at build
 * time. The browser never queries OSM; it only loads this committed file.
 */
export interface StationGazetteer {
  schema: 'station-gazetteer/1';
  source: { description: string; license: string; fetchedAt: string };
  stations: GazetteerRow[];
}

export interface GazetteerContext {
  lat: number;
  lon: number;
}

export interface GazetteerMatch {
  station: GazetteerStation;
  /** 1 for exact name matches, < 1 for fuzzy matches. */
  score: number;
  /** True when several stations were plausible and context decided. */
  ambiguous: boolean;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: GazetteerContext, b: GazetteerContext): number {
  const toRad = (degrees: number): number => (degrees * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

interface NameGroup {
  normalized: string;
  prepared: PreparedName;
  stations: GazetteerStation[];
}

/**
 * In-memory index over the gazetteer: O(1) exact lookup plus a bounded fuzzy
 * scan over names sharing the first characters.
 */
export class GazetteerIndex {
  private readonly groups: NameGroup[] = [];
  private readonly byName = new Map<string, GazetteerStation[]>();

  constructor(data: StationGazetteer) {
    for (const [name, lat, lon, osm] of data.stations) {
      const key = normalizeGazetteerName(name);
      if (key === '') continue;
      const list = this.byName.get(key) ?? [];
      list.push({ name, lat, lon, osm: osm || null });
      this.byName.set(key, list);
    }
    this.groups = [...this.byName.entries()]
      .map(([normalized, stations]) => ({
        normalized,
        prepared: prepareGazetteerName(stations[0]!.name),
        stations,
      }))
      .sort((a, b) => (a.normalized < b.normalized ? -1 : a.normalized > b.normalized ? 1 : 0));
  }

  get size(): number {
    return this.byName.size;
  }

  lookup(raw: string, context: GazetteerContext | null): GazetteerMatch | null {
    const normalized = normalizeGazetteerName(raw);
    if (normalized === '') return null;

    const exact = this.byName.get(normalized);
    if (exact) return this.pick(exact, 1, context);

    const query = prepareGazetteerName(raw);
    if (query.normalized.length < 3) return null;

    const prefix = query.normalized.slice(0, 3);
    let bestScore = 0;
    let bestStations: GazetteerStation[] = [];
    let examined = 0;

    for (let position = this.rangeStartingAt(prefix); position < this.groups.length; position += 1) {
      const group = this.groups[position]!;
      if (!group.normalized.startsWith(prefix)) break;
      if (examined >= 5000) break;
      examined += 1;

      const score = similarity(query, group.prepared);
      if (score > bestScore + 1e-9) {
        bestScore = score;
        bestStations = [...group.stations];
      } else if (Math.abs(score - bestScore) <= 1e-9) {
        bestStations.push(...group.stations);
      }
    }

    if (bestScore < 0.5 || bestStations.length === 0) return null;
    const match = this.pick(bestStations, bestScore, context);

    // A bare city name that resolves to the city's main station is certain
    // enough - e.g. "Praha" -> "Praha hlavní nádraží".
    if (
      match.score < 1 &&
      !query.normalized.includes(' ') &&
      Number.isFinite(mainStationRank(match.station.name))
    ) {
      return { ...match, score: 1 };
    }
    return match;
  }

  /** Index of the first group whose normalized name is >= prefix. */
  private rangeStartingAt(prefix: string): number {
    let low = 0;
    let high = this.groups.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.groups[middle]!.normalized < prefix) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  private pick(
    stations: GazetteerStation[],
    score: number,
    context: GazetteerContext | null,
  ): GazetteerMatch {
    if (stations.length === 1) return { station: stations[0]!, score, ambiguous: false };

    const sorted = [...stations];
    if (context) {
      sorted.sort((a, b) => haversineKm(a, context) - haversineKm(b, context));
    }

    // Several stations of the same city tie on the name; the city's main
    // station is the better anchor than an arbitrary suburb station.
    const nearest = sorted[0]!;
    const sameCity = sorted.filter((station) => haversineKm(station, nearest) <= 25);
    let mainStation: GazetteerStation | undefined;
    let bestRank = Number.POSITIVE_INFINITY;
    for (const station of sameCity) {
      const rank = mainStationRank(station.name);
      if (rank < bestRank) {
        bestRank = rank;
        mainStation = station;
      }
    }

    // Warn when the choice is consequential and not clearly decided by the
    // context: candidates far apart and the runner-up almost as close.
    const candidateGap = sorted.length > 1 ? haversineKm(sorted[0]!, sorted[1]!) : 0;
    const contextGap =
      context && sorted.length > 1
        ? haversineKm(sorted[1]!, context) - haversineKm(sorted[0]!, context)
        : Number.POSITIVE_INFINITY;
    const ambiguous =
      sorted.length > 1 &&
      candidateGap > 5 &&
      !mainStation &&
      (context ? contextGap < 50 : true);

    return { station: mainStation ?? nearest, score, ambiguous };
  }
}
