"""Servico HTTP local de classificacao do CardioSense, sem framework externo.

Metodo padrao: atributos de ritmo e forma + regressao logistica (model/atributos_logistica.npz).
CARDIOSENSE_METODO=dtw volta ao KNN-DTW antigo.
"""

from __future__ import annotations

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

METODO = os.getenv("CARDIOSENSE_METODO", "atributos").strip().lower()
PORT = int(os.getenv("CLASSIFIER_PORT", "8000"))
HOST = os.getenv("CLASSIFIER_HOST", "127.0.0.1")
if METODO == "dtw":
    from dtw_model import DtwKnnModel

    MODEL_PATH = Path(os.getenv("CARDIOSENSE_MODEL", Path(__file__).parent / "model" / "knn_dtw_prototypes.npz"))
    model = DtwKnnModel(MODEL_PATH)
    DESCRICAO = {"prototypes": len(model.y)}
else:
    from atributos_model import AtributosModel

    MODEL_PATH = Path(os.getenv("CARDIOSENSE_MODEL", Path(__file__).parent / "model" / "atributos_logistica.npz"))
    model = AtributosModel(MODEL_PATH)
    DESCRICAO = {"method": "atributos + regressao logistica"}


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"ok": True, "model": str(MODEL_PATH), **DESCRICAO})
        else:
            self.send_json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/classify":
            return self.send_json(404, {"error": "not found"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(size))
            result = model.predict(payload["samples"], payload["fs_hz"])
            self.send_json(200, result)
        except Exception as error:
            self.send_json(400, {"error": str(error)})

    def log_message(self, fmt, *args):
        print(f"[classifier] {fmt % args}")


if __name__ == "__main__":
    print(f"Classificador CardioSense: http://127.0.0.1:{PORT}")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
