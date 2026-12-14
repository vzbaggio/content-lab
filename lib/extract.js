// Extração por rede: descobre o que é o link e puxa título, legenda, autor, mídia e (no YouTube) a transcrição.
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MEDIA_DIR } from './db.js';

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const BOT_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

// ---------- URL ----------

export function normalizeUrl(input) {
  let raw = String(input || '').trim();
  if (!raw) throw new Error('Link vazio');
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  const u = new URL(raw);
  const host = u.hostname.replace(/^(www\.|m\.|mobile\.)/, '');
  const path = u.pathname.replace(/\/+$/, '');

  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    let id = host === 'youtu.be' ? path.slice(1) : u.searchParams.get('v');
    const m = path.match(/^\/(shorts|live|embed)\/([\w-]{6,})/);
    if (m) id = m[2];
    if (!id) throw new Error('Não achei o ID do vídeo do YouTube');
    const isShort = m?.[1] === 'shorts';
    return {
      network: 'youtube',
      canonical: `youtube:${id}`,
      url: isShort ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      hint: isShort ? 'short' : null,
    };
  }
  if (host.endsWith('instagram.com')) {
    const m = path.match(/\/(reel|reels|p|tv)\/([\w-]+)/);
    if (!m) throw new Error('Link do Instagram precisa ser de um post ou reel');
    const kind = m[1] === 'p' ? 'p' : 'reel';
    return {
      network: 'instagram',
      canonical: `instagram:${m[2]}`,
      url: `https://www.instagram.com/${kind}/${m[2]}/`,
      hint: kind === 'reel' ? 'reel' : null,
    };
  }
  if (host.endsWith('linkedin.com')) {
    const act = (u.pathname + u.search).match(/(?:activity|ugcPost|share)[:-](\d{15,})/);
    const clean = `https://www.linkedin.com${path}`;
    return {
      network: 'linkedin',
      canonical: act ? `linkedin:${act[1]}` : `linkedin:${path}`,
      url: clean,
      hint: path.startsWith('/pulse/') ? 'article' : null,
    };
  }
  return { network: 'web', canonical: `web:${host}${path}`, url: `${u.origin}${u.pathname}`, hint: null };
}

// ---------- helpers ----------

function ytdlp(args, timeout = 60000) {
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', ['--no-update', '--no-warnings', ...args], { timeout, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).split('\n').filter(Boolean).pop() || 'yt-dlp falhou'));
      resolve(stdout);
    });
  });
}

