import type {
  CityPointDirectory,
  LeitpunktDirectory,
  StationAliasDirectory,
} from './directory';
import { normalizeStationName } from './name-matching';

export interface ConnectionHint {
  origin: string;
  destination: string;
}

export interface EndpointFields {
  origin: string;
  destination: string;
  /** True when the values were filled from the pasted text, not typed by the user. */
  autoFilled: boolean;
}

/**
 * Merges freshly extracted connection info into the origin/destination fields.
 *
 * Connection info from the text always wins. Without connection info,
 * auto-filled values are cleared while manually entered values are kept.
 */
export function mergeEndpoints(fields: EndpointFields, hint: ConnectionHint | null): EndpointFields {
  if (!hint) {
    return fields.autoFilled ? { origin: '', destination: '', autoFilled: false } : fields;
  }
  return { origin: hint.origin, destination: hint.destination, autoFilled: true };
}

const LINE_LABEL =
  /^\s*(?:Einfache Fahrt|Hinfahrt|Rückfahrt|Verbindung|Reiseverbindung|Von)\b\s*:?\s*/i;

function stripCity(value: string): string {
  return value.replace(/\+city$/i, '').trim();
}

export interface ConnectionData {
  aliases?: StationAliasDirectory;
  cities?: CityPointDirectory;
}

function looksLikeStation(
  value: string,
  directory: LeitpunktDirectory,
  data: ConnectionData,
): boolean {
  const cleaned = stripCity(value);
  const normalized = normalizeStationName(cleaned);
  if (normalized === '') return false;

  for (const [code, entry] of Object.entries(directory.points)) {
    if (code === cleaned.toUpperCase()) return true;
    const name = normalizeStationName(entry.name);
    if (name === normalized) return true;
    if (name.startsWith(normalized) && (name === `${normalized} hbf` || name === `${normalized} hauptbahnhof`)) {
      return true;
    }
  }

  // Network/tariff points: "Bonn SWB" is an alias, and "<City> <OPERATOR>"
  // uses the official city collective names.
  for (const [alias, entry] of Object.entries(data.aliases?.aliases ?? {})) {
    if (normalizeStationName(alias) === normalized) return true;
    if (entry.label && normalizeStationName(entry.label) === normalized) return true;
  }
  const cityMatch = /^(.+?)\s+[A-Z0-9]{2,6}$/.exec(cleaned);
  if (cityMatch) {
    const city = normalizeStationName(cityMatch[1]!);
    if (Object.keys(data.cities?.cities ?? {}).some((name) => normalizeStationName(name) === city)) {
      return true;
    }
  }

  return false;
}

function stripProductNote(value: string): string {
  // "… Wiesbaden+City, mit ICE" - the product is not part of the connection.
  return value
    .replace(/,\s*mit\b.*$/i, '')
    .replace(/\s+mit\s+[A-Z0-9]{2,8}\s*$/i, '')
    .trim();
}

function parseConnectionLine(
  line: string,
  directory: LeitpunktDirectory,
  data: ConnectionData,
  trusted: boolean,
): ConnectionHint | null {
  const cleaned = stripProductNote(line.replace(LINE_LABEL, ''));
  if (cleaned === '') return null;

  // Older layout: "Düsseldorf+City - Berlin+City".
  const dashed = cleaned.split(/\s+-\s+/);
  if (
    dashed.length === 2 &&
    dashed[0] &&
    dashed[1] &&
    (trusted || looksLikeStation(dashed[0], directory, data))
  ) {
    return { origin: stripCity(dashed[0]), destination: stripCity(dashed[1]) };
  }

  // PDF layout: "Essen+City     Darmstadt+City" (columns separated by spaces).
  const spaced = cleaned.split(/\s{2,}/);
  if (
    spaced.length === 2 &&
    spaced[0] &&
    spaced[1] &&
    (trusted || looksLikeStation(spaced[0], directory, data))
  ) {
    return { origin: stripCity(spaced[0]), destination: stripCity(spaced[1]) };
  }

  // Pasted text without separator: "Stuttgart Hbf Berlin Hbf" or
  // "Stuttgart+City Praha". Try every word boundary, longest origin first.
  const words = cleaned.split(/\s+/);
  for (let split = words.length - 1; split >= 1; split -= 1) {
    const left = words.slice(0, split).join(' ');
    const right = words.slice(split).join(' ');
    if (!/[A-Za-zÄÖÜäöü]/.test(right)) continue;
    if (!looksLikeStation(left, directory, data)) continue;
    return { origin: stripCity(left), destination: stripCity(right) };
  }

  return null;
}

/**
 * Extracts origin and destination from the connection line printed above
 * "Via:" on a ticket, e.g. "Einfache Fahrt Stuttgart Hbf    Hamburg Hbf" or
 * "Düsseldorf+City - Berlin+City".
 */
export function extractConnectionHint(
  input: string,
  directory: LeitpunktDirectory,
  data: ConnectionData = {},
): ConnectionHint | null {
  const via = /\bvia\s*:/i.exec(input);
  const before = (via ? input.slice(0, via.index) : input).trim();
  if (before === '') return null;

  const lines = before
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  // Labelled connection lines are authoritative; other lines may be noise
  // ("Reisender 1 Person ...", "NE 565").
  for (const line of [...lines].reverse()) {
    if (!LINE_LABEL.test(line)) continue;
    const hint = parseConnectionLine(line, directory, data, true);
    if (hint) return hint;
  }
  for (const line of [...lines].reverse()) {
    if (LINE_LABEL.test(line)) continue;
    const hint = parseConnectionLine(line, directory, data, false);
    if (hint) return hint;
  }

  return null;
}
