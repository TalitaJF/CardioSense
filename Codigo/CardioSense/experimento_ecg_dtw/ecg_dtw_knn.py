"""Experimento didatico: classificacao de ECG sintetico com KNN + DTW.

Os sinais deste arquivo sao artificiais e nao servem para diagnostico medico.
"""

from __future__ import annotations

import csv
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np


SEED = 42
FS = 250
DURACAO_S = 2.0
CLASSES = {0: "normal", 1: "anormal"}
SAIDA = Path(__file__).resolve().parent / "resultados"


def gauss(t: np.ndarray, centro: float, largura: float, amplitude: float) -> np.ndarray:
    return amplitude * np.exp(-0.5 * ((t - centro) / largura) ** 2)


def batimento(t: np.ndarray, centro: float, anormal: bool = False) -> np.ndarray:
    """Modelo simples P-QRS-T; anormal simula um QRS largo/invertido (tipo PVC)."""
    if not anormal:
        return (
            gauss(t, centro - 0.18, 0.035, 0.12)
            + gauss(t, centro - 0.035, 0.012, -0.16)
            + gauss(t, centro, 0.014, 1.00)
            + gauss(t, centro + 0.035, 0.014, -0.24)
            + gauss(t, centro + 0.24, 0.070, 0.30)
        )
    return (
        gauss(t, centro - 0.16, 0.040, 0.06)
        + gauss(t, centro - 0.045, 0.030, 0.25)
        + gauss(t, centro + 0.015, 0.055, -0.90)
        + gauss(t, centro + 0.105, 0.040, 0.38)
        + gauss(t, centro + 0.31, 0.090, -0.18)
    )


def gerar_ecg(rng: np.random.Generator, classe: int) -> np.ndarray:
    t = np.arange(0, DURACAO_S, 1 / FS)
    frequencia = rng.uniform(62, 82)
    intervalo = 60.0 / frequencia
    centros = np.arange(rng.uniform(0.28, 0.48), DURACAO_S + intervalo, intervalo)

    sinal = np.zeros_like(t)
    for i, centro in enumerate(centros):
        jitter = rng.normal(0, 0.010 if classe == 0 else 0.025)
        # Na classe anormal, a alteracao de morfologia aparece repetidamente.
        # Isso evita que o DTW esconda um unico evento curto ao deformar o tempo.
        sinal += batimento(t, centro + jitter, anormal=(classe == 1))

    # Deriva de linha de base, ruido do sensor e pequena variacao de ganho.
    sinal += rng.uniform(0.015, 0.045) * np.sin(2 * np.pi * rng.uniform(0.20, 0.35) * t)
    sinal += rng.normal(0, rng.uniform(0.012, 0.028), len(t))
    sinal *= rng.uniform(0.85, 1.15)
    return sinal


def normalizar(sinal: np.ndarray) -> np.ndarray:
    desvio = np.std(sinal)
    return (sinal - np.mean(sinal)) / (desvio if desvio > 1e-12 else 1.0)


def dtw(a: np.ndarray, b: np.ndarray, janela: int) -> float:
    """DTW com banda de Sakoe-Chiba e memoria O(n)."""
    n, m = len(a), len(b)
    janela = max(janela, abs(n - m))
    anterior = np.full(m + 1, np.inf)
    anterior[0] = 0.0
    for i in range(1, n + 1):
        atual = np.full(m + 1, np.inf)
        inicio, fim = max(1, i - janela), min(m, i + janela)
        for j in range(inicio, fim + 1):
            custo = (a[i - 1] - b[j - 1]) ** 2
            atual[j] = custo + min(anterior[j], atual[j - 1], anterior[j - 1])
        anterior = atual
    return float(np.sqrt(anterior[m] / (n + m)))


def prever_knn(serie: np.ndarray, x_treino: np.ndarray, y_treino: np.ndarray, k: int = 3) -> tuple[int, list]:
    janela = int(0.10 * len(serie))
    distancias = [(dtw(serie, ref, janela), int(rotulo), i) for i, (ref, rotulo) in enumerate(zip(x_treino, y_treino))]
    vizinhos = sorted(distancias)[:k]
    votos = np.bincount([v[1] for v in vizinhos], minlength=2)
    return int(np.argmax(votos)), vizinhos


def matriz_confusao(y_real: np.ndarray, y_pred: np.ndarray) -> np.ndarray:
    matriz = np.zeros((2, 2), dtype=int)
    for real, previsto in zip(y_real, y_pred):
        matriz[int(real), int(previsto)] += 1
    return matriz


