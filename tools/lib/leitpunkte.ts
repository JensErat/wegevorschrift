import type { LeitpunktEntry } from '../../src/core/directory';

export type { LeitpunktDirectory, LeitpunktEntry } from '../../src/core/directory';


const ENTRY = /^\s*([A-Z0-9ÄÖÜ]{1,6})\s{2,}(.+?)\s{2,}(\d+)(?:\s{2,}([A-Z][A-Z0-9]*))?\s*$/;

/**
 * Parses the layout-preserved text of the official "Leitpunktkürzel" PDF.
 *
 * Columns: Leitpunktkürzel | Tarifpunkt | IBNR | Verbund (last one optional).
 */
export function parseLeitpunktDirectory(text: string): Record<string, LeitpunktEntry> {
  const points: Record<string, LeitpunktEntry> = {};

  for (const line of text.split('\n')) {
    const match = ENTRY.exec(line);
    if (!match) continue;
    const [, code, name, suffix, verbund] = match;
    if (!code || !name || !suffix) continue;

    const ibnrSuffix = Number.parseInt(suffix, 10);
    const entry: LeitpunktEntry = {
      name: name.trim(),
      ibnrSuffix,
      ibnr: 8_000_000 + ibnrSuffix,
      verbund: verbund ?? null,
    };

    const existing = points[code];
    if (existing && existing.name !== entry.name) {
      throw new Error(
        `Duplicate Leitpunkt ${code}: "${existing.name}" vs "${entry.name}" - PDF layout changed?`,
      );
    }
    points[code] = entry;
  }

  if (Object.keys(points).length < 500) {
    throw new Error(
      `Only ${Object.keys(points).length} Leitpunkte parsed - the PDF layout probably changed.`,
    );
  }

  return points;
}
