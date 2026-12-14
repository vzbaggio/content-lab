const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const NET = {
  instagram: { label: 'Instagram', icon: 'i-ig' },
  youtube: { label: 'YouTube', icon: 'i-yt' },
  linkedin: { label: 'LinkedIn', icon: 'i-li' },
  web: { label: 'Web', icon: 'i-web' },
};
const CAT_COLORS = {
  Tutorial: '#a99bff', Ferramenta: '#7fd6a4', Case: '#f2c76b', Framework: '#6fa8f5', 'Opinião': '#e58bb6',
  'Notícia': '#f0a36e', Prompt: '#8fe0e0', 'Inspiração': '#d7a6ff', Humor: '#f5d76e', Outro: '#8d8c99',
};

const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

const state = {
  items: [],
  network: 'all',
  formats: new Set(),
  category: null,
  tags: new Set(),
  q: '',
  view: store.get('cl.view', 'grid'),
  sort: store.get('cl.sort', 'new'),
  openId: null,
  detailTab: null,
};

// ---------- util ----------
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fold = (s = '') => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fmtDur = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
const fmtDate = (d) => {
  if (!d) return '';
  const dt = new Date(d.length === 10 ? d + 'T12:00:00' : d.replace(' ', 'T') + 'Z');
  return dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '');
};
const icon = (id) => `<svg><use href="#${id}"/></svg>`;

