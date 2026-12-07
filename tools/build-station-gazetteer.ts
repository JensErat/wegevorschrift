import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GazetteerRow, StationGazetteer } from '../src/core/gazetteer';
import { normalizeStationName } from '../src/core/name-matching';
import { CACHE_DIR, PROJECT_ROOT } from './lib/db-documents';

// Europe incl. Turkey and western Russia - covers every country DB sells
// tickets to by rail. Build-time only; the browser loads the committed JSON.
const EUROPE = { south: 34, west: -25, north: 72, east: 45 };
// Smaller tiles keep each Overpass query within tight plan limits (e.g. 60 s on
// overpass.ch's free tier); cached tiles from other sizes are simply ignored.
const TILE_DEGREES = Number(process.env.WV_GAZETTEER_TILE_DEGREES ?? 12);
const MAX_ATTEMPTS = 20;

const USER_AGENT = 'wegevorschrift/0.1 (static DB Wegetext analyzer; build pipeline)';
const DEFAULT_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const refresh = process.argv.includes('--refresh');

interface Tile {
  key: string;
  south: number;
  west: number;
  north: number;
  east: number;
}

function buildTiles(): Tile[] {
  const tiles: Tile[] = [];
  for (let south = EUROPE.south; south < EUROPE.north; south += TILE_DEGREES) {
    for (let west = EUROPE.west; west < EUROPE.east; west += TILE_DEGREES) {
      const north = Math.min(south + TILE_DEGREES, EUROPE.north);
      const east = Math.min(west + TILE_DEGREES, EUROPE.east);
      tiles.push({ key: `s${south}_w${west}`, south, west, north, east });
    }
  }
  return tiles;
}

function overpassQuery(tile: Tile): string {
  const bbox = `${tile.south},${tile.west},${tile.north},${tile.east}`;
  return `[out:csv(::id,railway,name,::lat,::lon;true;"|")][timeout:300];
(
  node["railway"="station"](${bbox});
  node["railway"="halt"](${bbox});
);
out;`;
}

function isValidCsv(text: string): boolean {
  const header = text.split('\n', 1)[0] ?? '';
  return header.includes('|') && header.includes('name');
}

function fetchTile(tile: Tile): string {
  const dir = join(CACHE_DIR, 'osm', 'gazetteer');
  const path = join(dir, `${tile.key}.csv`);
  mkdirSync(dir, { recursive: true });

  if (!refresh && existsSync(path)) {
    const cached = readFileSync(path, 'utf8');
    if (isValidCsv(cached)) return cached;
  }

  const endpoints = (process.env.WV_OVERPASS_URL?.split(',') ?? DEFAULT_ENDPOINTS).map((url) =>
    url.trim(),
  );
  const query = overpassQuery(tile);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    for (const endpoint of endpoints) {
      try {
        const output = execFileSync(
          'curl',
          [
            '-fsS',
            '--max-time',
            '600',
            '-A',
            USER_AGENT,
            '--data-urlencode',
            `data=${query}`,
            endpoint,
          ],
          { maxBuffer: 512 * 1024 * 1024 },
        ).toString('utf8');
        if (!isValidCsv(output)) throw new Error('unexpected Overpass response');
        writeFileSync(path, output);
        console.log(`  fetched ${tile.key} from ${endpoint} (${output.length} bytes)`);
        return output;
      } catch (error) {
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
        console.log(`  ${tile.key} attempt ${attempt} ${endpoint} failed: ${message}`);
      }
    }
    // Exponential-ish backoff, capped, so the public instances can recover.
    const waitMs = Math.min(30_000 * attempt, 300_000);
    console.log(`  retrying ${tile.key} in ${Math.round(waitMs / 1000)}s ...`);
    execFileSync('sleep', [String(waitMs / 1000)]);
  }

  throw new Error(`Could not fetch tile ${tile.key}; rerun later to resume.`);
}

function parseCsvLine(line: string, separator: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === separator) {
      fields.push(field);
      field = '';
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

console.log(`Building station gazetteer for Europe (${refresh ? 'full refresh' : 'resumable'})`);
const tiles = buildTiles();
const byKey = new Map<string, GazetteerRow>();

for (const [index, tile] of tiles.entries()) {
  console.log(`tile ${index + 1}/${tiles.length}: ${tile.key}`);
  const csv = fetchTile(tile);

  for (const line of csv.split('\n').slice(1)) {
    if (line.trim() === '') continue;
    const [id, railway, name, lat, lon] = parseCsvLine(line, '|');
    if (!id || !name || !lat || !lon) continue;
    const latitude = Number.parseFloat(lat);
    const longitude = Number.parseFloat(lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;

    const roundedLat = Math.round(latitude * 10_000) / 10_000;
    const roundedLon = Math.round(longitude * 10_000) / 10_000;
    // Prefer full stations over halts for the same name+location.
    const key = `${normalizeStationName(name)}\u0000${roundedLat}\u0000${roundedLon}`;
    const existing = byKey.get(key);
    if (existing && railway !== 'station') continue;
    byKey.set(key, [name.trim(), roundedLat, roundedLon, `node/${id}`]);
  }
}

const stations = [...byKey.values()].sort((a, b) => {
  const byName = normalizeStationName(a[0]).localeCompare(normalizeStationName(b[0]));
  if (byName !== 0) return byName;
  return a[1] - b[1] || a[2] - b[2];
});

const gazetteer: StationGazetteer = {
  schema: 'station-gazetteer/1',
  source: {
    description:
      'OpenStreetMap railway stations and halts in Europe (bbox 34,-25 to 72,45), extracted at build time via Overpass. Best effort: individual stations may be missing or named differently.',
    license: '© OpenStreetMap contributors, ODbL',
    fetchedAt: new Date().toISOString(),
  },
  stations,
};

const output = join(PROJECT_ROOT, 'src', 'data', 'station-gazetteer.json');
writeFileSync(output, `${JSON.stringify(gazetteer)}\n`);
console.log(`wrote ${stations.length} stations to ${output}`);
