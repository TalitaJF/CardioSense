"""Compara variações do classificador CardioSense.
Escolha por validação cruzada deixando um registro de fora (só registros de treino);
o conjunto de teste (registros 103, 119, 203, 208) é usado apenas no relatório final."""
import sys, json
import numpy as np
from pathlib import Path
from scipy.signal import butter, filtfilt, find_peaks
ML = Path(sys.argv[1]); sys.path.insert(0, str(ML))
from dtw_model import dtw_distance, normalize

class Logistica:
    """Regressão logística com padronização e regularização L2 (só NumPy)."""
    def __init__(self, l2=1.0, passos=3000, taxa=0.1): self.l2, self.passos, self.taxa = l2, passos, taxa
    def fit(self, X, y):
        self.mu, self.sd = X.mean(0), X.std(0) + 1e-9
        Z = (X - self.mu) / self.sd; n, m = Z.shape
        self.w = np.zeros(m); self.b = 0.0
        for _ in range(self.passos):
            p = 1 / (1 + np.exp(-(Z @ self.w + self.b)))
            g = p - y
            self.w -= self.taxa * (Z.T @ g / n + self.l2 * self.w / n); self.b -= self.taxa * g.mean()
        return self
    def prob(self, X): return 1 / (1 + np.exp(-(((X - self.mu) / self.sd) @ self.w + self.b)))
    def predict(self, X): return (self.prob(X) > 0.5).astype(int)

d = np.load(ML / 'data' / 'mitbih_binary_250hz.npz')
Xtr, ytr, gtr = d['x_train'], d['y_train'].astype(int), d['source_train']
Xte, yte, gte = d['x_test'], d['y_test'].astype(int), d['source_test']
proto = np.load(ML / 'model' / 'knn_dtw_prototypes.npz')
FS = 250

def metricas(y, p):
    vp = int(((y == 1) & (p == 1)).sum()); vn = int(((y == 0) & (p == 0)).sum())
    fp = int(((y == 0) & (p == 1)).sum()); fn = int(((y == 1) & (p == 0)).sum())
    sens = vp / max(vp + fn, 1); esp = vn / max(vn + fp, 1)
    return dict(acc=round((vp + vn) / len(y), 3), bal=round((sens + esp) / 2, 3), sens=round(sens, 3), esp=round(esp, 3), mc=[[vn, fp], [fn, vp]])

# ——— DTW k-NN ———
def dist_matrix(A, B, r=50):
    return np.array([[dtw_distance(a.astype(np.float32), b.astype(np.float32), r) for b in B] for a in A])
def knn(D, yref, k):
    idx = np.argsort(D, axis=1)[:, :k]
    return (yref[idx].mean(axis=1) > 0.5).astype(int)

# ——— Pré-processamento: remove oscilação de linha de base (passa-alta 0,5 Hz) e ruído (passa-baixa 40 Hz) ———
b, a = butter(2, [0.5, 40], btype='band', fs=FS)
def filtrar(X): return np.array([normalize(filtfilt(b, a, x)) for x in X])

