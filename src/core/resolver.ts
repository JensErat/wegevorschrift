import type { AstNode, AstPrefix, Diagnostic, Span, WegeAst } from './ast';
import type {
  CityPointDirectory,
  LeitpunktDirectory,
  StationAliasDirectory,
  StationAliasEntry,
  StationGeoDirectory,
} from './directory';
import { normalizeStationName } from './name-matching';
import type { GazetteerContext, GazetteerIndex } from './gazetteer';

export { normalizeStationName } from './name-matching';

export interface ResolvedStation {
  /** Leitpunkt abbreviation when known. */
  code: string | null;
  name: string;
  lat: number | null;
  lon: number | null;
  match: 'code' | 'name' | 'alias' | 'city' | 'gazetteer' | 'unknown';
  osm: string | null;
}

export interface ResolvedPoint {
  kind: 'point';
  raw: string;
  station: ResolvedStation;
  span: Span;
}

export interface ResolvedPath {
  kind: 'path';
  elements: ResolvedNode[];
  span: Span;
}

export interface ResolvedRoom {
  kind: 'room';
  alternatives: ResolvedPath[];
  span: Span;
}

export type ResolvedNode = ResolvedPoint | ResolvedRoom;

/** Versioned machine-readable semantic representation of a Wegetext. */
export interface ResolvedWegetext {
  schema: 'wegevorschrift/resolved@1';
  raw: string;
  dialect: WegeAst['dialect'];
  prefix: AstPrefix | null;
  segments: ResolvedNode[];
  origin: ResolvedStation | null;
  destination: ResolvedStation | null;
  diagnostics: Diagnostic[];
}

export interface ResolveOptions {
  directory: LeitpunktDirectory;
  stations: StationGeoDirectory;
  /** Network/tariff point aliases, e.g. "Bonn SWB" -> Bonn Hbf. */
  aliases?: StationAliasDirectory;
  /** City collective names for city tickets ("Bonn" in "Bonn SWB"). */
  cities?: CityPointDirectory;
  /** Prebuilt international station index (see GazetteerIndex). */
  gazetteer?: GazetteerIndex;
  origin?: string | null;
  destination?: string | null;
}


class Resolver {
  private readonly nameIndex = new Map<string, string[]>();
  private readonly aliasIndex = new Map<string, StationAliasEntry>();
  private readonly cityIndex = new Map<string, { name: string; station: string | null }>();
  private readonly diagnostics: Diagnostic[] = [];
  private readonly gazetteer: GazetteerIndex | null;
  /** Coordinates of the last resolved station, used to disambiguate namesakes. */
  private lastCoordinates: GazetteerContext | null = null;

  constructor(
    private readonly directory: LeitpunktDirectory,
    private readonly stations: StationGeoDirectory,
    aliases?: StationAliasDirectory,
    cities?: CityPointDirectory,
    gazetteer?: GazetteerIndex,
  ) {
    this.gazetteer = gazetteer ?? null;
    for (const [code, entry] of Object.entries(directory.points)) {
      const key = normalizeStationName(entry.name);
      const codes = this.nameIndex.get(key) ?? [];
      codes.push(code);
      this.nameIndex.set(key, codes);
    }
    for (const [alias, entry] of Object.entries(aliases?.aliases ?? {})) {
      this.aliasIndex.set(normalizeStationName(alias), entry);
    }
    for (const [city, entry] of Object.entries(cities?.cities ?? {})) {
      this.cityIndex.set(normalizeStationName(city), { name: city, station: entry.station });
    }
  }

  get collectedDiagnostics(): Diagnostic[] {
    return this.diagnostics;
  }

  resolveToken(value: string, span: Span): ResolvedStation {
    const cleaned = value
      .replace(/\+city$/i, '')
      // Line wraps after a hyphen: "Spittal- Millstsee", "Bruxelles- Nord".
      .replace(/(\p{L}|\d)-\s+/gu, '$1-')
      .trim();
    const upper = cleaned.toUpperCase();

    if (this.directory.points[upper]) {
      return this.fromCode(upper, span);
    }

    const normalized = normalizeStationName(cleaned);
    const exact = this.nameIndex.get(normalized);
    if (exact && exact.length === 1) {
      return this.fromCode(exact[0]!, span, 'name');
    }

    if (normalized.length >= 4) {
      const prefixMatches = [...this.nameIndex.entries()]
        .filter(([name]) => name.startsWith(normalized))
        .flatMap(([, codes]) => codes);
      const unique = [...new Set(prefixMatches)];
      if (unique.length === 1) {
        return this.fromCode(unique[0]!, span, 'name');
      }

      // "Stuttgart" or "Stuttgart+City" should prefer Stuttgart Hbf over
      // Stuttgart-Bad Cannstatt etc.
      const mainStation = unique.filter((code) => {
        const name = normalizeStationName(this.directory.points[code]!.name);
        return name === `${normalized} hbf` || name === `${normalized} hauptbahnhof`;
      });
      if (mainStation.length === 1) {
        return this.fromCode(mainStation[0]!, span, 'name');
      }
    }

    const alias = this.aliasIndex.get(normalized);
    if (alias) {
      if (alias.station && this.directory.points[alias.station]) {
        const station = this.fromCode(alias.station, span, 'alias');
        return alias.label ? { ...station, name: alias.label } : station;
      }
      if (alias.gazetteer) {
        // Confirmed mapping: resolve the canonical name exactly, no fuzzy warning.
        const resolved = this.tryGazetteer(alias.gazetteer, value, span, alias.label);
        if (resolved) return resolved;
      }
    }

    // City ticket with operator suffix: "Bonn SWB", "Berlin BVG", ...
    // Operator codes are uppercase; station qualifiers like "Hbf" are not.
    const cityMatch = /^(.+?)\s+[A-Z0-9]{2,6}$/.exec(cleaned);
    if (cityMatch) {
      const city = this.cityIndex.get(normalizeStationName(cityMatch[1]!));
      if (city?.station && this.directory.points[city.station]) {
        const station = this.fromCode(city.station, span, 'city');
        return { ...station, name: city.name };
      }
    }

    const gazetteerResolved = this.tryGazetteer(cleaned, value, span);
    if (gazetteerResolved) return gazetteerResolved;

    this.diagnostics.push({
      severity: 'warning',
      code: 'unknown-station',
      message: `Unknown station "${value}" - neither a Leitpunkt abbreviation nor a known station name.`,
      span,
    });
    return { code: null, name: cleaned, lat: null, lon: null, match: 'unknown', osm: null };
  }

