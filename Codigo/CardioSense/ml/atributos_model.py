"""Classificador CardioSense por atributos de ritmo e forma do batimento + regressão logística.

Método escolhido em docs/AVALIACAO_CLASSIFICADOR.md (validação deixando um registro de fora).
A janela é padronizada (média 0, desvio 1) antes de extrair os atributos, para que o
resultado não dependa da escala do aparelho (mV na MIT-BIH, unidades do ADC no AD8232).
Uso experimental e acadêmico: não é um diagnóstico.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from scipy.signal import butter, filtfilt, find_peaks, resample

FS = 250
JANELA = 500
_b, _a = butter(2, [0.5, 40], btype="band", fs=FS)

NOMES_ATRIBUTOS = [
    "RR anterior", "RR posterior", "RR anterior / mediana", "RR anterior / posterior",
    "irregularidade RR", "nº de batimentos", "semelhança com vizinhos", "amplitude relativa",
    "largura QRS", "amplitude central", "atividade média", "mínimo central", "máximo central",
]


def padronizar(x):
    x = np.asarray(x, dtype=float)
    sd = np.std(x)
    return (x - np.mean(x)) / (sd if sd > 1e-6 else 1.0)


def atributos(x):
    """13 atributos do batimento mais próximo do centro da janela de 2 s (500 amostras a 250 Hz)."""
    xf = filtfilt(_b, _a, padronizar(x))
    energia = np.abs(np.gradient(xf))
    picos, _ = find_peaks(energia, distance=int(0.25 * FS), height=np.percentile(energia, 90) * 0.5)
    c = JANELA // 2
    if len(picos) == 0:
        picos = np.array([c])
    i = int(np.argmin(np.abs(picos - c)))
    pc = picos[i]
    rr = np.diff(picos) / FS
    rr_ant = (pc - picos[i - 1]) / FS if i > 0 else np.nan
    rr_pos = (picos[i + 1] - pc) / FS if i + 1 < len(picos) else np.nan
    rr_med = np.median(rr) if len(rr) else np.nan
    w = int(0.12 * FS)

    def seg(p):
        return xf[p - w:p + w] if p - w >= 0 and p + w <= len(xf) else None

    central = seg(pc)
    outros = [s for j, p in enumerate(picos) if j != i and (s := seg(p)) is not None]
    corr = np.nanmax([np.corrcoef(central, o)[0, 1] for o in outros]) if central is not None and outros else np.nan
    amp_rel = (np.ptp(central) / np.median([np.ptp(o) for o in outros])) if central is not None and outros else np.nan
    jan = energia[max(pc - w, 0):pc + w]
    largura = (jan > 0.3 * jan.max()).sum() / FS if len(jan) else np.nan
    return [
        rr_ant, rr_pos, rr_ant / rr_med if rr_med else np.nan, rr_ant / rr_pos if rr_pos else np.nan,
        np.std(rr) / np.mean(rr) if len(rr) > 1 else np.nan, len(picos), corr, amp_rel, largura,
        np.ptp(xf[c - 25:c + 25]), np.mean(np.abs(np.diff(xf))), xf[c - 50:c + 50].min(), xf[c - 50:c + 50].max(),
    ]


class Logistica:
    """Regressão logística com padronização e regularização L2 (só NumPy)."""

    def __init__(self, l2=1.0, passos=3000, taxa=0.1):
        self.l2, self.passos, self.taxa = l2, passos, taxa

    def fit(self, X, y):
        self.mu, self.sd = X.mean(0), X.std(0) + 1e-9
        Z = (X - self.mu) / self.sd
        n, m = Z.shape
        self.w = np.zeros(m)
        self.b = 0.0
        for _ in range(self.passos):
            g = 1 / (1 + np.exp(-(Z @ self.w + self.b))) - y
            self.w -= self.taxa * (Z.T @ g / n + self.l2 * self.w / n)
            self.b -= self.taxa * g.mean()
        return self

    def prob(self, X):
        return 1 / (1 + np.exp(-(((X - self.mu) / self.sd) @ self.w + self.b)))


class AtributosModel:
    """Modelo treinado salvo em model/atributos_logistica.npz (gerado por treinar_atributos.py)."""

    def __init__(self, model_path: str | Path):
        m = np.load(model_path)
        self.mu, self.sd, self.w, self.b, self.mediana = m["mu"], m["sd"], m["w"], float(m["b"]), m["mediana"]

    def prob_anormal(self, samples, fs_hz):
        samples = np.asarray(samples, dtype=float)
        if len(samples) < 50:
            raise ValueError("janela precisa ter pelo menos 50 amostras")
        if int(fs_hz) != FS or len(samples) != JANELA:
            samples = resample(samples, JANELA)
        a = np.asarray(atributos(samples), dtype=float)
        a = np.where(np.isnan(a), self.mediana, a)
        return float(1 / (1 + np.exp(-(((a - self.mu) / self.sd) @ self.w + self.b))))

    def predict(self, samples, fs_hz):
        p = self.prob_anormal(samples, fs_hz)
        anormal = p > 0.5
        return {
            "label": "anormal" if anormal else "normal",
            "class_id": int(anormal),
            "confidence": round(p if anormal else 1 - p, 3),
            "prob_anormal": round(p, 3),
            "model": "Atributos de ritmo e forma + regressão logística (MIT-BIH)",
        }
