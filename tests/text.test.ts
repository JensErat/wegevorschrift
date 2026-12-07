import { describe, expect, it } from 'vitest';
import { describeSegment, describeWegetext } from '../src/core/text';
import { parseWegetext } from '../src/core/parser';
import { resolveWegetext } from '../src/core/resolver';
import { I18n } from '../src/i18n';
import { fixtureDirectory, fixtureStations } from './fixtures/station-data';

const options = { directory: fixtureDirectory, stations: fixtureStations };

function modelFor(raw: string) {
  return resolveWegetext(parseWegetext(raw), options);
}

describe('text rendering', () => {
  it('renders a German reading', () => {
    const i18n = new I18n('de');
    const sentence = describeWegetext(modelFor('(MS*OS/HA*BI)*H*(SDL/MD)*BGS'), i18n);

    expect(sentence).toBe(
      'Innerhalb der Raumbegrenzung Münster(Westf)Hbf und Osnabrück Hbf oder Hagen Hbf und Bielefeld Hbf; ' +
        'dann über Hannover Hbf; dann innerhalb der Raumbegrenzung Stendal Hbf oder Magdeburg Hbf; ' +
        'dann über Berlin Gesundbrunnen',
    );
  });

  it('renders an English reading', () => {
    const i18n = new I18n('en');
    const sentence = describeWegetext(modelFor('(MS*OS/HA*BI)*H'), i18n);

    expect(sentence).toBe(
      'Within the area limit Münster(Westf)Hbf and Osnabrück Hbf or Hagen Hbf and Bielefeld Hbf; ' +
        'then via Hannover Hbf',
    );
  });

  it('includes origin and destination', () => {
    const i18n = new I18n('en');
    const model = resolveWegetext(parseWegetext('H'), {
      ...options,
      origin: 'D',
      destination: 'B',
    });
    const sentence = describeWegetext(model, i18n);

    expect(sentence).toContain('Starting at Düsseldorf Hbf');
    expect(sentence).toContain('ending at Berlin Hbf');
  });

  it('describes room segments with one entry per alternative', () => {
    const i18n = new I18n('de');
    const model = modelFor('(MS*OS/HA*BI)');
    const description = describeSegment(model.segments[0]!, i18n);

    expect(description.kind).toBe('room');
    expect(description.title).toBe('Raumbegrenzung');
    expect(description.alternatives).toEqual([
      'Münster(Westf)Hbf und Osnabrück Hbf',
      'Hagen Hbf und Bielefeld Hbf',
    ]);
  });

  it('has a translation for every parser and resolver diagnostic code', () => {
    const i18n = new I18n('de');
    const codes = [
      'unclosed-group',
      'unexpected-closing-paren',
      'empty-alternative',
      'single-alternative',
      'many-alternatives',
      'leading-separator',
      'empty-segment',
      'legacy-separator',
      'legacy-colon',
      'nested-room',
      'unknown-station',
      'missing-coordinates',
      'gazetteer-fuzzy',
      'gazetteer-ambiguous',
    ];
    for (const code of codes) {
      expect(i18n.has(`diagnostic.code.${code}`), code).toBe(true);
    }
  });
});
