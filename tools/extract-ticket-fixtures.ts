import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { extractConnectionHint } from '../src/core/connection';
import type {
  CityPointDirectory,
  LeitpunktDirectory,
  StationAliasDirectory,
} from '../src/core/directory';
import { extractViaText } from '../src/core/parser';
import { PROJECT_ROOT } from './lib/db-documents';

interface TicketFixture {
  file: string;
  from: string | null;
  to: string | null;
  via: string;
}

interface TicketsFile {
  schema: 'tickets/1';
  source: string;
  tickets: TicketFixture[];
}

// Only text snippets are extracted; the ticket PDFs stay where they are and
// are never copied into the repository.
const ticketDir = process.env.WV_TICKET_DIR ?? join(homedir(), 'Downloads');
const files = readdirSync(ticketDir)
  .filter((file) => /^DB_.*\.pdf$/i.test(file))
  .sort();

if (files.length === 0) {
  console.error(
    `No DB_*.pdf found in ${ticketDir}. Set WV_TICKET_DIR to the directory containing them.`,
  );
  process.exit(1);
}

const directory = JSON.parse(
  readFileSync(join(PROJECT_ROOT, 'src', 'data', 'leitpunkte.json'), 'utf8'),
) as LeitpunktDirectory;
const aliases = JSON.parse(
  readFileSync(join(PROJECT_ROOT, 'src', 'data', 'station-aliases.json'), 'utf8'),
) as StationAliasDirectory;
const cities = JSON.parse(
  readFileSync(join(PROJECT_ROOT, 'src', 'data', 'city-points.json'), 'utf8'),
) as CityPointDirectory;

const output = join(PROJECT_ROOT, 'tests', 'fixtures', 'tickets.json');
const existing: TicketsFile | null = existsSync(output)
  ? (JSON.parse(readFileSync(output, 'utf8')) as TicketsFile)
  : null;

const byFile = new Map<string, TicketFixture>();
for (const ticket of existing?.tickets ?? []) byFile.set(ticket.file, ticket);
for (const file of files) {
  const text = execFileSync('pdftotext', ['-layout', join(ticketDir, file), '-'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const via = extractViaText(text);
  if (!via) {
    console.warn(`skipping ${file}: no "Via:" text found`);
    continue;
  }
  const hint = extractConnectionHint(text, directory, { aliases, cities });
  byFile.set(file, { file, from: hint?.origin ?? null, to: hint?.destination ?? null, via });
}

// The same ticket can be downloaded twice under different names - keep one.
const byContent = new Map<string, TicketFixture>();
for (const ticket of byFile.values()) {
  const key = `${ticket.from}\u0000${ticket.to}\u0000${ticket.via}`;
  const current = byContent.get(key);
  if (
    !current ||
    ticket.file.length < current.file.length ||
    (ticket.file.length === current.file.length && ticket.file < current.file)
  ) {
    byContent.set(key, ticket);
  }
}

const tickets = [...byContent.values()].sort((a, b) => a.file.localeCompare(b.file));

writeFileSync(
  output,
  `${JSON.stringify(
    {
      schema: 'tickets/1',
      source:
        'Wegevorschriften extracted from DB_*.pdf; the PDFs themselves are not copied into the repository.',
      tickets,
    },
    null,
    2,
  )}\n`,
);
console.log(`wrote ${tickets.length} ticket fixtures to ${output}`);
