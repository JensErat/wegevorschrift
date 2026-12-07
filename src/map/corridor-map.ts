import L from 'leaflet';
import { buildCorridor } from '../core/corridor';
import type { ResolvedStation, ResolvedWegetext } from '../core/resolver';

const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
const ORM_TILES = 'https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png';
const ORM_ATTRIBUTION =
  '&copy; <a href="https://www.openrailwaymap.org/" target="_blank" rel="noopener">OpenRailwayMap</a>';

/** Colors shared by map alternatives and the segment list in the UI. */
export const ALTERNATIVE_COLORS = [
  '#e11d48',
  '#7c3aed',
  '#0891b2',
  '#ca8a04',
  '#16a34a',
  '#db2777',
];

const REQUIRED_COLOR = '#1d4ed8';

export interface CorridorMap {
  render(model: ResolvedWegetext): void;
  /** Adds or removes the OpenRailwayMap overlay (tiles are fetched only when enabled). */
  setOrmOverlay(enabled: boolean): void;
}

function hasCoordinates(
  station: ResolvedStation,
): station is ResolvedStation & { lat: number; lon: number } {
  return station.lat !== null && station.lon !== null;
}

function latLng(station: ResolvedStation & { lat: number; lon: number }): [number, number] {
  return [station.lat, station.lon];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dedupeConsecutive(stations: ResolvedStation[]): ResolvedStation[] {
  return stations.filter(
    (station, index) => index === 0 || station.name !== stations[index - 1]!.name,
  );
}

export function createCorridorMap(container: HTMLElement): CorridorMap {
  const map = L.map(container, { center: [51.2, 10.4], zoom: 6 });
  L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: OSM_ATTRIBUTION }).addTo(map);
  const overlay = L.layerGroup().addTo(map);
  let ormLayer: L.TileLayer | null = null;

  const render = (model: ResolvedWegetext): void => {
    overlay.clearLayers();
    const corridor = buildCorridor(model);
    const bounds = L.latLngBounds([]);
    const markerKeys = new Set<string>();

    const addMarker = (station: ResolvedStation): void => {
      if (!hasCoordinates(station)) return;
      const key = station.code ?? station.name;
      if (markerKeys.has(key)) return;
      markerKeys.add(key);
      bounds.extend(latLng(station));

      const marker = L.marker(latLng(station), {
        icon: L.divIcon({
          className: 'station-marker',
          html: `<span>${markerKeys.size}</span>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
        keyboard: true,
        title: station.name,
      });
      const link = station.osm
        ? `<a href="https://www.openstreetmap.org/${station.osm}" target="_blank" rel="noopener">OpenStreetMap</a>`
        : '';
      marker.bindPopup(
        `<strong>${escapeHtml(station.name)}</strong>` +
          (station.code ? `<br><code>${escapeHtml(station.code)}</code>` : '') +
          (link ? `<br>${link}` : ''),
      );
      marker.addTo(overlay);
    };

    const polyline = (stations: ResolvedStation[], options: L.PolylineOptions): void => {
      const points = stations.filter(hasCoordinates).map(latLng);
      for (const point of points) bounds.extend(point);
      if (points.length >= 2) {
        L.polyline(points, options).addTo(overlay);
      }
    };

    for (const leg of corridor.legs) {
      if (leg.kind === 'required') {
        addMarker(leg.to!);
        if (leg.from && leg.from.name !== leg.to!.name) {
          polyline([leg.from, leg.to!], { color: REQUIRED_COLOR, weight: 4, opacity: 0.85 });
        }
        continue;
      }

      for (const station of leg.stations) addMarker(station);

      leg.alternatives.forEach((alternative, index) => {
        const color = ALTERNATIVE_COLORS[index % ALTERNATIVE_COLORS.length]!;
        polyline([...(leg.from ? [leg.from] : []), ...alternative, ...(leg.to ? [leg.to] : [])], {
          color,
          weight: 3,
          opacity: 0.9,
          dashArray: '7 6',
        });
      });

      const [left, right] = leg.alternatives;
      if (left && right && leg.from && leg.to) {
        const ring = dedupeConsecutive([leg.from, ...left, leg.to, ...[...right].reverse()]);
        const points = ring.filter(hasCoordinates).map(latLng);
        if (points.length >= 3) {
          L.polygon(points, {
            color: ALTERNATIVE_COLORS[0]!,
            weight: 1,
            opacity: 0.5,
            fillColor: ALTERNATIVE_COLORS[0]!,
            fillOpacity: 0.12,
          }).addTo(overlay);
        }
      }
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds.pad(0.15), { maxZoom: 12 });
    }
    map.invalidateSize();
  };

  return {
    render,
    setOrmOverlay(enabled: boolean): void {
      if (enabled && !ormLayer) {
        ormLayer = L.tileLayer(ORM_TILES, {
          maxZoom: 19,
          opacity: 0.75,
          attribution: ORM_ATTRIBUTION,
        });
      }
      if (!ormLayer) return;
      if (enabled) {
        ormLayer.addTo(map);
      } else {
        ormLayer.remove();
      }
    },
  };
}
