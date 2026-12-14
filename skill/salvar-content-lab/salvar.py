#!/usr/bin/env python3
"""Salva links no Content Lab e espera a indexação terminar.

Uso:
  python3 salvar.py URL [URL ...]          salva e acompanha até ficar pronto
  python3 salvar.py --status               lista o que está na fila ou com erro
  python3 salvar.py --retry ID [ID ...]    reprocessa itens que falharam

Garante o servidor no ar antes (se estiver desligado, sobe o Content Lab em
segundo plano). Imprime um JSON por item no fim, sem passar legenda nem
transcrição pelo output.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request

BASE = os.environ.get("CONTENT_LAB_URL", "http://localhost:5190")
# A skill vive em <repo>/skill/salvar-content-lab/ (instalada por symlink); o realpath acha o repo.
HERE = os.path.dirname(os.path.realpath(__file__))
REPO = os.environ.get("CONTENT_LAB_DIR") or os.path.abspath(os.path.join(HERE, "..", ".."))
TIMEOUT_S = 240


def req(method, url, body=None, timeout=10):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=timeout) as resp:
        return json.loads(resp.read() or b"{}")


def up():
    try:
        req("GET", BASE + "/api/meta", timeout=2)
        return True
    except Exception:
        return False


def ensure_server():
    if up():
        return "já estava no ar"
    if not os.path.exists(os.path.join(REPO, "server.js")):
        sys.exit(f"ERRO: server.js não encontrado em {REPO}. Defina CONTENT_LAB_DIR com a pasta do content-lab.")
    log = open(os.path.join(os.environ.get("TMPDIR", "/tmp"), "microapp-content-lab.log"), "a")
    env = {k: v for k, v in os.environ.items() if k != "PORT"}
    subprocess.Popen(["node", "--no-warnings", "server.js"], cwd=REPO, stdout=log, stderr=log,
                     stdin=subprocess.DEVNULL, env=env, start_new_session=True)
    for _ in range(40):
        time.sleep(0.25)
        if up():
            return "iniciado"
    sys.exit("ERRO: não consegui subir o Content Lab (log em $TMPDIR/microapp-content-lab.log)")


def summary(i):
    return {
        "id": i.get("id"), "status": i.get("status"), "rede": i.get("network"), "formato": i.get("format"),
        "titulo": i.get("title"), "autor": i.get("author"), "categoria": i.get("category"),
        "tags": i.get("tags"), "aviso": i.get("error"), "url": i.get("url"),
    }


def wait(ids):
    deadline = time.time() + TIMEOUT_S
    while True:
        items = {i["id"]: i for i in req("GET", BASE + "/api/items") if i["id"] in ids}
        pending = [i for i in items.values() if i["status"] in ("queued", "processing")]
        if not pending or time.time() > deadline:
            return [items[i] for i in ids if i in items]
        time.sleep(2)


def main(argv):
    if not argv:
        sys.exit(__doc__)
    print("servidor:", ensure_server(), file=sys.stderr)

    if argv[0] == "--status":
        items = [summary(i) for i in req("GET", BASE + "/api/items") if i["status"] != "ready"]
        total = len(req("GET", BASE + "/api/items"))
        print(json.dumps({"total_na_biblioteca": total, "pendentes_ou_erro": items}, ensure_ascii=False, indent=1))
        return

    if argv[0] == "--retry":
        ids = [int(x) for x in argv[1:]]
        for i in ids:
            req("POST", f"{BASE}/api/items/{i}/reprocess")
        print(json.dumps([summary(i) for i in wait(ids)], ensure_ascii=False, indent=1))
        return

    res = req("POST", BASE + "/api/items", {"urls": argv}, timeout=30)
    novos = [r["id"] for r in res if r.get("id") and not r.get("duplicate")]
    duplicados = [summary(r) for r in res if r.get("duplicate")]
    invalidos = [{"url": r.get("url"), "erro": r.get("error")} for r in res if r.get("status") == "invalid"]
    prontos = [summary(i) for i in wait(novos)] if novos else []
    out = {
        "salvos": prontos,
        "ja_estavam_na_biblioteca": duplicados,
        "invalidos": invalidos,
        "biblioteca": BASE,
    }
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1:])
