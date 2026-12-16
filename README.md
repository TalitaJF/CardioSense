# CardioSense IoT

Protótipo acadêmico de monitoramento de sinais de ECG com **ESP32**, **AD8232**, comunicação MQTT e uma interface web. O sistema recebe trechos do sinal, apresenta o traçado e permite experimentar sua classificação com modelos treinados a partir da base MIT-BIH.

> O CardioSense é um protótipo experimental, não um dispositivo médico. Seus resultados não foram validados clinicamente e não devem orientar diagnóstico ou decisões de saúde.

**Autora:** Talita Justo Fernandes
**Disciplina:** Internet das Coisas II

## Como funciona

```text
AD8232 → ESP32 → MQTT/TLS → broker → backend Node.js → WebSocket → painel web
                                      │
                                      ├─ classificador Python
                                      ├─ histórico e perfis no PostgreSQL
                                      └─ InfluxDB para séries temporais, quando configurado
```

O ESP32 coleta amostras a 250 Hz e as reúne em pacotes de 50 pontos, correspondentes a 0,2 segundo. O backend encaminha os dados à interface e pode agrupar a escrita no InfluxDB em lotes. O painel usa HTML, CSS, JavaScript e Canvas para desenhar o sinal.

O classificador principal desta versão utiliza **13 atributos do sinal e regressão logística**. A implementação anterior de **DTW com k-NN** permanece no projeto para comparação. A base MIT-BIH original é amostrada a 360 Hz; o pré-processamento do projeto prepara janelas de 2 segundos a 250 Hz. Os resultados são experimentais e dependem do conjunto de teste e da qualidade e derivação do sinal.

## Estrutura do repositório

| Pasta | Conteúdo |
| --- | --- |
| [Codigo/CardioSense](Codigo/CardioSense/) | Firmware, backend, frontend, classificador e testes |
| [Hardware](Hardware/) | Diagrama elétrico e informações de montagem |
| [Documentacao](Documentacao/) | Contexto, requisitos, relatório final e documentação técnica |
| [Artefatos](Artefatos/) | Metodologia, equipe e demais documentos do projeto |
| [Divulgacao](Divulgacao/) | Apresentação, fotografias e vídeo |

## Tecnologias

- **Dispositivo:** ESP32, AD8232, firmware C++ no Arduino IDE e PubSubClient.
- **Comunicação:** MQTT com TLS e WebSocket para atualização da interface.
- **Servidor:** Node.js, Express, PostgreSQL e cliente InfluxDB.
- **Interface:** HTML, CSS, JavaScript e Canvas 2D.
- **Análise:** Python, NumPy, SciPy, WFDB e modelos de classificação.
- **Ferramentas:** Docker, Git e VS Code.

## Preparação e execução

Os arquivos executáveis estão em [Codigo/CardioSense](Codigo/CardioSense/). Consulte o [guia completo](Codigo/CardioSense/README.md) antes de configurar hardware, serviços e acesso ao painel.

1. Instale o Arduino IDE com suporte ao ESP32, Node.js, Python e Docker.
2. Copie `CardioSense_MQTT/config.h.example` para `CardioSense_MQTT/config.h` e configure os dados do dispositivo e do broker localmente.
3. Copie `backend/.env.example` para `backend/.env` e configure os serviços que desejar usar.
4. Instale as dependências do backend com `npm install` dentro de `backend` e as do classificador com `pip install -r requirements.txt` dentro de `ml`.
5. Use `INICIAR_DEMONSTRACAO.bat` para a demonstração ou `INICIAR_SENSOR.bat` para o dispositivo. A URL e as portas dependem da configuração; consulte o guia do projeto.

Não publique arquivos `.env`, `config.h`, tokens, senhas ou certificados privados. Os arquivos terminados em `.example` são modelos para configuração local.

## Testes e base de dados

Os testes automatizados estão em [Codigo/CardioSense/testes](Codigo/CardioSense/testes/). O roteiro `executar.ps1` usa serviços de teste e requer Docker. O projeto utiliza trechos da [MIT-BIH Arrhythmia Database](https://physionet.org/content/mitdb/1.0.0/); as anotações de referência descrevem batimentos e não substituem uma avaliação clínica.

## Material do projeto

- [Relatório final](Documentacao/Relatorio/Relatorio_Final_CardioSense_IoT.pdf)
- [Diagramas de hardware](Hardware/Diagramas/)
- [Apresentação, fotos e vídeo](Divulgacao/)
- [Metodologia ágil e equipe](Artefatos/)

O vídeo é armazenado com Git LFS. Para baixar o arquivo completo ao clonar o repositório, instale o Git LFS e execute `git lfs pull`.

## Licença e citação

Consulte [LICENSE](LICENSE) e [CITATION.cff](CITATION.cff).
