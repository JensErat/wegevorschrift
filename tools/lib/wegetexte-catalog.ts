export interface WegetextCatalogEntry {
  from: string;
  fromIbnr: number;
  to: string;
  toIbnr: number;
  tariffKm: number;
  wegetext: string;
}

export interface WegetextCatalog {
  schema: 'wegetexte-catalog/1';
  source: { url: string; sha256: string; fetchedAt: string };
  entries: WegetextCatalogEntry[];
}

// Columns: Von | IBNR | Nach | IBNR | Tarifkilometer | Wegetext
const ROW = /^\s*(.+?)\s{2,}(\d+)\s{2,}(.+?)\s{2,}(\d+)\s{2,}(\d+)\s{2,}([A-Z*()/]+)\s*$/;

/**
 * Parses the layout-preserved text of the official
 * "Grundentfernungen und Wegetexte" PDF into structured entries.
 */
export function parseWegetexteCatalog(text: string): WegetextCatalogEntry[] {
  const entries: WegetextCatalogEntry[] = [];

  for (const line of text.split('\n')) {
    const match = ROW.exec(line);
    if (!match) continue;
    const [, from, fromIbnr, to, toIbnr, tariffKm, wegetext] = match;
    if (!from || !to || !wegetext) continue;

    entries.push({
      from: from.trim(),
      fromIbnr: Number.parseInt(fromIbnr!, 10),
      to: to.trim(),
      toIbnr: Number.parseInt(toIbnr!, 10),
      tariffKm: Number.parseInt(tariffKm!, 10),
      wegetext,
    });
  }

  if (entries.length < 100_000) {
    throw new Error(
      `Only ${entries.length} Wegetexte parsed - the PDF layout probably changed.`,
    );
  }

  return entries;
}
