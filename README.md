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

### Indexação automática pela sua assinatura (padrão)

Se o [Claude Code](https://claude.com/claude-code) estiver instalado e logado na sua conta, o app usa o comando `claude -p` para indexar cada link (título, resumo, explicação, categoria e tags). Consome a sua assinatura Claude, **sem chave de API e sem custo por uso**. Não precisa configurar nada: rode `claude` uma vez no terminal para entrar na conta e suba o app.

O app chama o Claude Code sem ferramentas, sem plugins e fora de qualquer projeto, só para classificar o texto do link.

### Skill no Claude Code

```bash
npm run install-skill
```

Reinicie o Claude Code. Depois é só mandar links no chat: "salva isso no content lab: https://...". O Claude sobe o servidor se precisar, envia os links, espera a extração e responde com o resumo do que entrou.

### Chave de API (opcional)

Se preferir pagar por uso em vez de usar a assinatura, defina uma chave antes de subir. Ela tem prioridade sobre o Claude Code:

```bash
export ANTHROPIC_API_KEY=sk-ant-...     # API da Anthropic
# ou
export OPENROUTER_API_KEY=sk-or-...     # OpenRouter
npm start
```

## Configuração

| Variável | Padrão | Para quê |
|---|---|---|
| `CONTENT_LAB_PORT` | `5190` | Porta do servidor |
| `CONTENT_LAB_AI` | automático | Força o provedor: `claude`, `anthropic`, `openrouter` ou `off` |
| `CONTENT_LAB_MODEL` | padrão do provedor | Modelo da indexação (opcional) |
| `CONTENT_LAB_DIR` | pasta do repo | Onde a skill procura o `server.js`, se você copiou a skill em vez de linkar |

## API local

`GET /api/items` · `POST /api/items {urls:[]}` · `GET /api/items/:id/context` · `POST /api/items/:id/reprocess` · `PATCH /api/items/:id` (nota, tags, categoria, título, resumo, explicação) · `DELETE /api/items/:id`

## Limitações

- Posts privados ou que exigem login não são extraídos (o app avisa).
- O LinkedIn e o Instagram mudam o HTML com frequência; se uma extração quebrar, o ajuste fica em `lib/extract.js`.
- Respeite os termos de uso de cada rede. Use para referência pessoal.

## Licença

MIT
