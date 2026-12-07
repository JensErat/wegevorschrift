import type {
  ResolvedNode,
  ResolvedPath,
  ResolvedRoom,
  ResolvedStation,
  ResolvedWegetext,
} from './resolver';

/** Minimal i18n surface required by the text renderer (implemented by src/i18n). */
export interface TextI18n {
  t(key: string, params?: Record<string, string | number>): string;
  list(items: string[]): string;
}

export interface SegmentDescription {
  kind: 'point' | 'room';
  /** Short headline, e.g. the station name or "Area limit". */
  title: string;
  /** For rooms: one string per alternative path. */
  alternatives: string[];
  /** All stations mentioned in this segment, in order. */
  stationNames: string[];
}

function pathStations(path: ResolvedPath): ResolvedStation[] {
  return path.elements.flatMap((element) =>
    element.kind === 'point' ? [element.station] : element.alternatives.flatMap(pathStations),
  );
}

function roomStationNames(room: ResolvedRoom): string[] {
  return room.alternatives.flatMap(pathStations).map((station) => station.name);
}

function pathLabel(path: ResolvedPath, i18n: TextI18n): string {
  return i18n.list(pathStations(path).map((station) => station.name));
}

export function describeSegment(node: ResolvedNode, i18n: TextI18n): SegmentDescription {
  if (node.kind === 'point') {
    return {
      kind: 'point',
      title: node.station.name,
      alternatives: [],
      stationNames: [node.station.name],
    };
  }

  return {
    kind: 'room',
    title: i18n.t('text.roomTitle'),
    alternatives: node.alternatives.map((alternative) => pathLabel(alternative, i18n)),
    stationNames: roomStationNames(node),
  };
}

function capitalizeFirst(value: string): string {
  return value.length === 0 ? value : value[0]!.toUpperCase() + value.slice(1);
}

/** Builds the readable sentence for a resolved Wegetext. */
export function describeWegetext(model: ResolvedWegetext, i18n: TextI18n): string {
  const parts: string[] = [];

  if (model.origin) {
    parts.push(i18n.t('text.startAt', { station: model.origin.name }));
  }

  for (const segment of model.segments) {
    if (segment.kind === 'point') {
      parts.push(i18n.t('text.viaPoint', { station: segment.station.name }));
    } else {
      const alternatives = segment.alternatives
        .map((alternative) => pathLabel(alternative, i18n))
        .join(i18n.t('text.or'));
      parts.push(i18n.t('text.viaRoom', { alternatives }));
    }
  }

  if (model.destination) {
    parts.push(i18n.t('text.endAt', { station: model.destination.name }));
  }

  if (parts.length === 0) {
    return i18n.t('text.empty');
  }

  let sentence = parts.join(i18n.t('text.then'));
  if (model.prefix?.kind === 'direction') {
    sentence = i18n.t(`text.direction.${model.prefix.value}`) + sentence;
  }
  return capitalizeFirst(sentence);
}