# ——— Atributos de ritmo e forma do batimento central ———
def atributos(x):
    x = np.asarray(x, float)
    xf = filtfilt(b, a, x)
    energia = np.abs(np.gradient(xf))
    picos, _ = find_peaks(energia, distance=int(0.25 * FS), height=np.percentile(energia, 90) * 0.5)
    c = 250
    if len(picos) == 0: picos = np.array([c])
    i = int(np.argmin(np.abs(picos - c))); pc = picos[i]
    rr = np.diff(picos) / FS
    rr_ant = (pc - picos[i - 1]) / FS if i > 0 else np.nan
    rr_pos = (picos[i + 1] - pc) / FS if i + 1 < len(picos) else np.nan
    rr_med = np.median(rr) if len(rr) else np.nan
    # Forma: batimento central comparado aos vizinhos (extrassístoles diferem dos demais).
    w = int(0.12 * FS)
    def seg(p): return xf[max(p - w, 0):p + w] if p - w >= 0 and p + w <= len(xf) else None
    central = seg(pc); outros = [s for j, p in enumerate(picos) if j != i and (s := seg(p)) is not None]
    corr = np.nanmax([np.corrcoef(central, o)[0, 1] for o in outros]) if central is not None and outros else np.nan
    amp_rel = (np.ptp(central) / np.median([np.ptp(o) for o in outros])) if central is not None and outros else np.nan
    # Largura do QRS: tempo em que a energia fica acima de 30% do pico, em torno do batimento central.
    jan = energia[max(pc - w, 0):pc + w]; largura = (jan > 0.3 * jan.max()).sum() / FS if len(jan) else np.nan
    return [rr_ant, rr_pos, rr_ant / rr_med if rr_med else np.nan, rr_ant / rr_pos if rr_pos else np.nan,
            np.std(rr) / np.mean(rr) if len(rr) > 1 else np.nan, len(picos), corr, amp_rel, largura,
            np.ptp(xf[c - 25:c + 25]), np.mean(np.abs(np.diff(xf))), xf[c - 50:c + 50].min(), xf[c - 50:c + 50].max()]
def F(X):
    A = np.array([atributos(x) for x in X], float)
    return A
Ftr, Fte = F(Xtr), F(Xte)
med = np.nanmedian(Ftr, axis=0)
def imputar(A): A = A.copy(); idx = np.where(np.isnan(A)); A[idx] = np.take(med, idx[1]); return A
Ftr, Fte = imputar(Ftr), imputar(Fte)

def loro(fit_predict):
    """Validação deixando um registro de treino de fora; retorna métricas agregadas."""
    p = np.zeros_like(ytr)
    for g in np.unique(gtr):
        te = gtr == g; p[te] = fit_predict(~te, te)
    return metricas(ytr, p)

res = {}
print('Calculando distâncias DTW…', flush=True)
Xtr_f, Xte_f = filtrar(Xtr), filtrar(Xte)
cache = Path(__file__).with_name('distancias_dtw.npz')
if cache.exists():
    c = np.load(cache); Dtt, Dte, Dte_proto, Dtt_f, Dte_f = c['Dtt'], c['Dte'], c['Dte_proto'], c['Dtt_f'], c['Dte_f']
else:
    Dtt = dist_matrix(Xtr, Xtr); Dte = dist_matrix(Xte, Xtr); Dte_proto = dist_matrix(Xte, proto['x'])
    Dtt_f = dist_matrix(Xtr_f, Xtr_f); Dte_f = dist_matrix(Xte_f, Xtr_f)
    np.savez(cache, Dtt=Dtt, Dte=Dte, Dte_proto=Dte_proto, Dtt_f=Dtt_f, Dte_f=Dte_f)

res['atual: 80 protótipos, k=3'] = dict(cv=None, teste=metricas(yte, knn(Dte_proto, proto['y'].astype(int), 3)))
for nome, DT, DE in [('DTW todos os 480', Dtt, Dte), ('DTW 480 + filtro 0,5–40 Hz', Dtt_f, Dte_f)]:
    for k in [1, 3, 5, 9, 15]:
        cv = loro(lambda tr, te: knn(DT[np.ix_(te, tr)], ytr[tr], k))
        res[f'{nome}, k={k}'] = dict(cv=cv, teste=metricas(yte, knn(DE, ytr, k)))
modelos = {
  'atributos + regressão logística (L2=1)': lambda: Logistica(1.0),
  'atributos + regressão logística (L2=10)': lambda: Logistica(10.0),
}
for nome, mk in modelos.items():
    cv = loro(lambda tr, te: mk().fit(Ftr[tr], ytr[tr]).predict(Ftr[te]))
    res[nome] = dict(cv=cv, teste=metricas(yte, mk().fit(Ftr, ytr).predict(Fte)))