function md(text = '') {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const li = line.match(/^[-*•]\s+(.*)/) || line.match(/^\d+[.)]\s+(.*)/);
    if (li) { (list ||= []).push(`<li>${inline(li[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    if (!line) continue;
    const h = line.match(/^#+\s+(.*)/);
    out.push(h ? `<p><strong>${inline(h[1])}</strong></p>` : `<p>${inline(line)}</p>`);
  }
  if (list) out.push(`<ul>${list.join('')}</ul>`);
  return out.join('');
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3200);
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

// ---------- dados ----------
let pollTimer;
async function load() {
  try {
    state.items = await api('/api/items');
    render();
  } catch (e) {
    console.error(e);
  }
  clearTimeout(pollTimer);
  const busy = state.items.some((i) => i.status === 'queued' || i.status === 'processing');
  pollTimer = setTimeout(load, busy ? 2000 : 20000);
}

async function addUrls(text) {
  const urls = text.split(/\s+/).map((s) => s.trim()).filter((s) => /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}\//i.test(s));
  if (!urls.length) return toast('Nenhum link válido');
  try {
    const res = await api('/api/items', { method: 'POST', body: { urls } });
    const added = res.filter((r) => r.id && !r.duplicate).length;
    const dup = res.filter((r) => r.duplicate).length;
    const bad = res.filter((r) => r.status === 'invalid');
    const parts = [];
    if (added) parts.push(`${added} ${added > 1 ? 'links adicionados' : 'link adicionado'}`);
    if (dup) parts.push(`${dup} já ${dup > 1 ? 'estavam' : 'estava'} na biblioteca`);
    if (bad.length) parts.push(`${bad.length} inválido: ${esc(bad[0].error)}`);
    toast(`<span class="dot"></span>${parts.join(' · ')}`);
    load();
  } catch (e) {
    toast(esc(e.message));
  }
}

// ---------- filtros ----------
const haystack = (i) =>
  fold([i.title, i.summary, i.explanation, i.caption, i.author, i.author_handle, i.category, i.format, NET[i.network]?.label, ...(i.tags || []), i.note].join(' '));

function matches(i, skip = {}) {
  if (!skip.network && state.network !== 'all' && i.network !== state.network) return false;
  if (!skip.format && state.formats.size && !state.formats.has(i.format)) return false;
  if (!skip.category && state.category && i.category !== state.category) return false;
  if (!skip.tags && state.tags.size && ![...state.tags].every((t) => (i.tags || []).includes(t))) return false;
  if (state.q) {
    const h = haystack(i);
    if (!fold(state.q).split(/\s+/).filter(Boolean).every((tok) => h.includes(tok))) return false;
  }
  return true;
}

function filtered() {
  const list = state.items.filter((i) => i.status === 'invalid' ? false : matches(i));
  return state.sort === 'old' ? [...list].reverse() : list;
}

const countBy = (list, fn) => list.reduce((m, i) => { for (const k of [].concat(fn(i) || [])) m.set(k, (m.get(k) || 0) + 1); return m; }, new Map());

function renderFilters() {
  const ready = state.items.filter((i) => i.status === 'ready');
  const formats = countBy(ready.filter((i) => matches(i, { format: true })), (i) => i.format);
  $('#formatChips').innerHTML = [...formats.entries()].sort((a, b) => b[1] - a[1])
    .map(([f, n]) => `<button class="chip ${state.formats.has(f) ? 'on' : ''}" data-format="${esc(f)}">${esc(f)} <span class="n">${n}</span></button>`)
    .join('') || '<span class="muted small">Sem itens</span>';

  const cats = countBy(ready.filter((i) => matches(i, { category: true })), (i) => i.category);
  $('#categoryList').innerHTML = [...cats.entries()].sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `<button class="f-item ${state.category === c ? 'on' : ''}" data-category="${esc(c)}">
      <span class="lbl"><span class="dot" style="background:${CAT_COLORS[c] || '#8d8c99'}"></span>${esc(c)}</span><span class="n">${n}</span></button>`)
    .join('') || '<span class="muted small">Sem itens</span>';

  const tags = countBy(ready.filter((i) => matches(i, { tags: true })), (i) => i.tags);
  const top = [...tags.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 28);
  for (const t of state.tags) if (!top.find(([k]) => k === t)) top.unshift([t, tags.get(t) || 0]);
  $('#tagChips').innerHTML = top
    .map(([t, n]) => `<button class="chip ${state.tags.has(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)} <span class="n">${n}</span></button>`)
    .join('') || '<span class="muted small">Sem palavras-chave</span>';

  const af = [];
  if (state.q) af.push(['q', `“${state.q}”`]);
  for (const f of state.formats) af.push(['format', f]);
  if (state.category) af.push(['category', state.category]);
  for (const t of state.tags) af.push(['tag', `#${t}`, t]);
  $('#filtersCount').textContent = af.length ? `· ${af.length} ativo${af.length > 1 ? 's' : ''}` : '· tocar para abrir';
  $('#activeFilters').innerHTML = af
    .map(([k, label, v]) => `<span class="af">${esc(label)}<button data-rm="${k}" data-v="${esc(v || label)}" aria-label="Remover">${icon('i-x')}</button></span>`)
    .join('');
}

// ---------- render ----------
function cardHTML(i) {
  const net = NET[i.network] || NET.web;
  if (i.status === 'queued' || i.status === 'processing') {
    return `<article class="card processing" data-id="${i.id}">
      <div class="media"><div class="shimmer"></div><span class="badge ${i.network}">${icon(net.icon)}</span></div>
      <div class="card-body"><p class="card-sum"><span class="pulse" style="display:inline-block;margin-right:8px"></span>${i.status === 'queued' ? 'Na fila' : 'Lendo e indexando'}…</p>
      <div class="skel" style="width:85%"></div><div class="skel" style="width:60%"></div></div></article>`;
  }
  if (i.status === 'error') {
    return `<article class="card error" data-id="${i.id}" tabindex="0">
      <div class="media ph"><span class="badge ${i.network}">${icon(net.icon)}</span><p>${esc(i.url)}</p></div>
      <div class="card-body"><h3 class="card-title">Não consegui ler esse link</h3><p class="err-msg">${esc(i.error || '')}</p>
      <div class="card-foot"><button class="link" data-retry="${i.id}">${'Tentar de novo'}</button><button class="link" data-del="${i.id}" style="margin-left:auto">Remover</button></div></div></article>`;
  }
  const media = i.media
    ? `<div class="media"><img loading="lazy" src="/media/${encodeURIComponent(i.media)}" alt="">`
    : `<div class="media ph"><p>${esc((i.caption || i.summary || '').slice(0, 240))}</p>`;
  return `<article class="card" data-id="${i.id}" tabindex="0" role="button" aria-label="${esc(i.title)}">
    ${media}
      <span class="badge ${i.network}" title="${net.label}">${icon(net.icon)}</span>
      ${i.format ? `<span class="fmt">${esc(i.format)}</span>` : ''}
      ${i.duration ? `<span class="dur">${fmtDur(i.duration)}</span>` : ''}
    </div>
    <div class="card-body">
      <h3 class="card-title">${esc(i.title || 'Sem título')}</h3>
      <p class="card-sum">${esc(i.summary || '')}</p>
      <div class="card-foot">
        <span class="author">${esc(i.author || net.label)}</span>
        ${i.category ? `<span class="cat"><span class="dot" style="background:${CAT_COLORS[i.category] || '#8d8c99'}"></span>${esc(i.category)}</span>` : ''}
      </div>
    </div>
  </article>`;
}

let lastGridKey = '';
function render() {
  const list = filtered();
  const ready = state.items.filter((i) => i.status === 'ready');
  const nets = new Set(ready.map((i) => i.network));
  const pending = state.items.filter((i) => i.status === 'queued' || i.status === 'processing');

  $('#stats').innerHTML = `<span><span class="dot"></span>${ready.length} ${ready.length === 1 ? 'conteúdo' : 'conteúdos'}</span>
    <span><span class="dot" style="background:var(--text-2)"></span>${nets.size} ${nets.size === 1 ? 'rede' : 'redes'}</span>
    ${state.q || state.formats.size || state.category || state.tags.size || state.network !== 'all' ? `<span><span class="dot" style="background:var(--ok)"></span>${list.length} no filtro</span>` : ''}`;

  $$('#networkSeg button').forEach((b) => b.classList.toggle('active', b.dataset.network === state.network));
  $$('.dock [data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  $('#sortLabel').textContent = state.sort === 'new' ? 'Recentes' : 'Antigos';
  renderFilters();

  const grid = $('#grid');
  grid.classList.toggle('list', state.view === 'list');
  const key = state.view + '|' + list.map((i) => `${i.id}:${i.status}:${i.updated_at}`).join(',');
  if (key !== lastGridKey) { grid.innerHTML = list.map(cardHTML).join(''); lastGridKey = key; }
  $('#empty').hidden = list.length > 0;
  if (!list.length && state.items.length) {
    $('#empty h2').textContent = 'Nada encontrado';
    $('#empty p').innerHTML = 'Nenhum conteúdo bate com esses filtros. <button class="link" id="emptyClear">Limpar filtros</button>';
  } else if (!state.items.length) {
    $('#empty h2').textContent = 'Nada por aqui ainda';
    $('#empty p').innerHTML = 'Cole um link do Instagram, YouTube ou LinkedIn em qualquer lugar da tela (⌘V) ou clique em <b>Adicionar</b>.';
  }

  $('#queuePanel').hidden = !pending.length;
  $('#queueCount').textContent = pending.length;
  $('#queueList').innerHTML = pending
    .map((i) => `<div class="q-item"><span class="pulse"></span>${icon(NET[i.network]?.icon || 'i-web')}<span class="u">${esc(i.url.replace(/^https?:\/\/(www\.)?/, ''))}</span></div>`)
    .join('');

  if (state.openId) {
    const it = state.items.find((i) => i.id === state.openId);
    if (it && it.status === 'ready' && $('#detail').dataset.ver !== it.updated_at) renderDetail(it);
  }
}

// ---------- detalhe ----------
function embedUrl(i) {
  if (i.network === 'youtube') {
    const id = i.canonical.split(':')[1];
    return `https://www.youtube.com/embed/${id}?autoplay=1&rel=0`;
  }
  if (i.network === 'instagram') {
    const code = i.canonical.split(':')[1];
    return `https://www.instagram.com/${i.format === 'Reel' ? 'reel' : 'p'}/${code}/embed/`;
  }
  return null;
}

function renderDetail(i) {
  const net = NET[i.network] || NET.web;
  const hasCaption = Boolean(i.caption && i.caption.trim());
  const tabs = [];
  if (hasCaption) tabs.push(['caption', i.network === 'linkedin' ? 'Texto do post' : 'Legenda']);
  if (i.explanation) tabs.push(['ai', i.network === 'youtube' ? 'Do que se trata' : 'Resumo da IA']);
  let tab = state.detailTab && tabs.find(([k]) => k === state.detailTab) ? state.detailTab : tabs[0]?.[0];
  const body =
    tab === 'caption' ? `<div class="prose caption">${esc(i.caption)}</div>`
    : tab === 'ai' ? `<div class="prose">${md(i.explanation)}</div>`
    : `<p class="muted">Sem texto para exibir.</p>`;

  const media = i.media
    ? `<div class="d-media"><div class="blur" style="background-image:url('/media/${encodeURIComponent(i.media)}')"></div>
        <img src="/media/${encodeURIComponent(i.media)}" alt="">
        ${embedUrl(i) && (i.network === 'youtube' || ['Reel', 'Vídeo'].includes(i.format)) ? `<button class="play" id="playBtn" aria-label="Assistir aqui">${icon('i-play')}</button>` : ''}</div>`
    : `<div class="d-media ph">${icon(net.icon)}</div>`;

  const idx = filtered().findIndex((x) => x.id === i.id);
  const el = $('#detail');
  el.dataset.ver = i.updated_at;
  el.innerHTML = `${media}
    <div class="d-body">
      <div class="d-top">
        <div class="d-meta">
          <span class="net ${i.network}">${icon(net.icon)}${net.label}</span>
          ${i.format ? `<span>${esc(i.format)}</span>` : ''}
          ${i.duration ? `<span>· ${fmtDur(i.duration)}</span>` : ''}
          ${i.category ? `<span>· <span class="dot" style="background:${CAT_COLORS[i.category] || '#8d8c99'}"></span> ${esc(i.category)}</span>` : ''}
        </div>
        <button class="icon-btn" data-nav="-1" title="Anterior (←)" ${idx <= 0 ? 'disabled style="opacity:.3"' : ''}>${icon('i-left')}</button>
        <button class="icon-btn" data-nav="1" title="Próximo (→)" ${idx < 0 || idx >= filtered().length - 1 ? 'disabled style="opacity:.3"' : ''}>${icon('i-right')}</button>
        <button class="icon-btn" data-close title="Fechar (Esc)">${icon('i-x')}</button>
      </div>
      <div class="d-scroll">
        <h2 class="d-title">${esc(i.title || '')}</h2>
        ${i.summary ? `<p class="d-sub">${esc(i.summary)}</p>` : ''}
        <div class="d-author">${i.author ? `<b>${esc(i.author)}</b>` : ''}${i.author_handle && i.author_handle !== i.author ? `<span>@${esc(i.author_handle.replace(/^@/, ''))}</span>` : ''}
          ${i.published_at ? `<span>· publicado ${fmtDate(i.published_at)}</span>` : ''}<span>· salvo ${fmtDate(i.created_at)}</span></div>
        ${i.tags?.length ? `<div class="d-tags">${i.tags.map((t) => `<button class="chip" data-tag-go="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
        ${i.error ? `<p class="small warn">${esc(i.error)}</p>` : ''}
        ${tabs.length > 1 ? `<div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>` : tabs.length ? `<div class="d-section-label">${tabs[0][1]}</div>` : ''}
        ${body}
        <div class="d-section-label">Minha nota</div>
        <textarea class="note" id="noteInput" placeholder="Por que salvei isso, como quero usar…">${esc(i.note || '')}</textarea>
      </div>
      <div class="d-actions">
        <a class="btn" href="${esc(i.url)}" target="_blank" rel="noopener">${icon('i-ext')}Abrir original</a>
        <button class="btn" data-copy>${icon('i-copy')}Copiar link</button>
        <span class="spacer"></span>
        <button class="btn" data-retry="${i.id}" title="Reprocessar">${icon('i-refresh')}Reprocessar</button>
        <button class="btn danger" data-del="${i.id}" title="Excluir">${icon('i-trash')}</button>
      </div>
    </div>`;
}

function openDetail(id) {
  const it = state.items.find((i) => i.id === id);
  if (!it || it.status !== 'ready') return;
  state.openId = id;
  state.detailTab = null;
  renderDetail(it);
  $('#detailModal').hidden = false;
}
function closeModals() {
  $('#detailModal').hidden = true;
  $('#addModal').hidden = true;
  $('#detail').innerHTML = '';
  state.openId = null;
}
function navDetail(step) {
  const list = filtered().filter((i) => i.status === 'ready');
  const idx = list.findIndex((i) => i.id === state.openId);
  const next = list[idx + step];
  if (next) openDetail(next.id);
}

// ---------- eventos ----------
$('#networkSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-network]');
  if (!b) return;
  state.network = b.dataset.network;
  render();
});

let searchT;
$('#search').addEventListener('input', (e) => {
  clearTimeout(searchT);
  searchT = setTimeout(() => { state.q = e.target.value.trim(); render(); }, 120);
});

$('#filters').addEventListener('click', (e) => {
  const f = e.target.closest('[data-format]');
  const c = e.target.closest('[data-category]');
  const t = e.target.closest('[data-tag]');
  if (f) { const v = f.dataset.format; state.formats.has(v) ? state.formats.delete(v) : state.formats.add(v); }
  else if (c) state.category = state.category === c.dataset.category ? null : c.dataset.category;
  else if (t) { const v = t.dataset.tag; state.tags.has(v) ? state.tags.delete(v) : state.tags.add(v); }
  else if (e.target.closest('#clearFilters')) clearFilters();
  else if (e.target.closest('#filtersToggle')) return $('#filters').classList.toggle('open');
  else return;
  render();
});

function clearFilters() {
  state.formats.clear(); state.tags.clear(); state.category = null; state.q = ''; state.network = 'all';
  $('#search').value = '';
}

$('#activeFilters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rm]');
  if (!b) return;
  const { rm, v } = b.dataset;
  if (rm === 'q') { state.q = ''; $('#search').value = ''; }
  if (rm === 'format') state.formats.delete(v);
  if (rm === 'category') state.category = null;
  if (rm === 'tag') state.tags.delete(v);
  render();
});

