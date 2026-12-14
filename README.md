# Content Lab

Mural local para guardar links de posts e vídeos (Instagram, YouTube, LinkedIn e qualquer página). Você cola o link, o app extrai mídia, legenda ou transcrição e autor, e a IA gera título, resumo, explicação, categoria e tags para filtrar e buscar.

Tudo roda na sua máquina (`127.0.0.1`). Os dados ficam em `data/`, fora do git.

## Requisitos

- Node 22.5 ou mais novo (SQLite nativo, sem `npm install`)
- [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) no PATH (`brew install yt-dlp`), usado para YouTube e Instagram
- Python 3 (só para a skill do Claude Code)

## Instalar e rodar

```bash
git clone https://github.com/vzbaggio/content-lab.git
cd content-lab
npm start        # http://localhost:5190
```

`npm run dev` recarrega o servidor ao editar o código.

## Usar com o seu Claude

### 1. Skill no Claude Code (recomendado)

```bash
npm run install-skill
```

Reinicie o Claude Code. Depois é só mandar links no chat: "salva isso no content lab: https://...". O Claude sobe o servidor se precisar, envia os links, espera a extração e responde com o resumo do que entrou.

**Sem chave de API:** se o app não tiver chave de IA, o próprio Claude Code lê o conteúdo e preenche título, resumo, explicação, categoria e tags. Nada a configurar.

### 2. Indexação automática por API (opcional)

Se preferir que o app indexe sozinho, defina uma das chaves antes de subir:

```bash
export ANTHROPIC_API_KEY=sk-ant-...     # API da Anthropic
# ou
export OPENROUTER_API_KEY=sk-or-...     # OpenRouter
npm start
```

No macOS, a chave do OpenRouter também pode vir do Keychain (item `openrouter-api-key`).

## Configuração

| Variável | Padrão | Para quê |
|---|---|---|
| `CONTENT_LAB_PORT` | `5190` | Porta do servidor |
| `CONTENT_LAB_MODEL` | `claude-sonnet-5-5` (Anthropic) ou `anthropic/claude-sonnet-5.5` (OpenRouter) | Modelo da indexação |
| `CONTENT_LAB_DIR` | pasta do repo | Onde a skill procura o `server.js`, se você copiou a skill em vez de linkar |

## API local

`GET /api/items` · `POST /api/items {urls:[]}` · `GET /api/items/:id/context` · `POST /api/items/:id/reprocess` · `PATCH /api/items/:id` (nota, tags, categoria, título, resumo, explicação) · `DELETE /api/items/:id`

## Limitações

- Posts privados ou que exigem login não são extraídos (o app avisa).
- O LinkedIn e o Instagram mudam o HTML com frequência; se uma extração quebrar, o ajuste fica em `lib/extract.js`.
- Respeite os termos de uso de cada rede. Use para referência pessoal.

## Licença

MIT
