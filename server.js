// Content Lab: servidor local (sem dependências). API + front estático + fila de processamento.
import { createServer } from 'node:http';
import { readFile, unlink } from 'node:fs/promises';
import { join, extname, basename } from 'node:path';
import {
  MEDIA_DIR, listItems, getItem, getRaw, findByCanonical, insertItem, updateItem, deleteItem, pendingIds,
} from './lib/db.js';
import { normalizeUrl, extract, downloadMedia } from './lib/extract.js';
import { enrich, aiAvailable, CATEGORIES } from './lib/enrich.js';

const PORT = Number(process.env.CONTENT_LAB_PORT || 5190);
const PUBLIC = join(import.meta.dirname, 'public');

// ---------- fila ----------
const queue = [];
let running = 0;
const CONCURRENCY = 2;

function enqueue(id) {
  if (!queue.includes(id)) queue.push(id);
  pump();
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const id = queue.shift();
    running++;
    processItem(id).finally(() => { running--; pump(); });
  }
}

async function processItem(id) {
  const item = getItem(id);
  if (!item) return;
  updateItem(id, { status: 'processing', error: null });
  try {
    const ex = await extract(item);
    let media = await downloadMedia(id, ex.mediaUrl);
    if (!media && ex.mediaFallback) media = await downloadMedia(id, ex.mediaFallback);
    if (media && item.media && item.media !== media) unlink(join(MEDIA_DIR, item.media)).catch(() => {});

    const base = {
      format: ex.format, caption: ex.caption, author: ex.author, author_handle: ex.author_handle,
      duration: ex.duration, published_at: ex.published_at, media: media || item.media,
      raw: { context: ex.context },
    };
    let ai = null;
    let aiError = null;
    try { ai = await enrich({ network: item.network, format: ex.format, url: item.url, extracted: ex }); }
    catch (e) { aiError = e.message; }

    const firstLine = (ex.caption || '').split('\n').find((l) => l.trim())?.slice(0, 90);
    updateItem(id, {
      ...base,
      title: ai?.title || ex.rawTitle || firstLine || 'Sem título',
      summary: ai?.summary || (ex.caption || '').slice(0, 200),
      explanation: ai?.explanation || null,
      category: ai?.category || 'Outro',
      tags: ai?.tags || [],
      status: 'ready',
      error: aiError ? `Indexação parcial: ${aiError}` : ai ? null : 'Indexação parcial: sem IA disponível (entre no Claude Code com `claude` ou defina uma chave de API)',
    });
    console.log(`✓ #${id} ${item.network} ${ex.format}`);
  } catch (e) {
    updateItem(id, { status: 'error', error: e.message });
    console.log(`✗ #${id} ${e.message}`);
  }
}

// ---------- http ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
};

const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  let data = '';
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
}

async function serveFile(res, file, cache = 'no-cache') {
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(buf);
  } catch {
    res.writeHead(404); res.end('not found');
  }
}

function addUrls(urls) {
  const results = [];
  for (const raw of urls) {
    try {
      const n = normalizeUrl(raw);
      const existing = findByCanonical(n.canonical);
      if (existing) { results.push({ ...existing, duplicate: true }); continue; }
      const item = insertItem(n);
      enqueue(item.id);
      results.push(item);
    } catch (e) {
      results.push({ url: raw, status: 'invalid', error: e.message });
    }
  }
  return results;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  try {
    if (p === '/api/meta') return json(res, 200, { ai: aiAvailable(), categories: CATEGORIES });
    if (p === '/api/items' && req.method === 'GET') return json(res, 200, listItems());
    if (p === '/api/items' && req.method === 'POST') {
      const body = await readBody(req);
      const urls = (Array.isArray(body.urls) ? body.urls : String(body.url || '').split(/\s+/))
        .map((s) => s.trim()).filter((s) => /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}\//i.test(s));
      if (!urls.length) return json(res, 400, { error: 'Nenhum link válido' });
      return json(res, 200, addUrls(urls));
    }
    const m = p.match(/^\/api\/items\/(\d+)(\/reprocess|\/context)?$/);
    if (m) {
      const id = Number(m[1]);
      const item = getItem(id);
      if (!item) return json(res, 404, { error: 'Não encontrado' });
      if (m[2] === '/context' && req.method === 'GET') {
        const raw = getRaw(id);
        return json(res, 200, { id, url: item.url, network: item.network, format: item.format, caption: item.caption, context: raw?.context || null });
      }
      if (m[2] === '/reprocess' && req.method === 'POST') {
        updateItem(id, { status: 'queued', error: null });
        enqueue(id);
        return json(res, 200, getItem(id));
      }
      if (req.method === 'PATCH') {
        const body = await readBody(req);
        const allowed = {};
        if (typeof body.note === 'string') allowed.note = body.note;
        if (Array.isArray(body.tags)) allowed.tags = body.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean);
        if (typeof body.category === 'string' && CATEGORIES.includes(body.category)) allowed.category = body.category;
        // indexação feita por fora (ex.: Claude Code via skill): título, resumo e explicação
        for (const k of ['title', 'summary', 'explanation']) if (typeof body[k] === 'string' && body[k].trim()) allowed[k] = body[k].trim();
        if (allowed.title && allowed.summary && allowed.explanation) allowed.error = null;
        return json(res, 200, updateItem(id, allowed));
      }
      if (req.method === 'DELETE') {
        deleteItem(id);
        if (item.media) unlink(join(MEDIA_DIR, item.media)).catch(() => {});
        return json(res, 200, { ok: true });
      }
    }
    if (p.startsWith('/media/')) return serveFile(res, join(MEDIA_DIR, basename(p)), 'public, max-age=31536000, immutable');
    if (req.method === 'GET') {
      const file = p === '/' ? 'index.html' : basename(p);
      return serveFile(res, join(PUBLIC, file));
    }
    json(res, 404, { error: 'Rota inexistente' });
  } catch (e) {
    json(res, 500, { error: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Content Lab em http://localhost:${PORT}  (IA: ${aiAvailable() ? 'ok' : 'sem chave'})`);
  pendingIds().forEach(enqueue);
});
