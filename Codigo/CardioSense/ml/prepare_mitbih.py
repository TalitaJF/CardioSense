"""Baixa e prepara batimentos reais da MIT-BIH para o CardioSense.

Uso educacional/pesquisa. Nao produz um dispositivo de diagnostico.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly
import wfdb


ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw_mitdb"
MODEL_DIR = ROOT / "model"
TARGET_FS = 250
WINDOW_SECONDS = 2
WINDOW_SIZE = TARGET_FS * WINDOW_SECONDS

# Separacao por paciente: nenhum registro aparece nos dois conjuntos.
TRAIN_RECORDS = ["100", "101", "106", "109", "200", "207"]
TEST_RECORDS = ["103", "119", "203", "208"]
NORMAL_SYMBOLS = {"N"}
ABNORMAL_SYMBOLS = {"L", "R", "A", "a", "J", "S", "V", "E", "F"}


def normalize(x: np.ndarray) -> np.ndarray:
    x = x.astype(np.float32)
    scale = np.std(x)
    return (x - np.mean(x)) / (scale if scale > 1e-6 else 1.0)


def extract_record(record_name: str, max_per_class: int, rng: np.random.Generator):
    print(f"Baixando/processando registro {record_name}...")
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    required = [f"{record_name}.hea", f"{record_name}.dat", f"{record_name}.atr"]
    missing = [name for name in required if not (RAW_DIR / name).exists()]
    if missing:
        for attempt in range(1, 5):
            try:
                wfdb.dl_files("mitdb", str(RAW_DIR), missing, keep_subdirs=False, overwrite=False)
                break
            except Exception as error:
                if attempt == 4:
                    raise
                print(f"  tentativa {attempt} falhou ({error}); repetindo em {attempt * 3}s")
                time.sleep(attempt * 3)
    local_record = str(RAW_DIR / record_name)
    record = wfdb.rdrecord(local_record, channels=[0])
    ann = wfdb.rdann(local_record, "atr")
    signal = record.p_signal[:, 0]
    fs = int(record.fs)
    half = fs * WINDOW_SECONDS // 2
    by_class = {0: [], 1: []}

    order = rng.permutation(len(ann.sample))
    for idx in order:
        symbol = ann.symbol[idx]
        if symbol in NORMAL_SYMBOLS:
            label = 0
        elif symbol in ABNORMAL_SYMBOLS:
            label = 1
        else:
            continue
        center = int(ann.sample[idx])
        start, stop = center - half, center + half
        if start < 0 or stop > len(signal) or len(by_class[label]) >= max_per_class:
            continue
        window = signal[start:stop]
        resampled = resample_poly(window, TARGET_FS, fs)
        if len(resampled) < WINDOW_SIZE:
            resampled = np.pad(resampled, (0, WINDOW_SIZE - len(resampled)), mode="edge")
        by_class[label].append(normalize(resampled[:WINDOW_SIZE]))
    return by_class


def build_split(records: list[str], max_per_record: int, rng: np.random.Generator):
    x, y, source = [], [], []
    for record_name in records:
        result = extract_record(record_name, max_per_record, rng)
        for label, windows in result.items():
            x.extend(windows)
            y.extend([label] * len(windows))
            source.extend([record_name] * len(windows))
    return np.asarray(x, dtype=np.float32), np.asarray(y, dtype=np.int8), np.asarray(source)


def balanced_subset(x, y, source, per_class, rng):
    selected = []
    for label in (0, 1):
        candidates = np.flatnonzero(y == label)
        rng.shuffle(candidates)
        selected.extend(candidates[: min(per_class, len(candidates))])
    selected = np.asarray(selected)
    rng.shuffle(selected)
    return x[selected], y[selected], source[selected]


def main():
    rng = np.random.default_rng(42)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    x_train, y_train, s_train = build_split(TRAIN_RECORDS, 100, rng)
    x_test, y_test, s_test = build_split(TEST_RECORDS, 80, rng)
    x_train, y_train, s_train = balanced_subset(x_train, y_train, s_train, 240, rng)
    x_test, y_test, s_test = balanced_subset(x_test, y_test, s_test, 100, rng)

    np.savez_compressed(
        DATA_DIR / "mitbih_binary_250hz.npz",
        x_train=x_train, y_train=y_train, source_train=s_train,
        x_test=x_test, y_test=y_test, source_test=s_test,
        fs_hz=TARGET_FS,
    )

    # Modelo KNN-DTW = referencias armazenadas. Limitar prototipos deixa a inferencia viavel.
    prototypes_x, prototypes_y, prototypes_source = balanced_subset(
        x_train, y_train, s_train, 40, rng
    )
    np.savez_compressed(
        MODEL_DIR / "knn_dtw_prototypes.npz",
        x=prototypes_x, y=prototypes_y, source=prototypes_source,
        fs_hz=TARGET_FS, window_size=WINDOW_SIZE,
    )

    metadata = {
        "dataset": "MIT-BIH Arrhythmia Database 1.0.0",
        "source": "https://physionet.org/content/mitdb/1.0.0/",
        "target_fs_hz": TARGET_FS,
        "window_seconds": WINDOW_SECONDS,
        "train_records": TRAIN_RECORDS,
        "test_records": TEST_RECORDS,
        "train_examples": int(len(y_train)),
        "test_examples": int(len(y_test)),
        "prototypes": int(len(prototypes_y)),
        "normal_symbols": sorted(NORMAL_SYMBOLS),
        "abnormal_symbols": sorted(ABNORMAL_SYMBOLS),
        "warning": "Uso educacional; nao validado para diagnostico.",
    }
    (MODEL_DIR / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