# Combinação: atributos + distância DTW mínima a cada classe
def dtw_feats(D, yref): return np.c_[np.sort(np.where(yref == 0, D, np.inf), axis=1)[:, :3].mean(1), np.sort(np.where(yref == 1, D, np.inf), axis=1)[:, :3].mean(1)]
for nome, mk in modelos.items():
    def fp(tr, te, mk=mk):
        Atr = np.c_[Ftr[tr], dtw_feats(Dtt_f[np.ix_(tr, tr)] + np.where(np.eye(tr.sum()) > 0, np.inf, 0), ytr[tr])]
        Ate = np.c_[Ftr[te], dtw_feats(Dtt_f[np.ix_(te, tr)], ytr[tr])]
        return mk().fit(Atr, ytr[tr]).predict(Ate)
    cv = loro(fp)
    Atr = np.c_[Ftr, dtw_feats(Dtt_f + np.where(np.eye(len(ytr)) > 0, np.inf, 0), ytr)]; Ate = np.c_[Fte, dtw_feats(Dte_f, ytr)]
    res[f'{nome} + DTW'] = dict(cv=cv, teste=metricas(yte, mk().fit(Atr, ytr).predict(Ate)))

print(f"{'método':48s} {'CV bal':>7s} {'teste acc':>9s} {'bal':>6s} {'sens':>6s} {'esp':>6s}")
for n, r in res.items():
    cv = f"{r['cv']['bal']:.3f}" if r['cv'] else '   —'
    t = r['teste']; print(f"{n:48s} {cv:>7s} {t['acc']:>9.3f} {t['bal']:>6.3f} {t['sens']:>6.3f} {t['esp']:>6.3f}")
json.dump(res, open(Path(sys.argv[2]), 'w'), indent=1, ensure_ascii=False)

# ——— Detalhe: por registro de teste e nas 20 amostras do gabarito ———
melhor = Logistica(1.0).fit(Ftr, ytr)
p_novo = melhor.predict(Fte); p_atual = knn(Dte_proto, proto['y'].astype(int), 3)
print('\nPor registro de teste (acurácia atual → nova):')
for g in np.unique(gte):
    m = gte == g; print(f"  {g}: {m.sum():3d} janelas  {np.mean(p_atual[m] == yte[m]):.2f} → {np.mean(p_novo[m] == yte[m]):.2f}   (normais {int((yte[m]==0).sum())}, anormais {int((yte[m]==1).sum())})")
gab = Path(sys.argv[3])
idx = {}
for l in (gab / 'GABARITO.txt').read_text(encoding='utf8').splitlines():
    partes = [x.strip() for x in l.split('|')]
    if len(partes) == 4 and partes[0].endswith('.csv'): idx[partes[0]] = (int(partes[3]), 1 if partes[1] == 'ANORMAL' else 0)
ok_a = ok_n = 0
print('\nGabarito (arquivo: real | atual | novo):')
for arq, (i, real) in sorted(idx.items()):
    v = np.loadtxt(gab / arq, skiprows=1); assert np.allclose(v, Xte[i], atol=1e-6)
    pa, pn = p_atual[i], int(melhor.predict(imputar(F([v])))[0]); ok_a += pa == real; ok_n += pn == real
    r = lambda c: 'ANORMAL' if c else 'NORMAL '
    print(f"  {arq}: {r(real)} | {r(pa)}{' ✗' if pa != real else '  '} | {r(pn)}{' ✗' if pn != real else ''}")
print(f"\nGabarito: atual {ok_a}/20, novo {ok_n}/20")
nomes = ['RR anterior', 'RR posterior', 'RR anterior / mediana', 'RR anterior / posterior', 'irregularidade RR', 'nº de batimentos', 'semelhança com vizinhos', 'amplitude relativa', 'largura QRS', 'amplitude central', 'atividade média', 'mínimo central', 'máximo central']
print('\nPesos (padronizados):', ', '.join(f'{n} {w:+.2f}' for n, w in sorted(zip(nomes, melhor.w), key=lambda t: -abs(t[1]))))
