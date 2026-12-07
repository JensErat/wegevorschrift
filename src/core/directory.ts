/** Shared data schemas for the build-time generated JSON files. */

export interface LeitpunktEntry {
  name: string;
  /** Number printed in the official PDF (IBNR without its leading "80"). */
  ibnrSuffix: number;
  /** Full 7-digit IBNR reconstructed as 8000000 + suffix. */
  ibnr: number;
  verbund: string | null;
}

export interface LeitpunktDirectory {
  schema: 'leitpunkte/1';
  source: { url: string; sha256: string; fetchedAt: string };
  points: Record<string, LeitpunktEntry>;
}

export interface StationEntry {
  code: string;
  name: string;
  lat: number;
  lon: number;
  source: 'ibnr' | 'name' | 'override' | 'approximate';
  /** 0..1 match confidence. */
  confidence: number;
  osm: string | null;
}

export interface StationGeoDirectory {
  schema: 'stations-geo/1';
  source: { description: string; fetchedAt: string };
  stations: Record<string, StationEntry>;
}

/**
 * Aliases for tariff points that are not physical stations, e.g. network
 * targets like "Bonn SWB" (Stadtwerke Bonn tram network), anchored at a real
 * station for the map.
 */
export interface StationAliasEntry {
  /** Leitpunkt code the alias is anchored at. */
  station?: string;
  /** Gazetteer station name the alias is anchored at (confirmed mappings). */
  gazetteer?: string;
  /** Optional display label, e.g. "Bonn SWB (Stadtwerke Bonn)". */
  label?: string;
}

export interface StationAliasDirectory {
  schema: 'station-aliases/2';
  aliases: Record<string, StationAliasEntry>;
}

/**
 * City collective names from the official "Gleichstellungen" table: city
 * tickets print e.g. "Bonn" instead of a station, optionally followed by the
 * local operator ("Bonn SWB").
 */
export interface CityPointEntry {
  pricingPoint: string;
  pricingIbnr: number;
  members: string[];
  /** Leitpunkt code of the pricing tariff point, when it is a Leitpunkt. */
  station: string | null;
}

export interface CityPointDirectory {
  schema: 'city-points/1';
  source: { url: string; sha256: string; fetchedAt: string };
  cities: Record<string, CityPointEntry>;
}
