// Enriquecimento com IA: título, resumo, explicação, categoria e tags em pt-BR.
// Provedor, nesta ordem (ou force com CONTENT_LAB_AI=claude|anthropic|openrouter|off):
//   1. ANTHROPIC_API_KEY   API da Anthropic (cobra por uso)
//   2. OPENROUTER_API_KEY  OpenRouter (cobra por uso)
//   3. Claude Code (`claude -p`) logado na conta da pessoa: usa a assinatura Claude, sem chave de API.
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export const CATEGORIES = [
  'Tutorial', 'Ferramenta', 'Case', 'Framework', 'Opinião', 'Notícia', 'Prompt', 'Inspiração', 'Humor', 'Outro',
];

function hasClaudeCli() {
  try { execFileSync('claude', ['--version'], { stdio: 'ignore', timeout: 10000 }); return true; } catch { return false; }
}

let cached;
function provider() {
  if (cached !== undefined) return cached;
  const model = process.env.CONTENT_LAB_MODEL;
  const force = (process.env.CONTENT_LAB_AI || '').toLowerCase();
  const anthropic = process.env.ANTHROPIC_API_KEY;
  const openrouter = process.env.OPENROUTER_API_KEY;
  if (force === 'off') cached = null;
  else if (force === 'claude' || (!force && !anthropic && !openrouter)) cached = hasClaudeCli() ? { name: 'claude', model } : null;
  else if ((force === 'anthropic' || !force) && anthropic) cached = { name: 'anthropic', key: anthropic, model: model || 'claude-sonnet-5-5' };
  else if (openrouter) cached = { name: 'openrouter', key: openrouter, model: model || 'anthropic/claude-sonnet-5.5' };
  else cached = null;
  return cached;
}

export const aiAvailable = () => Boolean(provider());

const SYSTEM = `Você indexa conteúdos salvos (posts de Instagram, LinkedIn e vídeos do YouTube) para uma biblioteca pessoal de referências de conteúdo.
Responda SOMENTE com um objeto JSON válido, sem texto antes ou depois, com estas chaves:
- "title": título descritivo em pt-BR, até 70 caracteres, que diga do que o conteúdo trata (não copie hashtags nem CTAs como "comenta X").
- "summary": 1 ou 2 frases em pt-BR (até 220 caracteres) dizendo o que a pessoa vai encontrar ali.
- "explanation": explicação em pt-BR, em markdown simples (parágrafos curtos e listas com "- "), de 80 a 250 palavras: o que é, os pontos principais/passos/ferramentas citadas e por que é útil. Para vídeos use a transcrição. Não invente o que não está no material.
- "category": exatamente uma de: ${CATEGORIES.join(', ')}.
- "tags": de 4 a 8 palavras-chave em minúsculas, em pt-BR quando fizer sentido, incluindo nomes de ferramentas/marcas citadas (ex.: "claude code", "n8n", "prospecção", "copywriting").
- "language": idioma original do conteúdo (ex.: "pt", "en", "es").`;

function parseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('IA não devolveu JSON');
  return JSON.parse(text.slice(start, end + 1));
}

function callClaudeCli(p, user) {
  return new Promise((resolve, reject) => {
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--disable-slash-commands',
      '--strict-mcp-config', '--setting-sources', '', '--system-prompt', SYSTEM];
    if (p.model) args.push('--model', p.model);
    // cwd neutro: o Claude Code não carrega CLAUDE.md nem configurações de nenhum projeto
    const child = spawn('claude', args, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill(), 180000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Claude Code indisponível: ${e.message}`)); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(`Claude Code: ${String(j.result || '').slice(0, 200)}`));
        resolve(j.result || '');
      } catch { reject(new Error(`Claude Code falhou: ${(err || out).slice(0, 200) || 'sem resposta'} (rode "claude" uma vez para entrar na sua conta)`)); }
    });
    child.stdin.end(user);
  });
}

async function callModel(p, payload) {
  const user = `Conteúdo para indexar:\n${JSON.stringify(payload, null, 1)}`;
  if (p.name === 'claude') return callClaudeCli(p, user);
  if (p.name === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': p.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: p.model, max_tokens: 1400, temperature: 0.3, system: SYSTEM, messages: [{ role: 'user', content: user }] }),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) throw new Error(`IA respondeu HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return data.content?.map((c) => c.text || '').join('') || '';
  }
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json', 'X-Title': 'Content Lab' },
    body: JSON.stringify({
      model: p.model, max_tokens: 1400, temperature: 0.3,
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`IA respondeu HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

export async function enrich({ network, format, url, extracted }) {
  const p = provider();
  if (!p) return null;
  const out = parseJson(await callModel(p, { rede: network, formato: format, link: url, ...extracted.context }));
  const strip = (s) => (typeof s === 'string' ? s.trim() : s);
  return {
    title: strip(out.title),
    summary: strip(out.summary),
    explanation: strip(out.explanation),
    category: CATEGORIES.includes(out.category) ? out.category : 'Outro',
    tags: [...new Set((out.tags || []).map((t) => String(t).toLowerCase().trim()).filter(Boolean))].slice(0, 8),
  };
}
