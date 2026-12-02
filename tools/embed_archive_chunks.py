# -*- coding: utf-8 -*-
"""
Batch-Embedding für public.document_chunks (BGE-M3 / 1024 Dimensionen)
Sportschützen Muhen -> Supabase (CT 117)

Nutzt lokales Ollama (http://127.0.0.1:11434) mit Modell 'bge-m3' und speichert
die 1024-dim Vektoren über public.batch_update_chunk_embeddings in Supabase.
"""
import os
import sys
import json
import time
import urllib.request
import urllib.error

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

SUPABASE_BASE = "https://supabase-muhen.danfamily.uk"
SUPABASE_REST = f"{SUPABASE_BASE}/rest/v1"
OLLAMA_BASE = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
MODEL_NAME = "bge-m3"
EXPECTED_DIM = 1024
EMBED_BATCH_SIZE = 16
PAGE_SIZE = 200


def http_json(url, method="GET", data=None, headers=None, timeout=120):
    payload = json.dumps(data, ensure_ascii=False).encode("utf-8") if data is not None else None
    req_headers = {"Content-Type": "application/json", "User-Agent": "SPS-Muhen-Embedder/1.0"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=payload, headers=req_headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


def ensure_ollama_model():
    print(f"Prüfe Ollama unter {OLLAMA_BASE} auf Modell '{MODEL_NAME}'...")
    tags = http_json(f"{OLLAMA_BASE}/api/tags", timeout=10)
    models = [m.get("name", "") for m in (tags or {}).get("models", [])]
    if any(m == MODEL_NAME or m.startswith(f"{MODEL_NAME}:") for m in models):
        print(f"OK: Modell '{MODEL_NAME}' ist bereits lokal installiert.")
        return

    print(f"Modell '{MODEL_NAME}' nicht gefunden – starte Download via Ollama pull...")
    payload = json.dumps({"name": MODEL_NAME, "stream": True}).encode("utf-8")
    req = urllib.request.Request(
        f"{OLLAMA_BASE}/api/pull",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    last_status = ""
    with urllib.request.urlopen(req, timeout=900) as resp:
        for line in resp:
            txt = line.decode("utf-8", errors="replace").strip()
            if not txt:
                continue
            try:
                ev = json.loads(txt)
                st = ev.get("status", "")
                if ev.get("error"):
                    raise RuntimeError(f"Ollama pull Fehler: {ev['error']}")
                if st and st != last_status:
                    print(f"  [Ollama] {st}")
                    last_status = st
            except json.JSONDecodeError:
                pass
    print(f"OK: Modell '{MODEL_NAME}' erfolgreich geladen.")


def format_chunk_text(row):
    doc_name = (row.get("document_name") or "Dokument").strip()
    p_date = row.get("protocol_date") or "unbekannt"
    cat = row.get("category") or "allgemein"
    content = (row.get("content") or "").strip()
    return f"Dokument: {doc_name}\nDatum: {p_date}\nKategorie: {cat}\n\n{content}"


def embed_texts(texts):
    res = http_json(
        f"{OLLAMA_BASE}/api/embed",
        method="POST",
        data={"model": MODEL_NAME, "input": texts},
        timeout=180,
    )
    vectors = (res or {}).get("embeddings") or []
    if len(vectors) != len(texts):
        raise RuntimeError(f"Unerwartete Embedding-Anzahl: {len(vectors)} statt {len(texts)}")
    for vec in vectors:
        if not isinstance(vec, list) or len(vec) != EXPECTED_DIM:
            raise RuntimeError(f"Falsche Vektor-Dimension: {len(vec) if isinstance(vec, list) else type(vec)} (erwartet {EXPECTED_DIM})")
    return vectors


def main():
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        print("FEHLER: Umgebungsvariable SUPABASE_SERVICE_ROLE_KEY ist nicht gesetzt!")
        sys.exit(1)

    ensure_ollama_model()

    sb_headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }

    total_updated = 0
    started = time.time()

    while True:
        rows = http_json(
            f"{SUPABASE_REST}/document_chunks?embedding=is.null&select=id,document_name,category,protocol_date,content&order=id.asc&limit={PAGE_SIZE}",
            headers=sb_headers,
            timeout=45,
        )
        if not rows:
            break

        for i in range(0, len(rows), EMBED_BATCH_SIZE):
            batch = rows[i:i + EMBED_BATCH_SIZE]
            inputs = [format_chunk_text(r) for r in batch]
            vectors = embed_texts(inputs)

            items = [
                {
                    "id": batch[j]["id"],
                    "embedding": "[" + ",".join(f"{float(x):.7f}" for x in vectors[j]) + "]"
                }
                for j in range(len(batch))
            ]

            updated = http_json(
                f"{SUPABASE_REST}/rpc/batch_update_chunk_embeddings",
                method="POST",
                data={"p_items": items},
                headers=sb_headers,
                timeout=60,
            )
            total_updated += int(updated or len(batch))

        elapsed = max(0.1, time.time() - started)
        rate = total_updated / elapsed
        print(f"Fortschritt: {total_updated} Chunks eingebettet ({rate:.1f} Chunks/s)")

    print(f"Fertig: Insgesamt {total_updated} Chunks in {time.time() - started:.1f} s mit '{MODEL_NAME}' ({EXPECTED_DIM}d) aktualisiert.")


if __name__ == "__main__":
    main()
