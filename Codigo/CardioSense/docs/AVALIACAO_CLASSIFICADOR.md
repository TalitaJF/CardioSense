# Avaliação do classificador (13/12/2026)

Resultado experimental, sem valor diagnóstico. Classe = anotação do batimento central da janela de 2 s (NORMAL = símbolo N; ANORMAL = L, R, A, a, J, S, V, E, F).

## Dados

- **Gabarito:** 20 arquivos de `Bases_ECG_MITBIH` (500 amostras, 2 s a 250 Hz). São as janelas 0–21 do conjunto de teste já preparado (`ml/data/mitbih_binary_250hz.npz`), conferidas amostra a amostra.
- **Conjunto de teste completo:** 200 janelas (100 normais, 100 anormais) dos registros 103, 119, 203 e 208.
- **Treino:** 480 janelas dos registros 100, 101, 106, 109, 200 e 207. Nenhum registro aparece nos dois conjuntos.
- **Escolha dos métodos:** feita por validação cruzada deixando um registro de treino de fora (coluna "CV"). O teste só foi usado para o relatório.

## Sistema atual

O modelo atual é KNN-DTW com 80 protótipos e k = 3.

- **Gabarito, pelo mesmo caminho da interface** (`POST /api/classify-series`): 14/20 = 70%.
  - Anormais detectados: 9/10.
  - Normais reconhecidos: 5/10.
- **Teste completo:** 78% de acurácia.
  - Sensibilidade: 94%.
  - Especificidade: 62%. Isso significa que 38 de 100 normais foram chamados de anormais.

O viés é marcar batimentos normais como anormais. Com k = 3, a concordância só pode ser 33%, 67% ou 100%.

## Comparação

| Método | CV (acurácia balanceada) | Teste: acurácia | Sensibilidade | Especificidade |
|---|---|---|---|---|
| Atual: 80 protótipos, k=3 | — | 78,0% | 94% | 62% |
| DTW com os 480 exemplos, k=1 | 79,8% | 83,0% | 83% | 83% |
| DTW com os 480 + filtro 0,5–40 Hz, k=3 | 69,0% | 84,0% | 88% | 80% |
| **Atributos de ritmo e forma + regressão logística** | **89,2%** | **89,5%** | **95%** | **84%** |
| Atributos + regressão logística + distâncias DTW | 90,4% | 86,0% | 91% | 81% |

### Por registro (atual → atributos)

| Registro | Janelas | Acurácia |
|---|---|---|
| 103 | 23 | 100% → 100% |
| 119 | 60 | 92% → 100% |
| 203 | 64 | 72% → 75% |
| 208 | 53 | 60% → 91% |

O registro 203 continua difícil: o sinal é muito ruidoso e tem muitas extrassístoles.

### Gabarito (20 arquivos)

- Atual: **14/20**.
- Atributos + regressão logística: **16/20**.
  - Acerta 02, 06, 15 e 19.
  - Erra 09, 10, 11 e 18. Três desses erros são do registro 203.

## O que o novo método usa

São 13 atributos extraídos da janela filtrada (0,5–40 Hz):

- **Ritmo:** intervalo RR antes e depois do batimento central, razão com a mediana dos RR e irregularidade.
- **Forma do batimento central:** largura do QRS, amplitudes, mínimo e máximo.
- **Comparação com os vizinhos:** semelhança do batimento central com os outros batimentos da janela.

Os pesos mais fortes são o mínimo do batimento central, a largura do QRS e o RR anterior. Isso combina com o que caracteriza extrassístoles ventriculares e bloqueios de ramo: QRS largo, deflexão negativa profunda e batimento prematuro.

A regressão logística foi implementada só com NumPy, porque a política de controle de aplicativos do Windows bloqueou as bibliotecas compiladas do scikit-learn.

## Limitações

- São só 4 registros de teste (pacientes). As janelas se sobrepõem e vêm de poucos registros, então os números variam muito com outros registros. Os 20 arquivos do gabarito são poucos para comparar métodos.
- A diferença de CV entre "atributos" e "atributos + DTW" é pequena (89,2% contra 90,4%). Escolhi o mais simples, que também dispensa o DTW e o Numba.
- A detecção de picos é simples e foi testada só com MIT-BIH. O sinal do AD8232 tem outro ganho, outro ruído e outra derivação, e precisa de avaliação própria.
- Nada disso valida uso clínico.

## Como reproduzir

```
python ml/avaliacao/comparar_classificadores.py ml resultados.json <pasta Bases_ECG_MITBIH>
node ml/avaliacao/avaliar_gabarito_sistema.mjs <pasta Bases_ECG_MITBIH> http://127.0.0.1:3000
```

O segundo comando exige o servidor e o classificador em execução.

## Próximo passo sugerido

Integrar o método de atributos ao `ml/classifier_service.py`, mantendo a mesma resposta (`label`, `confidence`). Ainda não foi integrado: o serviço em uso continua com o KNN-DTW.
