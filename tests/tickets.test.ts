import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  LeitpunktDirectory,
  StationAliasDirectory,
  StationGeoDirectory,
} from '../src/core/directory';
import { GazetteerIndex, type StationGazetteer } from '../src/core/gazetteer';
import { parseWegetext } from '../src/core/parser';
import { resolveWegetext } from '../src/core/resolver';
import leitpunkteJson from '../src/data/leitpunkte.json';
import stationAliasesJson from '../src/data/station-aliases.json';
import stationGazetteerJson from '../src/data/station-gazetteer.json';
import stationsJson from '../src/data/stations.geo.json';

interface TicketFixture {
  from: string | null;
  to: string | null;
  via: string;
}

interface TicketsFile {
  schema: 'tickets/1';
  source: string;
  tickets: TicketFixture[];
}

const here = dirname(fileURLToPath(import.meta.url));
const fixturesPath = join(here, 'fixtures', 'tickets.json');
const fixtures: TicketsFile | null = existsSync(fixturesPath)
  ? (JSON.parse(readFileSync(fixturesPath, 'utf8')) as TicketsFile)
  : null;
const directory = leitpunkteJson as unknown as LeitpunktDirectory;
const stations = stationsJson as unknown as StationGeoDirectory;
const aliases = stationAliasesJson as unknown as StationAliasDirectory;
const gazetteer = new GazetteerIndex(stationGazetteerJson as unknown as StationGazetteer);

// Fixtures are generated with `go-task fixtures:tickets` from the user's
// ticket PDFs; the PDFs themselves are never copied into the repository.
describe.skipIf(fixtures === null)('ticket PDF fixtures', () => {
  for (const [index, ticket] of (fixtures?.tickets ?? []).entries()) {
    it(`resolves ticket ${index + 1} (${ticket.from ?? '?'} -> ${ticket.to ?? '?'}) without diagnostics`, () => {
      const ast = parseWegetext(`Via: ${ticket.via}`);
      expect(ast.segments.length).toBeGreaterThan(0);

      const model = resolveWegetext(ast, {
        directory,
        stations,
        aliases,
        gazetteer,
        origin: ticket.from,
        destination: ticket.to,
      });

      expect(model.segments.length).toBe(ast.segments.length);
      // Real tickets must resolve cleanly: any warning is a regression.
      expect(model.diagnostics).toEqual([]);
    });
  }
});
