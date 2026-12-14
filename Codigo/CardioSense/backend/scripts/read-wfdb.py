"""Lê somente os dois primeiros segundos do primeiro canal de um par WFDB local validado.

Também informa a duração total do registro, para a interface deixar claro que a análise
não cobre o ECG completo."""
import json
import sys
import warnings
from fractions import Fraction
import numpy as np
import wfdb
from scipy.signal import resample_poly

record = sys.argv[1]
header = wfdb.rdheader(record)
fs = float(header.fs)
if not 50 <= fs <= 2000:
    raise ValueError('Frequência inválida.')
# wfdb 6 marca rdrecord como obsoleto (read_record tem outra assinatura); requirements limita wfdb<7.
with warnings.catch_warnings():
    warnings.simplefilter('ignore', DeprecationWarning)
    signal = wfdb.rdrecord(record, channels=[0], sampto=int(fs * 2)).p_signal[:, 0]
if len(signal) < int(fs * 2) or not np.isfinite(signal).all():
    raise ValueError('Registro sem dois segundos válidos.')
ratio = Fraction(250 / fs).limit_denominator(10000)
samples = resample_poly(signal, ratio.numerator, ratio.denominator)[:500]
if len(samples) != 500 or np.std(samples) < 1e-9:
    raise ValueError('Trecho insuficiente ou constante.')
samples = (samples - np.mean(samples)) / np.std(samples)
total_seconds = float(header.sig_len) / fs if header.sig_len else None
print(json.dumps({'samples': samples.tolist(), 'fs_original': fs, 'lead': header.sig_name[0], 'total_seconds': total_seconds, 'window_seconds': 2}))
