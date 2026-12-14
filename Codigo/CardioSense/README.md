# CardioSense IoT

Protótipo acadêmico de ECG de uma derivação: ESP32 + AD8232 enviam o sinal por MQTT/TLS a um servidor Node.js, que mostra o traçado em tempo real, classifica trechos de 2 s como **Normal** ou **Anormal** e acende um LED no dispositivo.

> **Não é um equipamento médico.** A classificação é experimental, não foi validada com o AD8232 e não tem valor diagnóstico. Por segurança elétrica, use eletrodos no corpo apenas com o notebook fora da tomada (na bateria) e prefira um simulador de ECG.

## Sumário

- [Como funciona](#como-funciona)
- [Estrutura](#estrutura)
- [Requisitos](#requisitos)
- [Início rápido](#início-rápido)
- [Firmware do ESP32](#firmware-do-esp32)
- [Servidor e painel](#servidor-e-painel)
- [Classificador](#classificador)
- [Assistente e conectores de IA](#assistente-e-conectores-de-ia)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Testes](#testes)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Limitações](#limitações)

## Como funciona

```
AD8232 ──► ESP32 ──MQTT/TLS──► EMQX Cloud ──► Servidor Node.js ──WebSocket──► Painel web
 (ECG)    250 Hz,               (broker)        │        ▲
          pacotes de 50                         ▼        │
          amostras                       Classificador Python
   ▲                                     (porta 8010)
   └──── LED verde/vermelho ◄── tópico .../classification
```

1. O ESP32 lê o AD8232 a 250 Hz e publica pacotes de 50 amostras (200 ms) em `cardiosense/v1/devices/{DEVICE_ID}/ecg`, com o estado dos eletrodos (`lo_plus`, `lo_minus`) e um número de sequência.
2. O servidor recebe os pacotes, repassa ao painel e, a cada segundo, envia os últimos 2 s (500 amostras) ao classificador.
3. A leitura mostrada é a média das últimas 8 janelas, com histerese, para não alternar a cada segundo.
4. O resultado volta ao ESP32 no tópico `.../classification` e acende o LED verde (normal) ou vermelho (anormal).

## Estrutura

| Pasta / arquivo | Conteúdo |
|---|---|
| `CardioSense_MQTT/` | Firmware principal (Wi-Fi, MQTT/TLS, AD8232, LEDs). `config.h.example` é o modelo de configuração. |
| `CardioSense_AD8232_Test/` | Teste do sensor pelo Serial Plotter. |
| `backend/` | Servidor Express + WebSocket, contas (PostgreSQL), histórico, Assistente e painel (`public/`). |
| `ml/` | Classificador: serviço HTTP, modelos treinados, scripts de treino e avaliação. |
| `docs/` | Arquitetura MQTT, avaliação do classificador, acesso pelo celular, PostgreSQL etc. |
| `testes/` | Testes automáticos (`executar.ps1`). |
| `INICIAR_SENSOR.bat` | Inicia o modo real (ESP32 + classificador + LEDs). |
| `INICIAR_DEMONSTRACAO.bat` | Inicia uma demonstração com sinal simulado, sem ESP32. |

## Requisitos

- **Hardware:** ESP32 DevKit, módulo AD8232 com cabo de 3 eletrodos, LEDs verde e vermelho com resistores.
- **Software:** Node.js 20+ (testado no 24), Python 3.12 com `numpy`, `scipy` (e `numba` para o método DTW), Arduino IDE com a placa ESP32 e a biblioteca **PubSubClient**, PostgreSQL 16 (local ou em Docker).
- **Nuvem:** um deployment EMQX Cloud Serverless (MQTT com TLS na porta 8883).

## Início rápido

```powershell
cd backend
Copy-Item .env.example .env   # preencha MQTT_HOST, MQTT_USER, MQTT_PASSWORD e DATABASE_URL
npm install
python -m pip install -r requirements.txt -r ..\ml\requirements.txt
```

Depois dê dois cliques em `INICIAR_SENSOR.bat` e abra <http://localhost:3000>. Para ver o painel sem o ESP32, use `INICIAR_DEMONSTRACAO.bat`.

## Firmware do ESP32

Ligações:

| AD8232 | ESP32 |
|---|---|
| 3.3V | 3V3 (**não** usar 5 V: a saída satura em 4095) |
| GND | GND |
| OUTPUT | GPIO36 (VP) |
| LO+ | GPIO25 |
| LO− | GPIO26 |
| — | LED verde no GPIO12, LED vermelho no GPIO14 |

1. No EMQX Cloud, crie um usuário para o dispositivo e outro para o servidor (`Access Control › Authentication`) e baixe o certificado CA na página *Overview*. O usuário do servidor precisa poder assinar `cardiosense/v1/devices/+/ecg` e publicar em `cardiosense/v1/devices/+/classification`.
2. Copie `CardioSense_MQTT/config.h.example` para `CardioSense_MQTT/config.h` e preencha Wi-Fi (rede de 2,4 GHz), host, usuário, senha e CA.
   Em redes com login (WPA2-Enterprise, como a da PUC Minas), defina também `WIFI_EAP_IDENTITY`; `WIFI_PASSWORD` passa a ser a senha dessa identidade. Redes de universidade podem bloquear a porta 8883.
3. Grave `CardioSense_MQTT.ino`. Ao ligar, os LEDs verde e vermelho piscam 1 s cada (teste da ligação). No Monitor Serial (115200) aparecem as etapas `[WiFi]`, `[NTP]`, `[MQTT]`, `[ECG]` e `[LED]` (inclusive o motivo quando um comando de LED é ignorado); em caso de falha, o código do erro MQTT indica a causa (−2 rede/TLS, 4 usuário ou senha, 5 sem permissão).

## Servidor e painel

- **Monitoramento:** traçado ao vivo do sensor (filtrado de 0,5 a 40 Hz e sem os 60 Hz da rede, só para exibição) ou de um arquivo (CSV, TXT ou par `.hea/.dat`). Avisa quando os eletrodos estão sem contato ou o sinal está saturado.
- **Histórico:** análises de arquivos salvas na conta, com exclusão por registro; cada conta só vê os próprios dados.
- **Conectores:** escolhe o agente de IA usado pelo Assistente.
- **Assistente:** conversa sobre a leitura, o traçado, o histórico autorizado e anexos (documentos ou fotos).

O painel completo só responde no próprio computador (`localhost`). `/api/health` mostra MQTT, pacotes recebidos e a última classificação.

## Classificador

- **Método padrão:** 13 atributos de ritmo e forma do batimento (intervalos RR, largura do QRS, semelhança com os batimentos vizinhos etc.) + regressão logística. A janela é padronizada antes, então o resultado não depende da escala do aparelho.
- **Desempenho (MIT-BIH, registros de teste 103, 119, 203 e 208):** 89,5% de acurácia, 95% dos anormais detectados e 84% dos normais reconhecidos; 16 de 20 no gabarito. O método antigo (KNN-DTW) teve 78%. Detalhes em `docs/AVALIACAO_CLASSIFICADOR.md`.
- **Treinar de novo:** `python ml/treinar_atributos.py [pasta_do_gabarito]` (precisa de `ml/data/mitbih_binary_250hz.npz`, gerado por `ml/prepare_mitbih.py`).
- **Serviço:** `python ml/classifier_service.py` (porta em `CLASSIFIER_PORT`; `CARDIOSENSE_METODO=dtw` volta ao método antigo).
- Cada análise usa 2 s de sinal (500 amostras a 250 Hz). Em arquivos, são os primeiros 2 s, não o registro completo.

## Assistente e conectores de IA

| Conector | Como se conecta |
|---|---|
| Claude Code | Login da conta Claude (botão **Entrar** em Conectores). Encontrado em `~/.local/bin`, no PATH ou no app Claude para desktop; `CLAUDE_CLI_PATH` força o caminho. |
| Codex | Login do próprio Codex. Encontrado no PATH ou na extensão do Codex para VS Code; `CODEX_PATH` força o caminho. |
| Claude (API) | `ANTHROPIC_API_KEY` e `ANTHROPIC_MODELS` (ex.: `claude-sonnet-5-5`). |
| OpenAI (API) | `OPENAI_API_KEY` e `OPENAI_MODELS`. |

- As chaves ficam só no servidor; o navegador nunca as recebe. Chamadas aos provedores não seguem redirecionamentos.
- Antes do primeiro envio a cada agente, o Assistente pede **Permitir envio** e mostra o destino. Vão a mensagem, o anexo, o último traçado (2 s) e, com a opção de privacidade ligada, o histórico e o perfil.
- O agente orienta sem diagnosticar e recomenda procurar um médico quando houver indícios.
- A configuração de chaves pela interface vem desligada; para ligá-la, defina `AI_ADMIN_TOKEN` (24+ caracteres).

## Variáveis de ambiente

Ficam em `backend/.env` (modelo em `backend/.env.example`).

| Variável | Uso |
|---|---|
| `MQTT_HOST`, `MQTT_PORT`, `MQTT_USER`, `MQTT_PASSWORD`, `MQTT_TOPIC` | Broker MQTT do servidor. |
| `MOCK_MODE` | `true` gera ECG simulado em vez de usar o MQTT. |
| `DATABASE_URL` | PostgreSQL das contas e do histórico. |
| `CLASSIFIER_URL` | Endereço do classificador (o `INICIAR_SENSOR.bat` usa `http://127.0.0.1:8010`). |
| `CLASSIFY_SENSOR_SIMULATOR` | `true` liga a classificação do sinal do sensor. |
| `LED_COMMANDS_ENABLED` | `true` envia o resultado aos LEDs do ESP32. |
| `PYTHON_BIN` | Python usado para ler PDF e `.hea/.dat`. |
| `ANTHROPIC_*`, `OPENAI_*`, `CODEX_*`, `CLAUDE_CLI_PATH`, `AI_ADMIN_TOKEN` | Conectores de IA. |
| `INFLUX_*` | Gravação opcional no InfluxDB Cloud. |

## Testes

```powershell
.\testes\executar.ps1
```

Cria um PostgreSQL descartável no Docker e roda os testes de contas, histórico, conectores, isolamento do Assistente e dispositivos, só com dados fictícios e serviços falsos locais.

## Segurança e privacidade

- `config.h` e `.env` não vão para o Git (`.gitignore`); use os arquivos `.example`.
- O firmware valida o certificado do broker (sem `setInsecure()`).
- Contas, histórico e Assistente só respondem no próprio computador; cada aba confere a conta esperada (`X-CardioSense-Profile`).
- Acesso pelo celular: opções avaliadas em `docs/ACESSO_CELULAR_SEGURO.md`.

## Limitações

- O modelo foi treinado com a base MIT-BIH (outro equipamento e derivação) e não foi validado com o AD8232: o resultado ao vivo pode não refletir o coração da pessoa.
- Cada análise cobre só 2 s de sinal.
- Os provedores de IA reais dependem de login ou chave de cada usuário.
