# Wegevorschrift

A static, serverless web app that decodes the **Wegevorschrift** ("Via" text) printed on
Deutsche Bahn tickets: it explains the route conditions in plain language and draws the
allowed travel corridor on an OpenStreetMap map.

Everything runs in the browser - no backend, no analytics, no data leaving your machine
(apart from fetching map tiles).

## Features

- Paste the text after `Via:` (or a whole ticket block) and get:
  - a validated, versioned **AST** of the Wegetext,
  - a **plain-language reading** in German or English,
  - the **allowed corridor** on an OSM map: required points, alternative paths and
    shaded Raumbegrenzung areas,
  - the resolved station list with coordinates,
  - copyable JSON exports (AST and resolved model) and a shareable link.
- Tolerates wrapped multi-line ticket text, embedded tariff markers (`<1181>`),
  station-name parentheses (`Spielfeld(Gr)`) and implicit `/` alternatives.
- Recognises the connection line above `Via:` (`Stuttgart Hbf Berlin Hbf`,
  `Einfache Fahrt …`, `Düsseldorf+City - Berlin+City`) and pre-fills origin/destination.
- Optional origin/destination anchors to extend the corridor beyond the first/last via point.
- i18n architecture: German and English ship today, adding a language is adding one JSON file.

## Quick start

Requirements: Node.js >= 20.19, npm, `pdftotext` (poppler-utils), curl, zip.

```bash
go-task setup        # npm ci
go-task data         # fetch + parse DB PDFs and OSM station coordinates
go-task fixtures:tickets  # optional: regenerate test fixtures from ~/Downloads/DB_Ticket_*.pdf
go-task dev          # Vite dev server
go-task release      # tests + typecheck + production build + zip
go-task serve        # serve the built dist/
```

