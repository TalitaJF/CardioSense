from __future__ import annotations

from pathlib import Path
import numpy as np
from numba import njit
from scipy.signal import resample


@njit(cache=True)
def dtw_distance(a, b, radius):
    n, m = len(a), len(b)
    previous = np.full(m + 1, np.inf)
    previous[0] = 0.0
    for i in range(1, n + 1):
        current = np.full(m + 1, np.inf)
        for j in range(max(1, i - radius), min(m, i + radius) + 1):
            cost = (a[i - 1] - b[j - 1]) ** 2
            current[j] = cost + min(previous[j], current[j - 1], previous[j - 1])
        previous = current
    return np.sqrt(previous[m] / (n + m))


def normalize(x):
    x = np.asarray(x, dtype=np.float32)
    std = np.std(x)
    return (x - np.mean(x)) / (std if std > 1e-6 else 1.0)


class DtwKnnModel:
    def __init__(self, model_path: str | Path, k: int = 3):
        model = np.load(model_path)
        self.x = model["x"].astype(np.float32)
        self.y = model["y"].astype(np.int8)
        self.fs = int(model["fs_hz"])
        self.window_size = int(model["window_size"])
        self.k = k
        # Compila o Numba antes da primeira requisicao real.
        dtw_distance(self.x[0], self.x[0], self.window_size // 10)

    def predict(self, samples, fs_hz):
        samples = np.asarray(samples, dtype=np.float32)
        if len(samples) < 50:
            raise ValueError("janela precisa ter pelo menos 50 amostras")
        if int(fs_hz) != self.fs or len(samples) != self.window_size:
            samples = resample(samples, self.window_size).astype(np.float32)
        query = normalize(samples)
        radius = self.window_size // 10
        distances = np.asarray([dtw_distance(query, ref, radius) for ref in self.x])
        nearest = np.argsort(distances)[: self.k]
        votes = np.bincount(self.y[nearest], minlength=2)
        prediction = int(np.argmax(votes))
        confidence = float(votes[prediction] / self.k)
        per_class = {
            "normal": float(np.min(distances[self.y == 0])),
            "abnormal": float(np.min(distances[self.y == 1])),
        }
        return {
            "label": "normal" if prediction == 0 else "anormal",
            "class_id": prediction,
            "confidence": confidence,
            "nearest_distances": per_class,
            "k": self.k,
            "model": "KNN-DTW MIT-BIH",
        }
