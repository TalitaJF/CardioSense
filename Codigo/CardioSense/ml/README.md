# Classificação real — MIT-BIH + KNN-DTW

Fluxo:

1. `prepare_mitbih.py` baixa registros oficiais pelo WFDB, recorta janelas de 2 s em torno das anotações e reamostra de 360 Hz para 250 Hz.
2. Os dados processados são armazenados em `data/mitbih_binary_250hz.npz`.
3. O modelo guarda 80 referências balanceadas em `model/knn_dtw_prototypes.npz`.
4. `classifier_service.py` oferece `POST /classify` para o backend Node.js.

Separar registros de treino e teste por paciente reduz vazamento de dados. A classificação é binária e educacional: `normal` (`N`) ou `anormal` (classes AAMI selecionadas).

```powershell
python -m pip install -r .\ml\requirements.txt
python .\ml\prepare_mitbih.py
python .\ml\evaluate.py
python .\ml\classifier_service.py
```

Não usar para diagnóstico médico.

## Limitações da avaliação

As janelas do conjunto de teste são centradas em anotações de batimentos, podem se sobrepor e vêm de apenas quatro registros. A divisão é por registro, não uma verificação formal de identidade dos pacientes. O conjunto é balanceado artificialmente. A acurácia não estima o desempenho em janelas contínuas nem no AD8232; os votos dos vizinhos não são probabilidade calibrada. O backend pode classificar janelas contínuas de forma experimental, sem validade clínica.
