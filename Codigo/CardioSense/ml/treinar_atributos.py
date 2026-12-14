"""Treina o classificador por atributos e salva model/atributos_logistica.npz.

Uso: python treinar_atributos.py [pasta_do_gabarito]
Treina só com os registros de treino; os registros de teste (103, 119, 203, 208) e,
se informado, o gabarito servem apenas para relatar o desempenho.
"""

import sys
from pathlib import Path

import numpy as np

from atributos_model import AtributosModel, Logistica, NOMES_ATRIBUTOS, atributos

ML = Path(__file__).parent
d = np.load(ML / "data" / "mitbih_binary_250hz.npz")
Xtr, ytr, gtr = d["x_train"], d["y_train"].astype(int), d["source_train"]
Xte, yte, gte = d["x_test"], d["y_test"].astype(int), d["source_test"]

Ftr = np.array([atributos(x) for x in Xtr], float)
mediana = np.nanmedian(Ftr, axis=0)
Ftr = np.where(np.isnan(Ftr), mediana, Ftr)


def metricas(y, p):
    sens = ((y == 1) & (p == 1)).sum() / max((y == 1).sum(), 1)
    esp = ((y == 0) & (p == 0)).sum() / max((y == 0).sum(), 1)
    return f"acurácia {np.mean(p == y):.3f} | anormais detectados {sens:.2f} | normais reconhecidos {esp:.2f}"


# Validação deixando um registro de treino de fora.
p_cv = np.zeros_like(ytr)
for g in np.unique(gtr):
    te = gtr == g
    p_cv[te] = (Logistica(1.0).fit(Ftr[~te], ytr[~te]).prob(Ftr[te]) > 0.5).astype(int)
print("Validação (registro de fora):", metricas(ytr, p_cv))

modelo = Logistica(1.0).fit(Ftr, ytr)
destino = ML / "model" / "atributos_logistica.npz"
np.savez(destino, mu=modelo.mu, sd=modelo.sd, w=modelo.w, b=modelo.b, mediana=mediana,
         nomes=np.array(NOMES_ATRIBUTOS), fs_hz=250, window_size=500)
print("Modelo salvo em", destino)

m = AtributosModel(destino)
p_te = np.array([m.predict(x, 250)["class_id"] for x in Xte])
print("Teste (103, 119, 203, 208):", metricas(yte, p_te))
# Invariância de escala: a mesma janela em "unidades de ADC" deve dar o mesmo resultado.
p_esc = np.array([m.predict(2048 + 600 * x, 250)["class_id"] for x in Xte])
print("Mesmo teste em escala de ADC: resultados iguais em", int((p_esc == p_te).sum()), "de", len(p_te))

if len(sys.argv) > 1:
    gab = Path(sys.argv[1])
    acertos = 0
    for linha in (gab / "GABARITO.txt").read_text(encoding="utf8").splitlines():
        partes = [x.strip() for x in linha.split("|")]
        if len(partes) == 4 and partes[0].endswith(".csv"):
            real = 1 if partes[1] == "ANORMAL" else 0
            v = np.loadtxt(gab / partes[0], skiprows=1)
            acertos += m.predict(v, 250)["class_id"] == real
    print(f"Gabarito: {acertos}/20")
