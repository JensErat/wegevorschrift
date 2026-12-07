import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = resolve(HERE, '..', '..');
export const CACHE_DIR = process.env.WV_CACHE_DIR
  ? resolve(process.env.WV_CACHE_DIR)
  : join(PROJECT_ROOT, '.cache');

const USER_AGENT = 'wegevorschrift/0.1 (static DB Wegetext analyzer; build pipeline)';
const AGB_URL = 'https://www.bahn.de/agb';

export type DbDocumentKey = 'leitpunkte' | 'vorbemerkungen' | 'wegetexte' | 'gleichstellungen';

interface DocumentSpec {
  title: RegExp;
  fileName: string;
}

const DOCUMENTS: Record<DbDocumentKey, DocumentSpec> = {
  leitpunkte: { title: /Leitpunktkürzel/i, fileName: 'leitpunkte.pdf' },
  vorbemerkungen: { title: /Vorbemerkungen zum Entfernungswerk/i, fileName: 'vorbemerkungen.pdf' },
  wegetexte: { title: /Grundentfernungen und Wegetexte/i, fileName: 'wegetexte.pdf' },
  gleichstellungen: { title: /Gleichstellungen/i, fileName: 'gleichstellungen.pdf' },
};

export interface DbDocument {
  path: string;
  url: string;
  sha256: string;
  fetchedAt: string;
}

interface DocumentMeta {
  url: string;
  sha256: string;
  fetchedAt: string;
}

// bahn.de rejects Node's undici TLS fingerprint (403), while curl is served normally,
// so all downloads go through curl.
function curl(args: string[]): Buffer {
  return execFileSync('curl', ['-fsSL', '-A', USER_AGENT, ...args], {
    maxBuffer: 64 * 1024 * 1024,
  });
}

async function fetchText(url: string): Promise<string> {
  return curl([url]).toString('utf8');
}

async function download(url: string, path: string): Promise<Buffer> {
  curl(['-o', path, url]);
  return readFileSync(path);
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** Finds the download link whose anchor text matches the document title. */
export function findDocumentUrl(html: string, title: RegExp): string {
  const anchor = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchor.exec(html)) !== null) {
    const text = decodeEntities(match[2]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (title.test(text)) {
      return decodeEntities(match[1]!);
    }
  }
  throw new Error(`Could not find a download link matching ${title} on ${AGB_URL}`);
}

/**
 * Ensures an official DB tariff PDF is available in the local cache.
 *
 * The PDFs are fetched from bahn.de on demand and live only in `.cache/`
 * (gitignored) - they are never persisted in the repository.
 */
export async function ensureDocument(
  key: DbDocumentKey,
  options: { refresh?: boolean } = {},
): Promise<DbDocument> {
  const spec = DOCUMENTS[key];
  const path = join(CACHE_DIR, 'db', spec.fileName);
  const metaPath = `${path}.meta.json`;

  if (!options.refresh && existsSync(path) && statSync(path).size > 0 && existsSync(metaPath)) {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as DocumentMeta;
    return { path, ...meta };
  }

  mkdirSync(dirname(path), { recursive: true });
  const html = await fetchText(AGB_URL);
  const url = findDocumentUrl(html, spec.title);
  const bytes = await download(url, path);
  const meta: DocumentMeta = {
    url,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    fetchedAt: new Date().toISOString(),
  };
  writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`fetched ${url} -> ${path} (${bytes.length} bytes)`);
  return { path, ...meta };
}

/** Extracts layout-preserved text next to the PDF and returns it. */
export function extractPdfText(pdfPath: string): string {
  const textPath = pdfPath.replace(/\.pdf$/i, '.txt');
  try {
    execFileSync('pdftotext', ['-layout', pdfPath, textPath], { stdio: 'inherit' });
  } catch (error) {
    throw new Error(
      'pdftotext failed. Install poppler-utils (provides the pdftotext binary) and retry.',
      { cause: error },
    );
  }
  return readFileSync(textPath, 'utf8');
}

export function isRefreshRequested(): boolean {
  return process.argv.includes('--refresh') || process.env.WV_REFRESH === '1';
}