def plotar_exemplos(t: np.ndarray, x: np.ndarray, y: np.ndarray) -> None:
    fig, eixos = plt.subplots(2, 2, figsize=(12, 6), sharex=True, sharey=True)
    for classe, linha in [(0, 0), (1, 1)]:
        indices = np.flatnonzero(y == classe)[:2]
        for coluna, indice in enumerate(indices):
            eixos[linha, coluna].plot(t, x[indice], color="#1677ff" if classe == 0 else "#e5484d")
            eixos[linha, coluna].set_title(f"ECG {CLASSES[classe]} - exemplo {coluna + 1}")
            eixos[linha, coluna].grid(alpha=0.25)
    for ax in eixos[-1]:
        ax.set_xlabel("Tempo (s)")
    for ax in eixos[:, 0]:
        ax.set_ylabel("Amplitude normalizada")
    fig.tight_layout()
    fig.savefig(SAIDA / "ecgs_sinteticos.png", dpi=160)
    plt.close(fig)


def plotar_classificacao(t: np.ndarray, x: np.ndarray, y_real: np.ndarray, y_pred: np.ndarray) -> None:
    fig, eixos = plt.subplots(2, 3, figsize=(14, 7), sharex=True, sharey=True)
    mostrar = np.r_[np.flatnonzero(y_real == 0)[:3], np.flatnonzero(y_real == 1)[:3]]
    for ax, indice in zip(eixos.flat, mostrar):
        serie, real, previsto = x[indice], y_real[indice], y_pred[indice]
        acertou = real == previsto
        ax.plot(t, serie, color="#18864b" if acertou else "#d13438")
        ax.set_title(f"Real: {CLASSES[int(real)]} | KNN-DTW: {CLASSES[int(previsto)]}")
        ax.text(0.02, 0.90, "ACERTO" if acertou else "ERRO", transform=ax.transAxes, fontweight="bold")
        ax.grid(alpha=0.25)
    fig.suptitle("Classificacao dos ECGs de teste")
    fig.tight_layout()
    fig.savefig(SAIDA / "classificacoes.png", dpi=160)
    plt.close(fig)


def main() -> None:
    rng = np.random.default_rng(SEED)
    # 16 sinais por classe: 10 para treino e 6 para teste.
    sinais, rotulos = [], []
    for classe in (0, 1):
        for _ in range(16):
            sinais.append(normalizar(gerar_ecg(rng, classe)))
            rotulos.append(classe)
    sinais, rotulos = np.asarray(sinais), np.asarray(rotulos)

    treino_idx = np.r_[0:10, 16:26]
    teste_idx = np.r_[10:16, 26:32]
    x_treino, y_treino = sinais[treino_idx], rotulos[treino_idx]
    x_teste, y_teste = sinais[teste_idx], rotulos[teste_idx]

    previsoes, detalhes = [], []
    for i, serie in enumerate(x_teste):
        previsto, vizinhos = prever_knn(serie, x_treino, y_treino, k=3)
        previsoes.append(previsto)
        detalhes.append((i, int(y_teste[i]), previsto, vizinhos[0][0]))
    y_pred = np.asarray(previsoes)
    acuracia = float(np.mean(y_pred == y_teste))
    confusao = matriz_confusao(y_teste, y_pred)

    SAIDA.mkdir(exist_ok=True)
    with (SAIDA / "previsoes.csv").open("w", newline="", encoding="utf-8") as arquivo:
        escritor = csv.writer(arquivo)
        escritor.writerow(["amostra", "classe_real", "classe_prevista", "distancia_vizinho_mais_proximo"])
        for i, real, previsto, distancia in detalhes:
            escritor.writerow([i, CLASSES[real], CLASSES[previsto], f"{distancia:.6f}"])

    t = np.arange(sinais.shape[1]) / FS
    plotar_exemplos(t, sinais, rotulos)
    plotar_classificacao(t, x_teste, y_teste, y_pred)

    print("\n=== KNN (k=3) + DTW em ECGs sinteticos ===")
    print(f"Treino: {len(x_treino)} | Teste: {len(x_teste)} | Amostras/sinal: {sinais.shape[1]}")
    print(f"Acuracia: {acuracia:.1%}")
    print("Matriz de confusao [linhas=real, colunas=previsto]:")
    print(confusao)
    print(f"Resultados salvos em: {SAIDA}")


if __name__ == "__main__":
    main()
