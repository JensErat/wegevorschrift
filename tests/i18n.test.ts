import { describe, expect, it } from 'vitest';

const modules = import.meta.glob<Record<string, string>>('../src/i18n/*.json', { eager: true });

function unwrap(module: unknown): Record<string, string> {
  if (module && typeof module === 'object' && 'default' in module) {
    return (module as { default: Record<string, string> }).default;
  }
  return module as Record<string, string>;
}

const catalogs = new Map<string, Record<string, string>>(
  Object.entries(modules).map(([path, module]) => [
    path.replace(/^.*\/([\w-]+)\.json$/, '$1'),
    unwrap(module),
  ]),
);

const english = catalogs.get('en')!;
const contentKeys = Object.keys(english).filter((key) => !key.startsWith('_')).sort();

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort();
}

describe('i18n catalogs', () => {
  it('ships German and English', () => {
    expect(catalogs.has('de')).toBe(true);
    expect(catalogs.has('en')).toBe(true);
  });

  it('has a native label for every language', () => {
    for (const [code, messages] of catalogs) {
      expect(messages['_label'], code).toBeTruthy();
    }
  });

  for (const [code, messages] of catalogs) {
    it(`${code}: same keys and placeholders as English`, () => {
      expect(Object.keys(messages).filter((key) => !key.startsWith('_')).sort()).toEqual(contentKeys);

      for (const key of contentKeys) {
        expect(placeholders(messages[key] ?? ''), `${code}: ${key}`).toEqual(
          placeholders(english[key]!),
        );
      }
    });
  }
});
