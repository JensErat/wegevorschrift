import { describe, expect, it } from 'vitest';
import { extractConnectionHint, mergeEndpoints } from '../src/core/connection';
import { fixtureAliases, fixtureCityPoints, fixtureDirectory } from './fixtures/station-data';

describe('extractConnectionHint', () => {
  it('splits two station names without a separator', () => {
    expect(extractConnectionHint('Stuttgart Hbf Berlin Hbf\nVia: MS*H', fixtureDirectory)).toEqual({
      origin: 'Stuttgart Hbf',
      destination: 'Berlin Hbf',
    });
  });

  it('strips +City suffixes', () => {
    expect(
      extractConnectionHint('Düsseldorf+City - Berlin+City\nVia: MS', fixtureDirectory),
    ).toEqual({ origin: 'Düsseldorf', destination: 'Berlin' });

    expect(extractConnectionHint('Berlin Hbf Düsseldorf+City\nVia: MS', fixtureDirectory)).toEqual({
      origin: 'Berlin Hbf',
      destination: 'Düsseldorf',
    });
  });

  it('strips the ticket label', () => {
    expect(
      extractConnectionHint('Einfache Fahrt Stuttgart Hbf    Hannover Hbf\nVia: MS', fixtureDirectory),
    ).toEqual({ origin: 'Stuttgart Hbf', destination: 'Hannover Hbf' });
  });

  it('prefers the longest station name', () => {
    // "Berlin Hbf" must win over the shorter "Berlin" code/name prefixes.
    expect(extractConnectionHint('Berlin Hbf Hannover Hbf\nVia: MS', fixtureDirectory)).toEqual({
      origin: 'Berlin Hbf',
      destination: 'Hannover Hbf',
    });
  });

  it('accepts unknown destinations', () => {
    expect(extractConnectionHint('Stuttgart Hbf Maribor\nVia: MS', fixtureDirectory)).toEqual({
      origin: 'Stuttgart Hbf',
      destination: 'Maribor',
    });
  });

  it('splits a bare connection line with city suffixes', () => {
    expect(extractConnectionHint('Stuttgart+City Praha\nVia: MS', fixtureDirectory)).toEqual({
      origin: 'Stuttgart',
      destination: 'Praha',
    });
  });

  it('recognises network points like Bonn SWB as origin', () => {
    expect(
      extractConnectionHint('Bonn SWB Stuttgart+City\nVia: MS', fixtureDirectory, {
        aliases: fixtureAliases,
        cities: fixtureCityPoints,
      }),
    ).toEqual({ origin: 'Bonn SWB', destination: 'Stuttgart' });
  });

  it('strips product notes like ", mit ICE"', () => {
    expect(
      extractConnectionHint(
        'Hinfahrt: Stuttgart+City Wiesbaden+City, mit ICE\nÜber: VIA: VAI*(KA*WO/BR*HD*MA*DA)*MZ',
        fixtureDirectory,
      ),
    ).toEqual({ origin: 'Stuttgart', destination: 'Wiesbaden' });
  });

  it('returns null when nothing can be matched', () => {
    expect(extractConnectionHint('foo bar baz\nVia: MS', fixtureDirectory)).toBeNull();
    expect(extractConnectionHint('', fixtureDirectory)).toBeNull();
  });
});

describe('mergeEndpoints', () => {
  const hint = { origin: 'Berlin Hbf', destination: 'Hamburg Hbf' };

  it('fills empty fields', () => {
    expect(mergeEndpoints({ origin: '', destination: '', autoFilled: false }, hint)).toEqual({
      ...hint,
      autoFilled: true,
    });
  });

  it('replaces existing values when the text contains connection info', () => {
    const previous = { origin: 'Stuttgart Hbf', destination: 'Berlin Hbf', autoFilled: true };
    expect(mergeEndpoints(previous, hint)).toEqual({ ...hint, autoFilled: true });
  });

  it('also replaces manually entered values when the text contains connection info', () => {
    const manual = { origin: 'D', destination: 'B', autoFilled: false };
    expect(mergeEndpoints(manual, hint)).toEqual({ ...hint, autoFilled: true });
  });

  it('clears auto-filled values when the text contains no connection info', () => {
    const current = { origin: 'D', destination: 'B', autoFilled: true };
    expect(mergeEndpoints(current, null)).toEqual({ origin: '', destination: '', autoFilled: false });
  });

  it('keeps manually entered values when the text contains no connection info', () => {
    const manual = { origin: 'D', destination: 'B', autoFilled: false };
    expect(mergeEndpoints(manual, null)).toEqual(manual);
  });
});
