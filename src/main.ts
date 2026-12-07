import 'leaflet/dist/leaflet.css';
import './style.css';
import leitpunkteJson from './data/leitpunkte.json';
import stationAliasesJson from './data/station-aliases.json';
import cityPointsJson from './data/city-points.json';
import stationsJson from './data/stations.geo.json';
import type { WegeAst } from './core/ast';
import { extractConnectionHint, mergeEndpoints } from './core/connection';
import type {
  CityPointDirectory,
  LeitpunktDirectory,
  StationAliasDirectory,
  StationGeoDirectory,
} from './core/directory';
import type { StationGazetteer } from './core/gazetteer';
import { GazetteerIndex } from './core/gazetteer';
import { parseWegetext } from './core/parser';
import { resolveWegetext, type ResolvedNode, type ResolvedStation, type ResolvedWegetext } from './core/resolver';
import { describeSegment, describeWegetext } from './core/text';
import { I18n, applyStaticTranslations } from './i18n';
import { ALTERNATIVE_COLORS, createCorridorMap, type CorridorMap } from './map/corridor-map';
import {
  grantMapConsent,
  hasMapConsent,
  revokeMapConsent,
} from './consent';

const directory = leitpunkteJson as unknown as LeitpunktDirectory;
const stations = stationsJson as unknown as StationGeoDirectory;
const aliases = stationAliasesJson as unknown as StationAliasDirectory;
const cities = cityPointsJson as unknown as CityPointDirectory;

const EXAMPLES = [
  '(MS*OS/HA*BI)*H*(SDL/MD)*BGS',
  'Gießen*(LAUT*FD/F*HU)*WUE*(FUE/STEI*AN)',
  'BSP*(SDL*SAW*UE/WBE*LWL*HH)*HAR',
  'Flensburg*(KI/RD)*HH*(H*BI*HA/HB*D)',
  'BIET*(PF*KA*MZ*WIBI/MA*F)*LM',
  '(L*EF*ESA*FD/H*GOE)*F*MT*SIGB<565;NE 565>',
];

function must<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

const i18n = new I18n();

const input = must<HTMLTextAreaElement>('#wegetext-input');
const originInput = must<HTMLInputElement>('#origin-input');
const destinationInput = must<HTMLInputElement>('#destination-input');
const languageSelect = must<HTMLSelectElement>('#language-select');
const diagnosticsList = must<HTMLDivElement>('#diagnostics');
const sentence = must<HTMLParagraphElement>('#result-sentence');
const segmentsList = must<HTMLDivElement>('#result-segments');
const exampleList = must<HTMLUListElement>('#example-list');
const copyAstButton = must<HTMLButtonElement>('#copy-ast');
const copyResolvedButton = must<HTMLButtonElement>('#copy-resolved');
const copyLinkButton = must<HTMLButtonElement>('#copy-link');
const ormToggle = must<HTMLInputElement>('#orm-toggle');
const mapContainer = must<HTMLDivElement>('#map');
const mapConsent = must<HTMLDivElement>('#map-consent');
const mapLoadButton = must<HTMLButtonElement>('#map-load');
const mapConsentAccept = must<HTMLButtonElement>('#map-consent-accept');
const mapConsentDecline = must<HTMLButtonElement>('#map-consent-decline');
const mapConsentReset = must<HTMLButtonElement>('#map-consent-reset');
const clearInputButton = must<HTMLButtonElement>('#clear-input');
const gazetteerStatus = must<HTMLParagraphElement>('#gazetteer-status');
const mapStatus = must<HTMLParagraphElement>('#map-status');
const mapLegend = must<HTMLUListElement>('#map-legend');
const copyStatus = must<HTMLDivElement>('#copy-status');
const stationOptions = must<HTMLDataListElement>('#station-options');
const segmentsLabel = must<HTMLHeadingElement>('#segments-label');

// The map is only created after the user consented to loading third-party
// tiles - no request may leave the browser before that.
let map: CorridorMap | null = null;