`go-task` is the local name of [Task](https://taskfile.dev) because `task` conflicts with
Taskwarrior. In CI the standard `task` binary runs the same `Taskfile.yml`.

Without Task: `npm ci && npm run dev` works too, provided `src/data/*.json` exists
(run the data scripts once via `npx tsx tools/parse-leitpunkte.ts` etc.).

## How a Wegetext is interpreted

The official semantics come from the DB "Vorbemerkungen zum Entfernungswerk":

- The text is read left to right.
- `*` separates waypoints (Leitpunkte, `LP`).
- `(A/B)` is a **Raumbegrenzung**: `A` and `B` are the left/right borders of an area. Every
  rail route inside that area may be used in the direction of travel.
- Alternatives inside a group may themselves be multi-station paths: `(KO/LM*F)`.
- A `LP` outside a group is a required point.
- Ticket texts may additionally carry `<1080>` tariff numbers, `+City` suffixes and
  `H:`/`R:` prefixes (outbound/return); these are recognised and kept as metadata.
- Legacy `\`-separated formats are parsed best-effort with explicit warnings.

## Data sources

All official PDFs are fetched from [bahn.de/agb](https://www.bahn.de/agb) ("Entfernungswerk
des Deutschlandtarifs") at build time and cached only in `.cache/` - **they are never
committed**. Generated JSON that ships with the app is committed for reproducible builds.

| File | Source | Committed |
| --- | --- | --- |
| `src/data/leitpunkte.json` | official Leitpunktkürzel PDF | yes |
| `src/data/stations.geo.json` | OSM station snapshot + matching | yes |
| `src/data/stations.overrides.json` | curated corrections | yes |
| `src/data/station-aliases.json` | aliases and confirmed name mappings (e.g. `Bonn SWB`, `Weststmk.` → Weststeiermark) | yes |
| `src/data/city-points.json` | official Gleichstellungen PDF (city collective names) | yes |
| `src/data/station-gazetteer.json` | OSM railway stations in Europe (see below) | yes |
| `.cache/generated/wegetexte.catalog.json` | official Grundentfernungen/Wegetexte PDF (~105k relations) | no |
| `.cache/db/*.pdf` | official DB tariff PDFs | no |

City tickets print a collective name instead of a station - `Bonn SWB` is the city
tariff point **Bonn** (from the official "Gleichstellungen" table) plus the local
operator suffix `SWB` (Stadtwerke Bonn). All 145 collective names are parsed into
`city-points.json`; the resolver accepts any `<City> <OPERATOR>` token where the city is
known, and anchors it at the city's pricing tariff point.

Station coordinates are matched from an OSM Overpass snapshot (Germany + border area) by
IBNR where available and fuzzy name matching otherwise; ambiguous or missing matches are
reported in `.cache/reports/stations-report.txt` and can be corrected in
`src/data/stations.overrides.json`. The Overpass endpoint list can be overridden with
`WV_OVERPASS_URL` (comma separated) if the public instances are busy.

## International stations (gazetteer)

German tariff documents only cover foreign stations that participate in the German
tariff (e.g. `SALZ` Salzburg Hbf). Stations printed by full name on international tickets
(`Hallein`, `Spittal-Millstsee`, `Graz`, `Maribor`, …) are resolved from
`src/data/station-gazetteer.json`, a static OSM-derived index of railway stations in
Europe (bbox 34,-25 to 72,45).

- The browser **never queries OSM**: the gazetteer is a committed JSON file, loaded as a
  separate chunk after the app starts.
- Matching is exact first, then fuzzy; namesakes are disambiguated by proximity to the
  previous resolved stop. Potentially inaccurate results produce visible warnings
  ("approximate match", "several stations match").
- Refreshing the data is expensive (it downloads many Overpass tiles), so it is a manual
  command:

  ```bash
  go-task gazetteer          # build JSON from cached tiles, fetching only missing ones
  go-task gazetteer:refresh  # discard tile cache, re-download everything
  ```

  Tiles are cached in `.cache/osm/gazetteer/` and fetched with retries across
  `WV_OVERPASS_URL` endpoints; a failed run can simply be resumed.

## Ticket fixtures
`go-task fixtures:tickets` reads `DB_Ticket_*.pdf` from `~/Downloads` (override with
`WV_TICKET_DIR`) and writes only the extracted Wegetexte and connection stations to
`tests/fixtures/tickets.json`. The PDFs themselves are never copied into the repository;
the unit tests replay the extracted texts (`tests/tickets.test.ts`).

## Machine-readable formats

- `wegevorschrift/ast@1` - parser output (`src/core/ast.ts`)
- `wegevorschrift/resolved@1` - AST + station names/coordinates (`src/core/resolver.ts`)
- `leitpunkte/1` - official LP directory
- `stations-geo/1` - LP to coordinates
- `wegetexte-catalog/1` - all official Wegetexte (build artifact)

All are exported as JSON, versioned by a `schema` field and documented by their TypeScript
types.

## Project layout

```
src/core/     tokenizer, parser, resolver, text renderer (no DOM)
src/map/      Leaflet map and corridor rendering
src/i18n/     language catalogs (auto-discovered) and runtime
src/data/     generated/curated JSON shipped with the app
src/ui, main.ts  application shell
tools/        build-time data pipeline (DB PDFs, OSM matching)
tests/        unit tests, incl. the full official Wegetexte corpus when built
Taskfile.yml  pipeline entry points
```

The parser is validated against **all 105,570 Wegetexte** of the official catalog during
`go-task data:catalog`.

## Adding a language

1. Copy `src/i18n/en.json` to `src/i18n/xx.json` and translate the values.
2. Set `_label` to the language's own name (e.g. `"Français"`).
3. That's it - `import.meta.glob` discovers the file, the language appears in the switcher.
   Missing keys fall back to English.

## Privacy

No server, no tracking, no third-party fonts. The only outbound requests are map tiles from
`tile.openstreetmap.org` (and optionally OpenRailwayMap) - and those are only loaded after
you explicitly consent to them in a click-to-load prompt. Your choice is remembered in a
single cookie (`wegevorschrift_map_consent`, containing no personal data) and can be revoked
in the app at any time. Your Wegetext is processed entirely in the browser and can be shared
via the URL hash, which never leaves your machine unless you copy it.

## Attribution & licensing

- Map data and tiles: © OpenStreetMap contributors, ODbL.
- Tariff data: Deutsche Bahn, see [bahn.de/agb](https://www.bahn.de/agb). Check the DB terms
  before redistributing generated tariff data.
- This is an unofficial helper, not affiliated with Deutsche Bahn AG in any way and
  without any guarantee; the ticket and the DB tariff documents are binding.

## Roadmap

- [ ] Rail-snapped corridor geometry (bundled compact rail graph, A* in the browser)
- [x] OpenRailwayMap tile overlay toggle
- [ ] GitHub Pages deployment
- [ ] Catalog lookup UI (origin/destination -> official Wegetext)
- [ ] Optionally load a station directory from a URL
