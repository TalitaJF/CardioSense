# ECG sintético com KNN + DTW

Experimento didático que gera duas classes de séries temporais:

- `normal`: batimentos P-QRS-T regulares;
- `anormal`: contém batimentos artificiais largos e invertidos, usados apenas para criar uma classe morfologicamente diferente.

O classificador normaliza cada série, calcula a distância DTW com janela de Sakoe-Chiba de 10% e usa os três vizinhos mais próximos (`k=3`).

## Executar

```powershell
python .\ecg_dtw_knn.py
```

Os arquivos `ecgs_sinteticos.png`, `classificacoes.png` e `previsoes.csv` serão criados em `resultados`.

> Os sinais são fictícios e o experimento não deve ser usado para diagnóstico ou validação clínica.
