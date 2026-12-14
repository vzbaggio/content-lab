---
name: salvar-content-lab
description: >
  Salva links de posts e vídeos (Instagram, YouTube, LinkedIn ou qualquer página) no Content Lab, a
  biblioteca local de referências, e espera a extração e a indexação terminarem. Se o app estiver sem
  chave de IA, você mesmo indexa (título, resumo, explicação, categoria e tags). ATIVE quando o usuário
  mandar um ou vários links de post, reel ou vídeo e pedir para "salvar", "guardar", "jogar na
  biblioteca", "salvar no content lab" ou colar só links com "salva" / "guarda".
---

# Salvar no Content Lab

O Content Lab é um app local (Node + SQLite) que guarda links de posts. Ele extrai mídia, legenda,
transcrição e autor sozinho. Esta skill garante o servidor, envia os links e reporta o resultado.

## Passo a passo

1. **Juntar os links** da mensagem (com ou sem `?igsh=`, `?si=`: o app limpa). Não abra os links antes.

2. **Rodar o script** (sobe o servidor se estiver desligado e espera a indexação, até ~4 min):
   ```bash
   python3 <pasta desta skill>/salvar.py "URL1" "URL2"
   ```
   Sempre com aspas em cada URL. O repositório é achado pelo caminho real da skill; se a skill foi
   copiada (não linkada), defina `CONTENT_LAB_DIR=/caminho/do/content-lab`.

3. **Normalmente o app indexa sozinho** (pela assinatura do Claude Code ou por chave de API). Só se algum item voltar com aviso `Indexação parcial`, indexe você mesmo:
   - `GET http://localhost:5190/api/items/ID/context` devolve legenda e transcrição.
   - Escreva em pt-BR: `title` (até 70 caracteres, sem hashtags nem "comenta X"), `summary` (1 a 2 frases),
     `explanation` (80 a 250 palavras em markdown simples, só com o que está no material), `category`
     (Tutorial, Ferramenta, Case, Framework, Opinião, Notícia, Prompt, Inspiração, Humor ou Outro) e
     `tags` (4 a 8, minúsculas, incluindo ferramentas e marcas citadas).
   - Grave com `PATCH /api/items/ID` e corpo JSON com esses campos.

4. **Responder curto**: uma linha por item salvo (rede, título, autor, categoria), os que já estavam
   na biblioteca, e as falhas com o motivo. Feche com http://localhost:5190. Não cole legenda nem
   transcrição no chat.

5. Se o usuário disse **por que** está salvando, grave em `note` via `PATCH`.

## Quando algo falha
| Aviso | O que fazer |
|---|---|
| `pediu login` / `privado ou removido` | A rede não entregou o post sem login. Avisar; o usuário pode tentar outro link. |
| `Indexação parcial: ...` (erro de chave ou limite) | `python3 salvar.py --retry ID` ou indexar à mão (passo 3). |
| `status: processing` no fim | Vídeo longo; segue no servidor. Conferir com `--status`. |
| `invalidos` | Link sem post (perfil, feed). Pedir o link do post. |

Outros comandos: `--status` lista fila e erros; `--retry ID ...` reprocessa.
API: `POST /api/items {urls:[]}`, `GET /api/items`, `GET /api/items/:id/context`,
`POST /api/items/:id/reprocess`, `PATCH /api/items/:id`, `DELETE /api/items/:id` (só se o usuário pedir).
