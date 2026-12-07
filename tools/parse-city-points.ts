import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CityPointDirectory, LeitpunktDirectory } from '../src/core/directory';
import { normalizeStationName } from '../src/core/resolver';
import {
  PROJECT_ROOT,
  ensureDocument,
  extractPdfText,
  isRefreshRequested,
} from './lib/db-documents';
import { parseCityPoints } from './lib/city-points';

const document = await ensureDocument('gleichstellungen', { refresh: isRefreshRequested() });
const text = extractPdfText(document.path);
const parsed = parseCityPoints(text);

const directory = JSON.parse(
  readFileSync(join(PROJECT_ROOT, 'src', 'data', 'leitpunkte.json'), 'utf8'),
) as LeitpunktDirectory;
const byName = new Map<string, string>();
for (const [code, entry] of Object.entries(directory.points)) {
  const key = normalizeStationName(entry.name);
  if (!byName.has(key)) byName.set(key, code);
}

const cities: CityPointDirectory['cities'] = {};
let anchored = 0;
for (const [name, entry] of Object.entries(parsed).sort(([a], [b]) => a.localeCompare(b))) {
  const station = byName.get(normalizeStationName(entry.pricingPoint)) ?? null;
  if (station) anchored += 1;
  cities[name] = { ...entry, station };
}

const output: CityPointDirectory = {
  schema: 'city-points/1',
  source: { url: document.url, sha256: document.sha256, fetchedAt: document.fetchedAt },
  cities,
};

const path = join(PROJECT_ROOT, 'src', 'data', 'city-points.json');
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, `${JSON.stringify(output, null, 2)}\n`);
console.log(
  `wrote ${Object.keys(cities).length} city collective names to ${path} (${anchored} anchored at a Leitpunkt)`,
);
