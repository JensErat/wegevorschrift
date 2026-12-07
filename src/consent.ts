/**
 * Consent for loading third-party map tiles (OpenStreetMap / OpenRailwayMap).
 *
 * Remembering the choice is the only cookie this app ever sets; it is
 * "strictly necessary" for the requested feature (§ 25 Abs. 2 TTDSG) and holds
 * no personal data besides the choice itself.
 */
export const MAP_CONSENT_COOKIE = 'wegevorschrift_map_consent';
export const MAP_CONSENT_MAX_AGE = 60 * 60 * 24 * 365;

/** Reads one cookie value from a cookie header string ("a=1; b=2"). */
export function findCookie(cookie: string, name: string): string | null {
  for (const part of cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function consentCookie(maxAgeSeconds = MAP_CONSENT_MAX_AGE): string {
  return `${MAP_CONSENT_COOKIE}=granted; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax`;
}

export function revocationCookie(): string {
  return `${MAP_CONSENT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}

export function hasMapConsent(): boolean {
  return typeof document !== 'undefined' && findCookie(document.cookie, MAP_CONSENT_COOKIE) === 'granted';
}

export function grantMapConsent(): void {
  document.cookie = consentCookie();
}

export function revokeMapConsent(): void {
  document.cookie = revocationCookie();
}