function enableMap(): void {
  if (map) return;
  mapConsent.hidden = true;
  mapLoadButton.hidden = true;
  mapContainer.hidden = false;
  map = createCorridorMap(mapContainer);
  map.setOrmOverlay(ormToggle.checked);
  ormToggle.disabled = false;
  mapLegend.hidden = false;
  mapConsentReset.hidden = false;
  if (currentModel) map.render(currentModel);
}

mapConsentAccept.addEventListener('click', () => {
  grantMapConsent();
  enableMap();
  mapContainer.focus();
});
mapConsentDecline.addEventListener('click', () => {
  mapConsent.hidden = true;
  mapLoadButton.hidden = false;
  mapLoadButton.focus();
});
mapLoadButton.addEventListener('click', () => {
  mapConsent.hidden = false;
  mapLoadButton.hidden = true;
});
mapConsentReset.addEventListener('click', () => {
  revokeMapConsent();
  location.reload();
});
ormToggle.addEventListener('change', () => map?.setOrmOverlay(ormToggle.checked));

let currentAst: WegeAst | null = null;
let currentModel: ResolvedWegetext | null = null;
let gazetteer: GazetteerIndex | null = null;

function analyze(): void {
  clearInputButton.hidden = input.value.trim() === '';
  growInput();

  if (input.value.trim() === '') {
    currentAst = parseWegetext('');
    currentModel = resolveWegetext(currentAst, {
      directory,
      stations,
      aliases,
      cities,
      gazetteer: gazetteer ?? undefined,
    });
    sentence.textContent = i18n.t('result.empty');
    segmentsList.replaceChildren();
    segmentsLabel.hidden = true;
    diagnosticsList.replaceChildren();
    mapStatus.hidden = true;
    map?.render(currentModel);
    writeHash();
    return;
  }

  const ast = parseWegetext(input.value);
  const model = resolveWegetext(ast, {
    directory,
    stations,
    aliases,
    cities,
    gazetteer: gazetteer ?? undefined,
    origin: originInput.value,
    destination: destinationInput.value,
  });
  currentAst = ast;
  currentModel = model;

  sentence.textContent = describeWegetext(model, i18n);
  renderSegments(model);
  renderDiagnostics(model);
  updateMapStatus(model);
  map?.render(model);
  writeHash();
}

/** All stations mentioned in the model, in reading order. */
function collectStations(model: ResolvedWegetext): ResolvedStation[] {
  const stations: ResolvedStation[] = [];
  const walk = (node: ResolvedNode): void => {
    if (node.kind === 'point') {
      stations.push(node.station);
    } else {
      node.alternatives.forEach((alternative) => alternative.elements.forEach(walk));
    }
  };
  if (model.origin) stations.push(model.origin);
  model.segments.forEach(walk);
  if (model.destination) stations.push(model.destination);
  return stations;
}

function updateMapStatus(model: ResolvedWegetext): void {
  const stations = collectStations(model);
  if (stations.length === 0) {
    mapStatus.hidden = false;
    mapStatus.textContent = i18n.t('map.empty');
    return;
  }

  const missing = [
    ...new Set(
      stations
        .filter((station) => station.lat === null || station.lon === null)
        .map((station) => station.name),
    ),
  ];
  if (missing.length === 0) {
    mapStatus.hidden = true;
    mapStatus.textContent = '';
    return;
  }
  mapStatus.hidden = false;
  mapStatus.textContent = i18n.t('map.missing', { stations: i18n.list(missing) });
}