async function fetchText(url, ua = BROWSER_UA) {
  const res = await fetch(url, {
    headers: { 'User-Agent': ua, 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8', Accept: 'text/html,*/*' },
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ao abrir ${new URL(url).hostname}`);
  return res.text();
}

const decode = (s = '') =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

function metaTags(html) {
  const out = {};
  for (const m of html.matchAll(/<meta\s+[^>]*?(?:property|name)=["']([^"']+)["'][^>]*?content=["']([^"']*)["'][^>]*>/gis))
    out[m[1].toLowerCase()] ??= decode(m[2]);
  for (const m of html.matchAll(/<meta\s+[^>]*?content=["']([^"']*)["'][^>]*?(?:property|name)=["']([^"']+)["'][^>]*>/gis))
    out[m[2].toLowerCase()] ??= decode(m[1]);
  return out;
}

const htmlToText = (s) =>
  decode(
    s
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li)>/gi, '\n')
      .replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gis, '$2')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export async function downloadMedia(id, url) {
  if (!url) return null;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(25000) });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || '';
    if (!type.startsWith('image/')) return null;
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
    const file = `${id}-${Date.now().toString(36)}.${ext}`;
    await writeFile(join(MEDIA_DIR, file), Buffer.from(await res.arrayBuffer()));
    return file;
  } catch {
    return null;
  }
}

const ymd = (s) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);

// ---------- YouTube ----------

async function youtubeTranscript(info) {
  const manual = info.subtitles || {};
  const auto = info.automatic_captions || {};
  const base = (info.language || '').split('-')[0];
  const origKey = (base && [`${info.language}-orig`, `${base}-orig`].find((k) => auto[k]))
    || Object.keys(auto).find((k) => k.endsWith('-orig'));
  const origLang = info.language || origKey?.replace(/-orig$/, '');
  const langs = [origLang, base, 'pt-BR', 'pt', 'en', 'en-US'].filter(Boolean);
  const candidates = [
    ...langs.map((l) => manual[l]),
    origKey && auto[origKey],
    ...(origLang ? [auto[origLang]] : []),
    ...langs.map((l) => auto[l]),
  ].filter(Boolean);
  for (const tracks of candidates) {
    const track = tracks.find((t) => t.ext === 'json3');
    if (!track) continue;
    try {
      const res = await fetch(track.url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const j = await res.json();
      const text = (j.events || [])
        .flatMap((e) => (e.segs || []).map((s) => s.utf8))
        .join('')
        .replace(/\s*\n\s*/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (text.length > 80) return text;
    } catch {}
  }
  return null;
}

async function extractYouTube(item, hint) {
  const info = JSON.parse(await ytdlp(['-J', '--skip-download', item.url], 90000));
  const transcript = await youtubeTranscript(info);
  const vertical = info.height && info.width && info.height > info.width;
  const isShort = hint === 'short' || (info.duration <= 180 && vertical);
  const thumb =
    (isShort ? null : `https://i.ytimg.com/vi/${info.id}/maxresdefault.jpg`) || info.thumbnail;
  return {
    format: isShort ? 'Short' : info.is_live || info.was_live ? 'Live' : 'Vídeo',
    caption: null, // descrição do YouTube não é exibida (é ruído); a explicação vem da transcrição
    author: info.channel || info.uploader,
    author_handle: info.uploader_id || null,
    duration: info.duration ? Math.round(info.duration) : null,
    published_at: ymd(info.upload_date),
    rawTitle: info.title,
    mediaUrl: thumb,
    mediaFallback: info.thumbnail,
    context: {
      titulo_original: info.title,
      canal: info.channel,
      duracao_seg: info.duration,
      capitulos: (info.chapters || []).map((c) => c.title),
      descricao_trecho: (info.description || '').slice(0, 600),
      transcricao: transcript ? transcript.slice(0, 60000) : null,
    },
  };
}

// ---------- Instagram ----------

async function extractInstagram(item, hint) {
  let info = null;
  try {
    info = JSON.parse(await ytdlp(['-J', '--skip-download', item.url], 60000));
  } catch {}

  if (info && !(info.description || info.entries?.[0]?.description)) {
    try {
      const og = await instagramOg(item, hint);
      if (og.caption) info.description = og.caption;
    } catch {}
  }

  if (info) {
    const entries = info._type === 'playlist' ? info.entries || [] : null;
    const first = entries?.[0] || info;
    const caption = (info.description || first.description || '').trim();
    const isReel = hint === 'reel' || (!entries && first.duration);
    return {
      format: isReel ? 'Reel' : entries && entries.length > 1 ? 'Carrossel' : first.duration ? 'Vídeo' : 'Post',
      caption,
      author: first.channel || first.uploader || null,
      author_handle: first.channel || first.uploader_id || null,
      duration: first.duration || first.formats?.find((f) => f.duration)?.duration ? Math.round(first.duration || first.formats.find((f) => f.duration).duration) : null,
      published_at: ymd(first.upload_date),
      rawTitle: null,
      mediaUrl: first.thumbnail || first.thumbnails?.at(-1)?.url,
      context: { legenda: caption, autor: first.uploader, formato: isReel ? 'reel' : 'post' },
    };
  }

  return instagramOg(item, hint);
}

// Fallback (posts de imagem/carrossel em que o yt-dlp não acha vídeo): tags OG servidas para crawler
async function instagramOg(item, hint) {
  const html = await fetchText(item.url, BOT_UA);
  const meta = metaTags(html);
  if (!meta['og:title'] && !meta['og:description']) throw new Error('Instagram não devolveu o post (privado ou removido?)');
  const desc = meta['og:description'] || '';
  const cap = desc.match(/:\s*"([\s\S]*)"\s*\.?\s*$/);
  const handle = desc.match(/^(?:[\d.,KMkm]+ likes?, [\d.,KMkm]+ comments? - )?([\w.]+) on /)?.[1] || null;
  const name = (meta['og:title'] || '').split(' on Instagram')[0] || handle;
  const caption = (cap ? cap[1] : desc).trim();
  return {
    format: hint === 'reel' || meta['og:video'] ? 'Reel' : 'Post',
    caption,
    author: name,
    author_handle: handle,
    duration: null,
    published_at: null,
    rawTitle: null,
    mediaUrl: meta['og:image'],
    context: { legenda: caption, autor: name },
  };
}

// ---------- LinkedIn ----------

async function extractLinkedIn(item, hint) {
  const html = await fetchText(item.url);
  const meta = metaTags(html);
  if (/authwall|uas\/login/.test(html.slice(0, 3000)) && !meta['og:title'])
    throw new Error('LinkedIn pediu login para esse post');

  let text = '';
  const seg = html.match(/<p[^>]*attributed-text-segment-list__content[^>]*>([\s\S]*?)<\/p>/);
  if (seg) text = htmlToText(seg[1]);
  if (!text) {
    const art = html.match(/<div[^>]*(?:article-main__content|reader-article-content)[^>]*>([\s\S]*?)<\/div>\s*<\/(?:section|article)>/);
    if (art) text = htmlToText(art[1]);
  }
  if (!text) text = meta['og:description'] || meta.description || '';

  const imgs = [...html.matchAll(/https:\/\/media\.licdn\.com\/dms\/image\/[^"'\s)]+/g)].map((m) => decode(m[0]));
  const pick = (re) => imgs.find((u) => re.test(u));
  const doc = pick(/document-cover/);
  const video = pick(/videocover/);
  const article = pick(/article-cover|articleshare/);
  const image = pick(/feedshare-shrink|feedshare-image/);
  const media = image || doc || video || article || (meta['og:image']?.includes('media.licdn.com') ? meta['og:image'] : null);

  const ld = html.match(/"datePublished"\s*:\s*"([^"]+)"/);
  const author = (meta['og:title'] || '').split(' | ')[0].replace(/ on LinkedIn.*$/, '').replace(/['’]s Post$/, '') || null;
  const handle = item.url.match(/\/posts\/([\w-]+?)_/)?.[1] || null;
  const format =
    hint === 'article' ? 'Artigo' : doc ? 'Documento' : video ? 'Vídeo' : image ? 'Imagem' : article ? 'Link' : 'Texto';

  return {
    format,
    caption: text,
    author,
    author_handle: handle,
    duration: null,
    published_at: ld ? ld[1].slice(0, 10) : null,
    rawTitle: hint === 'article' ? meta['og:title'] : null,
    mediaUrl: media,
    context: { texto_do_post: text, autor: author, formato: format },
  };
}

// ---------- Web genérico ----------

async function extractWeb(item) {
  const html = await fetchText(item.url);
  const meta = metaTags(html);
  const title = meta['og:title'] || html.match(/<title[^>]*>([^<]*)/i)?.[1];
  const desc = meta['og:description'] || meta.description || '';
  return {
    format: 'Página',
    caption: desc,
    author: meta['og:site_name'] || new URL(item.url).hostname,
    author_handle: null,
    duration: null,
    published_at: meta['article:published_time']?.slice(0, 10) || null,
    rawTitle: title ? decode(title) : null,
    mediaUrl: meta['og:image'],
    context: { titulo: title, descricao: desc, texto: htmlToText(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')).slice(0, 8000) },
  };
}

export async function extract(item) {
  const { hint } = normalizeUrl(item.url);
  switch (item.network) {
    case 'youtube': return extractYouTube(item, hint);
    case 'instagram': return extractInstagram(item, hint);
    case 'linkedin': return extractLinkedIn(item, hint);
    default: return extractWeb(item);
  }
}
