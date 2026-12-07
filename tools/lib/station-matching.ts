import {
  prepareName,
  similarity as baseSimilarity,
  type PreparedName,
} from '../../src/core/name-matching';

export { levenshtein, matchName, prepareName } from '../../src/core/name-matching';
export type { PreparedName } from '../../src/core/name-matching';

export interface OsmStation {
  /** e.g. "node/123456". */
  id: string;
  name: string;
  lat: number;
  lon: number;
  railway: string;
  /** IBNR from ref:ibnr / ref:IBNR, digits only. */
  ibnr: string | null;
  hasWikidata: boolean;
}

export interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
}

export interface StationMatch {
  station: OsmStation;
  score: number;
  ambiguous: boolean;
}

export function similarity(a: PreparedName, b: PreparedName): number {
  return baseSimilarity(a, b);
}

/** Builds a matcher with precomputed names for fast bulk matching. */
export function createStationMatcher(candidates: OsmStation[]): (dbName: string) => StationMatch | null {
  const prepared = candidates.map((station) => ({
    station,
    name: prepareName(station.name),
    bonus: (station.railway === 'station' ? 0.01 : 0) + (station.hasWikidata ? 0.005 : 0),
  }));

  return (dbName: string): StationMatch | null => {
    const query = prepareName(dbName);
    let best: { station: OsmStation; score: number } | null = null;
    let secondBest = 0;

    for (const candidate of prepared) {
      const score = baseSimilarity(query, candidate.name) + candidate.bonus;
      if (!best || score > best.score) {
        if (best) secondBest = Math.max(secondBest, best.score);
        best = { station: candidate.station, score };
      } else if (score > secondBest) {
        secondBest = score;
      }
    }

    if (!best || best.score < 0.55) return null;
    return {
      station: best.station,
      score: Math.min(best.score, 1),
      ambiguous: best.score - secondBest < 0.05,
    };
  };
}
