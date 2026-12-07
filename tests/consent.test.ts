import { describe, expect, it } from 'vitest';
import {
  MAP_CONSENT_COOKIE,
  consentCookie,
  findCookie,
  revocationCookie,
} from '../src/consent';

describe('consent cookie', () => {
  it('finds a cookie among others', () => {
    expect(findCookie(`a=1; ${MAP_CONSENT_COOKIE}=granted; b=2`, MAP_CONSENT_COOKIE)).toBe('granted');
  });

  it('returns null when absent', () => {
    expect(findCookie('a=1; b=2', MAP_CONSENT_COOKIE)).toBeNull();
    expect(findCookie('', MAP_CONSENT_COOKIE)).toBeNull();
  });

  it('decodes values', () => {
    expect(findCookie('x=a%20b', 'x')).toBe('a b');
  });

  it('builds the consent cookie with a one-year lifetime', () => {
    const cookie = consentCookie();
    expect(cookie).toContain(`${MAP_CONSENT_COOKIE}=granted`);
    expect(cookie).toContain('Max-Age=31536000');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('builds a revocation cookie', () => {
    expect(revocationCookie()).toContain('Max-Age=0');
  });
});
