import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseWegetext } from '../src/core/parser';
import {
  CACHE_DIR,
  ensureDocument,
  extractPdfText,
  isRefreshRequested,
} from './lib/db-documents';
import {
  parseWegetexteCatalog,
  type WegetextCatalog,
  type WegetextCatalogEntry,
} from './lib/wegetexte-catalog';

const document = await ensureDocument('wegetexte', { refresh: isRefreshRequested() });
const text = extractPdfText(document.path);
const entries = parseWegetexteCatalog(text);

// Regression gate: every official Wegetext must parse without any diagnostic.
const failures: Array<{ entry: WegetextCatalogEntry; codes: string[] }> = [];
for (const entry of entries) {
  const ast = parseWegetext(entry.wegetext);
  if (ast.diagnostics.length > 0) {
    failures.push({ entry, codes: ast.diagnostics.map((diagnostic) => diagnostic.code) });
  }
}

console.log(
  `parsed ${entries.length} Wegetexte, ${failures.length} with parser diagnostics` +
    (failures.length > 0
      ? ` (e.g. ${failures
          .slice(0, 5)
          .map((failure) => `${failure.entry.wegetext}: ${failure.codes.join(',')}`)
          .join('; ')})`
      : ''),
);

if (failures.length > 0) {
  process.exitCode = 1;
}

const catalog: WegetextCatalog = {
  schema: 'wegetexte-catalog/1',
  source: { url: document.url, sha256: document.sha256, fetchedAt: document.fetchedAt },
  entries,
};

const output = join(CACHE_DIR, 'generated', 'wegetexte.catalog.json');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(catalog));
console.log(`wrote ${entries.length} entries to ${output}`);
