import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  LeitpunktDirectory,
  StationEntry,
  StationGeoDirectory,
} from '../src/core/directory';
import { CACHE_DIR, PROJECT_ROOT, isRefreshRequested } from './lib/db-documents';
import {
  createStationMatcher,
  prepareName,
  similarity,
  type OsmElement,
  type OsmStation,
} from './lib/station-matching';

const OVERPASS_QUERY = `[out:json][timeout:240];
(
  node["railway"="station"](47.0,5.5,55.2,15.5);
  node["railway"="halt"](47.0,5.5,55.2,15.5);
);
out body;`;

const DEFAULT_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const USER_AGENT = 'wegevorschrift/0.1 (static DB Wegetext analyzer; build pipeline)';

interface OverridesFile {
  schema: 'stations-overrides/1';
  stations: Record<string, { name?: string; lat: number; lon: number; osm?: string | null }>;
}

function ensureOsmSnapshot(refresh: boolean): { path: string; fetchedAt: string } {
  const dir = join(CACHE_DIR, 'osm');
  const path = join(dir, 'stations.json');
  const metaPath = join(dir, 'stations.meta.json');

  if (!refresh && existsSync(path)) {
    const fetchedAt = existsSync(metaPath)
      ? (JSON.parse(readFileSync(metaPath, 'utf8')) as { fetchedAt: string }).fetchedAt
      : statSync(path).mtime.toISOString();
    if (!existsSync(metaPath)) {
      writeFileSync(metaPath, `${JSON.stringify({ endpoint: 'cached', fetchedAt }, null, 2)}\n`);
    }
    return { path, fetchedAt };
  }

  mkdirSync(dir, { recursive: true });
  const endpoints = (process.env.WV_OVERPASS_URL?.split(',') ?? DEFAULT_ENDPOINTS).map((url) =>
    url.trim(),
  );
  const errors: string[] = [];

  for (const endpoint of endpoints) {
    try {
      console.log(`querying ${endpoint} ...`);
      const output = execFileSync(
        'curl',
        [
          '-fsS',
          '--max-time',
          '300',
          '-A',
          USER_AGENT,
          '--data-urlencode',
          `data=${OVERPASS_QUERY}`,
          endpoint,
        ],
        { maxBuffer: 256 * 1024 * 1024 },
      ).toString('utf8');
      if (!output.trimStart().startsWith('{')) {
        throw new Error('unexpected response (not JSON)');
      }
      writeFileSync(path, output);
      const fetchedAt = new Date().toISOString();
      writeFileSync(metaPath, `${JSON.stringify({ endpoint, fetchedAt }, null, 2)}\n`);
      return { path, fetchedAt };
    } catch (error) {
      errors.push(`${endpoint}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  throw new Error(
    `Could not fetch OSM station data from any Overpass endpoint:\n${errors.join('\n')}\n` +
      'Set WV_OVERPASS_URL to a working endpoint, or provide .cache/osm/stations.json manually.',
  );
}

function loadCandidates(snapshotPath: string): OsmStation[] {
  const payload = JSON.parse(readFileSync(snapshotPath, 'utf8')) as { elements: OsmElement[] };
  const candidates: OsmStation[] = [];

  for (const element of payload.elements) {
    if (element.type !== 'node' || element.lat === undefined || element.lon === undefined) continue;
    const name = element.tags?.name;
    const railway = element.tags?.railway;
    if (!name || !railway) continue;
    const ibnrRaw = element.tags?.['ref:ibnr'] ?? element.tags?.['ref:IBNR'] ?? null;
    candidates.push({
      id: `node/${element.id}`,
      name,
      lat: element.lat,
      lon: element.lon,
      railway,
      ibnr: ibnrRaw ? ibnrRaw.replace(/\D/g, '') : null,
      hasWikidata: Boolean(element.tags?.wikidata),
    });
  }

  return candidates;
}

function loadOverrides(): OverridesFile {
  const path = join(PROJECT_ROOT, 'src', 'data', 'stations.overrides.json');
  if (!existsSync(path)) {
    return { schema: 'stations-overrides/1', stations: {} };
  }
  return JSON.parse(readFileSync(path, 'utf8')) as OverridesFile;
}

const directory = JSON.parse(
  readFileSync(join(PROJECT_ROOT, 'src', 'data', 'leitpunkte.json'), 'utf8'),
) as LeitpunktDirectory;

const snapshot = ensureOsmSnapshot(isRefreshRequested());
const candidates = loadCandidates(snapshot.path);
console.log(`${candidates.length} OSM rail stations/halts loaded`);

const byIbnr = new Map<string, OsmStation>();
for (const candidate of candidates) {
  if (candidate.ibnr && !byIbnr.has(candidate.ibnr)) byIbnr.set(candidate.ibnr, candidate);
}

const match = createStationMatcher(candidates);
const overrides = loadOverrides();

const stations: Record<string, StationEntry> = {};
const unmatched: Array<{ code: string; name: string }> = [];
const lowConfidence: Array<{ code: string; name: string; score: number; matched: string }> = [];
const ambiguous: Array<{ code: string; name: string; matched: string }> = [];
const ibnrConflicts: Array<{ code: string; name: string; matched: string }> = [];

const entries = Object.entries(directory.points).sort(([a], [b]) => a.localeCompare(b));
for (const [code, entry] of entries) {
  const override = overrides.stations[code];
  if (override) {
    stations[code] = {
      code,
      name: override.name ?? entry.name,
      lat: override.lat,
      lon: override.lon,
      source: 'override',
      confidence: 1,
      osm: override.osm ?? null,
    };
    continue;
  }

  const ibnrMatch = byIbnr.get(String(entry.ibnr));
  // OSM IBNR tags can be wrong; only trust one when the station name roughly fits.
  const ibnrPlausible =
    ibnrMatch && similarity(prepareName(entry.name), prepareName(ibnrMatch.name)) >= 0.2;
  if (ibnrMatch && ibnrPlausible) {
    stations[code] = {
      code,
      name: entry.name,
      lat: ibnrMatch.lat,
      lon: ibnrMatch.lon,
      source: 'ibnr',
      confidence: 1,
      osm: ibnrMatch.id,
    };
    continue;
  }
  if (ibnrMatch) {
    ibnrConflicts.push({ code, name: entry.name, matched: ibnrMatch.name });
  }

  const result = match(entry.name);
  if (!result) {
    unmatched.push({ code, name: entry.name });
    continue;
  }

  stations[code] = {
    code,
    name: entry.name,
    lat: result.station.lat,
    lon: result.station.lon,
    source: 'name',
    confidence: Number(result.score.toFixed(3)),
    osm: result.station.id,
  };

  if (result.score < 0.8) {
    lowConfidence.push({ code, name: entry.name, score: result.score, matched: result.station.name });
  }
  if (result.ambiguous) {
    ambiguous.push({ code, name: entry.name, matched: result.station.name });
  }
}

const geoDirectory: StationGeoDirectory = {
  schema: 'stations-geo/1',
  source: {
    description:
      'OSM railway stations/halts matched by IBNR or fuzzy name matching; curated entries from stations.overrides.json',
    fetchedAt: snapshot.fetchedAt,
  },
  stations,
};

const output = join(PROJECT_ROOT, 'src', 'data', 'stations.geo.json');
writeFileSync(output, `${JSON.stringify(geoDirectory, null, 2)}\n`);

const reportDir = join(CACHE_DIR, 'reports');
mkdirSync(reportDir, { recursive: true });
const report = [
  `Leitpunkte: ${entries.length}`,
  `Matched: ${Object.keys(stations).length}`,
  `Unmatched: ${unmatched.length}`,
  `Low confidence (<0.8): ${lowConfidence.length}`,
  `Ambiguous: ${ambiguous.length}`,
  `IBNR conflicts (OSM tag does not fit the name): ${ibnrConflicts.length}`,
  '',
  '## Unmatched',
  ...unmatched.map((item) => `${item.code}\t${item.name}`),
  '',
  '## IBNR conflicts',
  ...ibnrConflicts.map((item) => `${item.code}\t${item.name}\tOSM says: ${item.matched}`),
  '',
  '## Low confidence',
  ...lowConfidence.map((item) => `${item.code}\t${item.name}\t${item.score.toFixed(2)}\t${item.matched}`),
  '',
  '## Ambiguous',
  ...ambiguous.map((item) => `${item.code}\t${item.name}\t${item.matched}`),
  '',
].join('\n');
writeFileSync(join(reportDir, 'stations-report.txt'), report);

console.log(
  `wrote ${Object.keys(stations).length}/${entries.length} stations to ${output} ` +
    `(${unmatched.length} unmatched, ${lowConfidence.length} low confidence, ${ambiguous.length} ambiguous)`,
);
console.log(`report: ${join(reportDir, 'stations-report.txt')}`);