function renderSegments(model: ResolvedWegetext): void {
  segmentsList.replaceChildren();
  segmentsLabel.hidden = model.segments.length === 0;

  model.segments.forEach((segment, index) => {
    const description = describeSegment(segment, i18n);

    const card = document.createElement('div');
    card.className = 'segment';

    const head = document.createElement('div');
    head.className = 'segment-head';
    const badge = document.createElement('span');
    badge.className = 'segment-index';
    badge.textContent = String(index + 1);
    const title = document.createElement('span');
    title.className = 'segment-title';
    title.textContent = description.title;
    head.append(badge, title);

    if (segment.kind === 'room') {
      const tag = document.createElement('span');
      tag.className = 'segment-tag';
      tag.textContent = i18n.t('result.room');
      head.append(tag);
    }
    card.append(head);

    if (description.kind === 'room') {
      const list = document.createElement('ul');
      list.className = 'segment-alternatives';
      description.alternatives.forEach((alternative, alternativeIndex) => {
        const item = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.background = ALTERNATIVE_COLORS[alternativeIndex % ALTERNATIVE_COLORS.length]!;
        const label = document.createElement('span');
        label.textContent = `${i18n.t('result.alternative', { n: alternativeIndex + 1 })}: ${alternative}`;
        item.append(dot, label);
        list.append(item);
      });
      card.append(list);
    } else if (segment.kind === 'point' && segment.station.code) {
      const code = document.createElement('span');
      code.className = 'station-code';
      code.textContent = segment.station.code;
      card.append(code);
    }

    segmentsList.append(card);
  });
}

function renderDiagnostics(model: ResolvedWegetext): void {
  diagnosticsList.replaceChildren();

  for (const diagnostic of model.diagnostics) {
    const item = document.createElement('div');
    item.className = `diagnostic ${diagnostic.severity}`;

    const badge = document.createElement('span');
    badge.className = 'diagnostic-badge';
    badge.textContent = i18n.t(
      diagnostic.severity === 'error' ? 'diagnostics.error' : 'diagnostics.warning',
    );

    const message = document.createElement('span');
    const key = `diagnostic.code.${diagnostic.code}`;
    const snippet = model.raw.slice(diagnostic.span.start, diagnostic.span.end);
    message.textContent = i18n.has(key)
      ? i18n.t(key, { station: snippet, ...diagnostic.context })
      : diagnostic.message;

    const position = document.createElement('span');
    position.className = 'diagnostic-position';
    position.textContent = i18n.t('diagnostics.position', {
      start: diagnostic.span.start + 1,
      end: diagnostic.span.end,
    });

    item.append(badge);
    const trimmedSnippet = snippet.trim();
    if (trimmedSnippet !== '') {
      const code = document.createElement('code');
      code.className = 'diagnostic-snippet';
      code.textContent = trimmedSnippet;
      item.append(code);
    }
    item.append(message, position);
    diagnosticsList.append(item);
  }
}

function populateLanguages(): void {
  languageSelect.replaceChildren();
  for (const language of i18n.languages()) {
    const option = document.createElement('option');
    option.value = language.code;
    option.textContent = language.label;
    option.selected = language.code === i18n.lang;
    languageSelect.append(option);
  }
}

function renderExamples(): void {
  exampleList.replaceChildren();
  for (const example of EXAMPLES) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'example';
    button.textContent = example;
    button.addEventListener('click', () => {
      hashTouched = true;
      input.value = example;
      // Loading an example starts a new scenario: drop any previous from/to,
      // including manually entered ones.
      originInput.value = '';
      destinationInput.value = '';
      endpointsAutoFilled = false;
      autoFillEndpoints(example);
      analyze();
    });
    item.append(button);
    exampleList.append(item);
  }
}

async function copyText(text: string, button: HTMLButtonElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  const message = i18n.t('result.copied');
  button.textContent = message;
  copyStatus.textContent = message;
  window.setTimeout(() => {
    button.textContent = i18n.t(button.dataset.i18n ?? 'result.copied');
    copyStatus.textContent = '';
  }, 1200);
}

let hashTouched = false;

function writeHash(): void {
  // Keep a pristine URL pristine until the user interacts; afterwards always
  // write "#wv=" so reloading a cleared input does not re-show the example.
  if (!hashTouched && location.hash === '') return;
  const params = new URLSearchParams();
  if (input.value.trim() !== '') params.set('via', input.value.trim());
  if (originInput.value.trim() !== '') params.set('from', originInput.value.trim());
  if (destinationInput.value.trim() !== '') params.set('to', destinationInput.value.trim());
  history.replaceState(null, '', `${location.pathname}${location.search}#wv=${params.toString()}`);
}

