import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DATA_DIR = join(import.meta.dirname, '..', 'data');
export const MEDIA_DIR = join(DATA_DIR, 'media');
mkdirSync(MEDIA_DIR, { recursive: true });

const db = new DatabaseSync(join(DATA_DIR, 'content-lab.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS items (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    url           TEXT NOT NULL,
    canonical     TEXT NOT NULL UNIQUE,
    network       TEXT NOT NULL,
    format        TEXT,
    status        TEXT NOT NULL DEFAULT 'queued',
    error         TEXT,
    title         TEXT,
    summary       TEXT,
    explanation   TEXT,
    caption       TEXT,
    author        TEXT,
    author_handle TEXT,
    media         TEXT,
    category      TEXT,
    tags          TEXT DEFAULT '[]',
    duration      INTEGER,
    published_at  TEXT,
    note          TEXT DEFAULT '',
    raw           TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const PUBLIC_COLS = `id, url, canonical, network, format, status, error, title, summary, explanation,
  caption, author, author_handle, media, category, tags, duration, published_at, note, created_at, updated_at`;

const parse = (row) => row && { ...row, tags: JSON.parse(row.tags || '[]') };

export const listItems = () =>
  db.prepare(`SELECT ${PUBLIC_COLS} FROM items ORDER BY datetime(created_at) DESC, id DESC`).all().map(parse);

export const getItem = (id) => parse(db.prepare(`SELECT ${PUBLIC_COLS} FROM items WHERE id = ?`).get(id));

export const getRaw = (id) => {
  const r = db.prepare(`SELECT raw FROM items WHERE id = ?`).get(id)?.raw;
  try { return r ? JSON.parse(r) : null; } catch { return null; }
};

export const findByCanonical = (canonical) =>
  parse(db.prepare(`SELECT ${PUBLIC_COLS} FROM items WHERE canonical = ?`).get(canonical));

export function insertItem({ url, canonical, network }) {
  const r = db.prepare(`INSERT INTO items (url, canonical, network) VALUES (?, ?, ?)`).run(url, canonical, network);
  return getItem(Number(r.lastInsertRowid));
}

const UPDATABLE = new Set([
  'network', 'format', 'status', 'error', 'title', 'summary', 'explanation', 'caption', 'author',
  'author_handle', 'media', 'category', 'tags', 'duration', 'published_at', 'note', 'raw',
]);

export function updateItem(id, fields) {
  const keys = Object.keys(fields).filter((k) => UPDATABLE.has(k));
  if (!keys.length) return getItem(id);
  const values = keys.map((k) => {
    const v = fields[k];
    if (k === 'tags') return JSON.stringify(v || []);
    if (k === 'raw' && v && typeof v !== 'string') return JSON.stringify(v);
    return v ?? null;
  });
  db.prepare(`UPDATE items SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
    .run(...values, id);
  return getItem(id);
}

export const deleteItem = (id) => db.prepare(`DELETE FROM items WHERE id = ?`).run(id);

export const pendingIds = () =>
  db.prepare(`SELECT id FROM items WHERE status IN ('queued', 'processing') ORDER BY id`).all().map((r) => r.id);
