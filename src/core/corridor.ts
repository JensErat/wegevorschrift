import type { ResolvedPath, ResolvedStation, ResolvedWegetext } from './resolver';

export type LegKind = 'required' | 'room';

export interface CorridorLeg {
  kind: LegKind;
  /** Anchor before the leg, if any. */
  from: ResolvedStation | null;
  /** Anchor after the leg, if any. */
  to: ResolvedStation | null;
  /** Required legs: the single station. Rooms: all stations of all alternatives. */
  stations: ResolvedStation[];
  /** Rooms only: one station sequence per alternative (left/right border). */
  alternatives: ResolvedStation[][];
}

export interface Corridor {
  legs: CorridorLeg[];
}

export function pathStations(path: ResolvedPath): ResolvedStation[] {
  return path.elements.flatMap((element) =>
    element.kind === 'point' ? [element.station] : element.alternatives.flatMap(pathStations),
  );
}

type Item =
  | { kind: 'station'; station: ResolvedStation }
  | { kind: 'room'; alternatives: ResolvedStation[][] };

function firstStationOf(item: Item): ResolvedStation | null {
  if (item.kind === 'station') return item.station;
  return item.alternatives[0]?.[0] ?? null;
}

/**
 * Flattens a resolved Wegetext into ordered corridor legs.
 *
 * A room (Raumbegrenzung) is anchored between the station before and after it;
 * its alternatives are the left and right border paths. Consecutive rooms are
 * anchored against the next known station.
 */
export function buildCorridor(model: ResolvedWegetext): Corridor {
  const items: Item[] = [];

  if (model.origin) items.push({ kind: 'station', station: model.origin });
  for (const segment of model.segments) {
    if (segment.kind === 'point') {
      items.push({ kind: 'station', station: segment.station });
    } else {
      items.push({
        kind: 'room',
        alternatives: segment.alternatives.map((alternative) => pathStations(alternative)),
      });
    }
  }
  if (model.destination) items.push({ kind: 'station', station: model.destination });

  const legs: CorridorLeg[] = [];
  let last: ResolvedStation | null = null;

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;

    if (item.kind === 'station') {
      legs.push({
        kind: 'required',
        from: last,
        to: item.station,
        stations: [item.station],
        alternatives: [],
      });
      last = item.station;
      continue;
    }

    let next: ResolvedStation | null = null;
    for (let ahead = index + 1; ahead < items.length && next === null; ahead += 1) {
      next = firstStationOf(items[ahead]!);
    }

    const from = last ?? item.alternatives[0]?.[0] ?? null;
    const to = next ?? [...(item.alternatives[0] ?? [])].reverse()[0] ?? null;

    legs.push({
      kind: 'room',
      from,
      to,
      stations: item.alternatives.flat(),
      alternatives: item.alternatives,
    });
    last = to;
  }

  return { legs };
}
