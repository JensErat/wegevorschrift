import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  PROJECT_ROOT,
  ensureDocument,
  extractPdfText,
  isRefreshRequested,
} from './lib/db-documents';
import { parseLeitpunktDirectory, type LeitpunktDirectory } from './lib/leitpunkte';

const document = await ensureDocument('leitpunkte', { refresh: isRefreshRequested() });
const text = extractPdfText(document.path);
const points = parseLeitpunktDirectory(text);

const directory: LeitpunktDirectory = {
  schema: 'leitpunkte/1',
  source: { url: document.url, sha256: document.sha256, fetchedAt: document.fetchedAt },
  points,
};

const output = join(PROJECT_ROOT, 'src', 'data', 'leitpunkte.json');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(directory, null, 2)}\n`);
console.log(`wrote ${Object.keys(points).length} Leitpunkte to ${output}`);
