import type { TextI18n } from '../core/text';

export interface LanguageInfo {
  code: string;
  label: string;
}

interface Catalog {
  code: string;
  label: string;
  messages: Record<string, string>;
}

const FALLBACK = 'en';
const STORAGE_KEY = 'wegevorschrift.language';

// Every ./xx.json next to this file is picked up automatically: adding a
// language only requires dropping a catalog file here.
const modules = import.meta.glob<Record<string, string>>('./*.json', { eager: true });

function unwrapCatalog(module: unknown): Record<string, string> {
  if (module && typeof module === 'object' && 'default' in module) {
    const fallback = (module as { default: unknown }).default;
    if (fallback && typeof fallback === 'object') return fallback as Record<string, string>;
  }
  return module as Record<string, string>;
}

function buildCatalogs(): Map<string, Catalog> {
  const catalogs = new Map<string, Catalog>();
  for (const [path, module] of Object.entries(modules)) {
    const code = path.replace(/^\.\//, '').replace(/\.json$/, '');
    if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]+)?$/.test(code)) continue;
    const messages = unwrapCatalog(module);
    catalogs.set(code, { code, label: messages['_label'] ?? code.toUpperCase(), messages });
  }
  return catalogs;
}

export class I18n implements TextI18n {
  private readonly catalogs = buildCatalogs();
  private current: string;

  constructor(initial?: string) {
    this.current = initial && this.catalogs.has(initial) ? initial : this.detect();
  }

  get lang(): string {
    return this.current;
  }

  languages(): LanguageInfo[] {
    return [...this.catalogs.values()]
      .map(({ code, label }) => ({ code, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  setLanguage(code: string): void {
    if (!this.catalogs.has(code)) return;
    this.current = code;
    try {
      localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // Storage may be unavailable (private mode); the language still applies for this session.
    }
  }

  has(key: string): boolean {
    return this.lookup(key) !== undefined;
  }

  t(key: string, params?: Record<string, string | number>): string {
    const message = this.lookup(key) ?? key;
    if (!params) return message;
    return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
      name in params ? String(params[name]) : placeholder,
    );
  }

  list(items: string[]): string {
    return new Intl.ListFormat(this.current, { style: 'long', type: 'conjunction' }).format(items);
  }

  private lookup(key: string): string | undefined {
    return (
      this.catalogs.get(this.current)?.messages[key] ??
      this.catalogs.get(FALLBACK)?.messages[key]
    );
  }

  private detect(): string {
    if (typeof window !== 'undefined') {
      const fromUrl = new URLSearchParams(window.location.search).get('lang');
      if (fromUrl && this.catalogs.has(fromUrl)) return fromUrl;
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && this.catalogs.has(stored)) return stored;
      } catch {
        // ignore
      }
      const primary = navigator.language.split('-')[0];
      if (primary && this.catalogs.has(primary)) return primary;
    }
    return this.catalogs.has(FALLBACK) ? FALLBACK : ([...this.catalogs.keys()][0] ?? FALLBACK);
  }
}

/** Applies translations to static markup via data-i18n attributes. */
export function applyStaticTranslations(i18n: I18n, root: ParentNode = document): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    element.textContent = i18n.t(element.dataset.i18n!);
  }
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n-placeholder]')) {
    element.setAttribute('placeholder', i18n.t(element.dataset.i18nPlaceholder!));
  }
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    element.setAttribute('title', i18n.t(element.dataset.i18nTitle!));
  }
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n-aria-label]')) {
    element.setAttribute('aria-label', i18n.t(element.dataset.i18nAriaLabel!));
  }
}