async function retry(id) {
  await api(`/api/items/${id}/reprocess`, { method: 'POST' });
  if (state.openId === id) closeModals();
  load();
}
async function del(id) {
  const it = state.items.find((i) => i.id === Number(id));
  if (!confirm(`Excluir "${it?.title || it?.url}" da biblioteca?`)) return;
  await api(`/api/items/${id}`, { method: 'DELETE' });
  if (state.openId === Number(id)) closeModals();
  toast('Removido da biblioteca');
  load();
}

document.addEventListener('click', (e) => {
  const r = e.target.closest('[data-retry]');
  if (r) { e.stopPropagation(); return retry(Number(r.dataset.retry)); }
  const d = e.target.closest('[data-del]');
  if (d) { e.stopPropagation(); return del(d.dataset.del); }
  if (e.target.closest('#emptyClear')) { clearFilters(); return render(); }
  const card = e.target.closest('#grid .card');
  if (card) return openDetail(Number(card.dataset.id));
});

$('#grid').addEventListener('keydown', (e) => {
  const card = e.target.closest('.card');
  if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetail(Number(card.dataset.id)); }
});

$('#detailModal').addEventListener('click', async (e) => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) return closeModals();
  const nav = e.target.closest('[data-nav]');
  if (nav) return navDetail(Number(nav.dataset.nav));
  const tab = e.target.closest('[data-tab]');
  if (tab) { state.detailTab = tab.dataset.tab; return renderDetail(state.items.find((i) => i.id === state.openId)); }
  const tg = e.target.closest('[data-tag-go]');
  if (tg) { state.tags = new Set([tg.dataset.tagGo]); closeModals(); return render(); }
  if (e.target.closest('[data-copy]')) {
    const it = state.items.find((i) => i.id === state.openId);
    try { await navigator.clipboard.writeText(it.url); toast('Link copiado'); } catch { toast('Não consegui copiar'); }
  }
  if (e.target.closest('#playBtn')) {
    const it = state.items.find((i) => i.id === state.openId);
    const box = $('.d-media', $('#detail'));
    box.innerHTML = `<iframe src="${embedUrl(it)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  }
});

let noteT;
$('#detailModal').addEventListener('input', (e) => {
  if (e.target.id !== 'noteInput') return;
  const id = state.openId;
  const note = e.target.value;
  clearTimeout(noteT);
  noteT = setTimeout(async () => {
    const it = await api(`/api/items/${id}`, { method: 'PATCH', body: { note } });
    const idx = state.items.findIndex((i) => i.id === id);
    if (idx >= 0) state.items[idx] = it;
    $('#detail').dataset.ver = it.updated_at;
  }, 500);
});

function openAdd(prefill = '') {
  $('#addModal').hidden = false;
  const ta = $('#addInput');
  ta.value = prefill;
  setTimeout(() => ta.focus(), 30);
}
$('#addBtn').addEventListener('click', () => openAdd());
$('#dockAdd').addEventListener('click', () => openAdd());
$('#addModal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) closeModals();
});
async function submitAdd() {
  const btn = $('#addSubmit');
  btn.disabled = true;
  await addUrls($('#addInput').value);
  btn.disabled = false;
  closeModals();
}
$('#addSubmit').addEventListener('click', submitAdd);
$('#addInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submitAdd(); });

$$('.dock [data-view]').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.view; store.set('cl.view', state.view); render(); }));
$('#sortBtn').addEventListener('click', () => { state.sort = state.sort === 'new' ? 'old' : 'new'; store.set('cl.sort', state.sort); render(); });

const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('#detailModal').hidden || !$('#addModal').hidden) return closeModals();
    if (document.activeElement === $('#search')) { $('#search').blur(); }
    return;
  }
  if (!$('#detailModal').hidden && !typing()) {
    if (e.key === 'ArrowRight') return navDetail(1);
    if (e.key === 'ArrowLeft') return navDetail(-1);
  }
  if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openAdd(); }
});

document.addEventListener('paste', (e) => {
  if (typing()) return;
  const text = e.clipboardData?.getData('text') || '';
  if (/https?:\/\//.test(text)) { e.preventDefault(); addUrls(text); }
});

// ---------- relógio ----------
function tick() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  $('#clock').innerHTML = `${p(d.getHours())}:${p(d.getMinutes())}<span class="s">:${p(d.getSeconds())}</span>`;
}
tick();
setInterval(tick, 1000);

load();
