export interface ParsedCityPoint {
  /** Pricing tariff point ("preisbildender Tarifpunkt") of the city area. */
  pricingPoint: string;
  pricingIbnr: number;
  /** All tariff points covered by the collective name. */
  members: string[];
}

// Columns: equalised tariff point | IBNR | Typ | ab km | pricing tariff point | IBNR | collective name
const ROW = /^\s*(.+?)\s{2,}(\d+)\s+CITY\s+(\d+)\s{2,}(.+?)\s{2,}(\d+)\s{2,}(.+?)\s*$/;

/**
 * Parses the CITY rows of the "Gleichstellungen" PDF.
 *
 * City tickets print a collective name (Sammelbezeichnung) instead of a
 * station; this table defines which tariff points belong to each name and
 * which point is used for pricing.
 */
export function parseCityPoints(text: string): Record<string, ParsedCityPoint> {
  const cities: Record<string, ParsedCityPoint> = {};

  for (const line of text.split('\n')) {
    const match = ROW.exec(line);
    if (!match) continue;
    const [, member, , , pricingPoint, pricingIbnr, city] = match;
    if (!member || !pricingPoint || !city) continue;

    const name = city.trim();
    const entry = (cities[name] ??= {
      pricingPoint: pricingPoint.trim(),
      pricingIbnr: Number.parseInt(pricingIbnr!, 10),
      members: [],
    });
    const memberName = member.trim();
    if (!entry.members.includes(memberName)) entry.members.push(memberName);
  }

  if (Object.keys(cities).length < 100) {
    throw new Error(
      `Only ${Object.keys(cities).length} city collective names parsed - the PDF layout probably changed.`,
    );
  }

  return cities;
}