function readHash(): { via: string; from: string; to: string } | null {
  if (!location.hash.startsWith('#wv=')) return null;
  const params = new URLSearchParams(location.hash.slice('#wv='.length));
  return {
    via: params.get('via') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  };
}

let endpointsAutoFilled = false;

/**
 * Fills origin/destination from the connection line above "Via:".
 * Values from the text always win; without connection info auto-filled
 * values are cleared.
 */
function autoFillEndpoints(text: string): void {
  const merged = mergeEndpoints(
    {
      origin: originInput.value,
      destination: destinationInput.value,
      autoFilled: endpointsAutoFilled,
    },
    extractConnectionHint(text, directory, { aliases, cities }),
  );
  originInput.value = merged.origin;
  destinationInput.value = merged.destination;
  endpointsAutoFilled = merged.autoFilled;
}

function populateStationOptions(): void {
  const entries = Object.entries(directory.points).sort(([, a], [, b]) =>
    a.name.localeCompare(b.name),
  );
  for (const [code, entry] of entries) {
    const option = document.createElement('option');
    option.value = entry.name;
    option.label = code;
    stationOptions.append(option);
  }
}

function growInput(): void {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
}

function debounce<T extends () => void>(fn: T, ms: number): T {
  let timer: number | undefined;
  return (() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(fn, ms);
  }) as T;
}

const debouncedAnalyze = debounce(analyze, 150);

function init(): void {
  populateLanguages();
  populateStationOptions();
  applyStaticTranslations(i18n);
  document.documentElement.lang = i18n.lang;
  renderExamples();

  const hash = readHash();
  if (hash) {
    input.value = hash.via;
    originInput.value = hash.from;
    destinationInput.value = hash.to;
  } else {
    input.value = EXAMPLES[0]!;
  }
  growInput();

  input.addEventListener('input', () => {
    hashTouched = true;
    autoFillEndpoints(input.value);
    debouncedAnalyze();
  });
  originInput.addEventListener('input', () => {
    hashTouched = true;
    endpointsAutoFilled = false;
    debouncedAnalyze();
  });
  destinationInput.addEventListener('input', () => {
    hashTouched = true;
    endpointsAutoFilled = false;
    debouncedAnalyze();
  });

  clearInputButton.addEventListener('click', () => {
    hashTouched = true;
    input.value = '';
    originInput.value = '';
    destinationInput.value = '';
    endpointsAutoFilled = false;
    analyze();
    input.focus();
  });

  languageSelect.addEventListener('change', () => {
    i18n.setLanguage(languageSelect.value);
    document.documentElement.lang = i18n.lang;
    applyStaticTranslations(i18n);
    analyze();
  });

  copyAstButton.addEventListener('click', () => {
    if (currentAst) void copyText(JSON.stringify(currentAst, null, 2), copyAstButton);
  });
  copyResolvedButton.addEventListener('click', () => {
    if (currentModel) void copyText(JSON.stringify(currentModel, null, 2), copyResolvedButton);
  });
  copyLinkButton.addEventListener('click', () => {
    void copyText(location.href, copyLinkButton);
  });

  if (hasMapConsent()) {
    enableMap();
  }

  analyze();
}

// The international gazetteer is several MB - load it as a separate chunk and
// re-run the analysis once it is available. OSM is never queried at runtime.
gazetteerStatus.hidden = false;
void import('./data/station-gazetteer.json')
  .then((module) => {
    const loaded =
      (module as unknown as { default?: StationGazetteer }).default ??
      (module as unknown as StationGazetteer);
    gazetteer = new GazetteerIndex(loaded);
    analyze();
  })
  .catch(() => {
    // The gazetteer is optional: German stations keep working without it.
  })
  .finally(() => {
    gazetteerStatus.hidden = true;
  });

init();