  /**
   * Resolves a name through the international gazetteer. Confirmed mappings
   * (aliases) pass the canonical name, so they resolve exactly and without
   * fuzzy warnings.
   */
  private tryGazetteer(
    query: string,
    raw: string,
    span: Span,
    label?: string,
  ): ResolvedStation | null {
    const match = this.gazetteer?.lookup(query, this.lastCoordinates);
    if (!match) return null;

    if (match.score < 1) {
      this.diagnostics.push({
        severity: 'warning',
        code: 'gazetteer-fuzzy',
        message: `Approximate match: "${raw}" was read as "${match.station.name}".`,
        span,
        context: { match: match.station.name },
      });
    }
    if (match.ambiguous) {
      this.diagnostics.push({
        severity: 'warning',
        code: 'gazetteer-ambiguous',
        message: `Several stations match "${raw}"; picked "${match.station.name}" closest to the previous stop.`,
        span,
        context: { match: match.station.name },
      });
    }

    this.lastCoordinates = { lat: match.station.lat, lon: match.station.lon };
    return {
      code: null,
      name: label ?? match.station.name,
      lat: match.station.lat,
      lon: match.station.lon,
      match: 'gazetteer',
      osm: match.station.osm,
    };
  }

  private fromCode(
    code: string,
    span: Span,
    match: 'code' | 'name' | 'alias' | 'city' = 'code',
  ): ResolvedStation {
    const entry = this.directory.points[code]!;
    const geo = this.stations.stations[code];
    if (!geo) {
      this.diagnostics.push({
        severity: 'warning',
        code: 'missing-coordinates',
        message: `No coordinates available for ${code} (${entry.name}).`,
        span,
      });
    } else {
      this.lastCoordinates = { lat: geo.lat, lon: geo.lon };
    }
    return {
      code,
      name: entry.name,
      lat: geo?.lat ?? null,
      lon: geo?.lon ?? null,
      match,
      osm: geo?.osm ?? null,
    };
  }
}

function resolveNode(node: AstNode, resolver: Resolver): ResolvedNode {
  if (node.kind === 'point') {
    return {
      kind: 'point',
      raw: node.value,
      station: resolver.resolveToken(node.value, node.span),
      span: node.span,
    };
  }

  return {
    kind: 'room',
    alternatives: node.alternatives.map((alternative) => ({
      kind: 'path' as const,
      elements: alternative.elements.map((element) => resolveNode(element, resolver)),
      span: alternative.span,
    })),
    span: node.span,
  };
}

export function resolveWegetext(ast: WegeAst, options: ResolveOptions): ResolvedWegetext {
  const resolver = new Resolver(
    options.directory,
    options.stations,
    options.aliases,
    options.cities,
    options.gazetteer,
  );

  const resolveAnchor = (value: string | null | undefined): ResolvedStation | null => {
    if (!value || value.trim() === '') return null;
    const trimmed = value.trim();
    const start = ast.raw.indexOf(trimmed);
    const span: Span = { start: Math.max(start, 0), end: Math.max(start, 0) + trimmed.length };
    return resolver.resolveToken(trimmed, span);
  };

  // Origin first: it gives the first via point a geographic context for
  // namesake disambiguation.
  const origin = resolveAnchor(options.origin);
  const segments = ast.segments.map((segment) => resolveNode(segment, resolver));
  const destination = resolveAnchor(options.destination);

  return {
    schema: 'wegevorschrift/resolved@1',
    raw: ast.raw,
    dialect: ast.dialect,
    prefix: ast.prefix,
    segments,
    origin,
    destination,
    diagnostics: [...ast.diagnostics, ...resolver.collectedDiagnostics],
  };
}
