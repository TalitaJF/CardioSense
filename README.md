# CardioSense - Monitor de ECG IoT com ESP32, AD8232 e classificação experimental

CardioSense é um protótipo acadêmico de eletrocardiograma (ECG) de uma derivação. Um ESP32 lê o sensor AD8232 e envia o sinal pela internet (MQTT com TLS) a um servidor, que mostra o traçado em tempo real, classifica trechos do sinal como **Normal** ou **Anormal** e acende um LED no dispositivo.

> **Aviso:** o CardioSense não é um equipamento médico e não faz diagnóstico. A classificação é experimental e não foi validada com o AD8232.

## Informações gerais

* **Disciplina:** [preencher]
* **Ano/Semestre:** [preencher]

## Alunos integrantes da equipe

* [preencher]

## Professores responsáveis

* [preencher]

## Resumo

O projeto investiga como um monitor de ECG de baixo custo pode ser integrado à Internet das Coisas. O ESP32 amostra o AD8232 a 250 Hz e publica pacotes de 200 ms num broker MQTT em nuvem (EMQX Cloud). Um servidor Node.js recebe os pacotes, exibe o traçado num painel web, classifica janelas de 2 s com um modelo treinado na base pública MIT-BIH e devolve o resultado ao dispositivo, que acende um LED verde (normal) ou vermelho (anormal). O painel também analisa arquivos de ECG, guarda um histórico por conta e oferece um assistente de IA que orienta a pessoa sem fazer diagnóstico.

## Problema

Exames de ECG exigem equipamento e profissionais especializados, o que dificulta o acompanhamento contínuo e o ensino prático do tema. Sensores baratos como o AD8232 permitem experimentar a captura do sinal, mas não resolvem sozinhos a transmissão segura, a visualização remota e a interpretação dos dados.

## Solução proposta

Um sistema que combina hardware e software:

* **Dispositivo:** ESP32 + AD8232 + dois LEDs, com firmware em C++ (Arduino).
* **Comunicação:** MQTT com TLS e validação de certificado, por um broker em nuvem.
* **Servidor e painel web:** traçado em tempo real, análise de arquivos (CSV, TXT, PhysioNet `.hea/.dat`), histórico por conta e assistente de IA.
* **Classificador:** atributos de ritmo e forma do batimento com regressão logística, treinado na MIT-BIH. No conjunto de teste, acertou 89,5% (95% dos anormais e 84% dos normais), contra 78% do método anterior (KNN-DTW).

## Arquitetura da solução

```
AD8232 ──► ESP32 ──MQTT/TLS──► EMQX Cloud ──► Servidor Node.js ──WebSocket──► Painel web
                                                  │
   LED verde/vermelho ◄── resultado ──────────────┤
                                                  ▼
                                    Classificador Python · PostgreSQL · Assistente de IA
```

Detalhes em [`Codigo/CardioSense/README.md`](Codigo/CardioSense/README.md) e [`Codigo/CardioSense/docs/ARQUITETURA_MQTT.md`](Codigo/CardioSense/docs/ARQUITETURA_MQTT.md).

## Tecnologias utilizadas

* **Hardware:** ESP32 DevKit, módulo AD8232, eletrodos descartáveis, LEDs.
* **Linguagens:** C++ (Arduino), JavaScript (Node.js e navegador), Python.
* **Frameworks/Bibliotecas:** PubSubClient, Express, ws, mqtt.js, pg, NumPy, SciPy, Numba, WFDB.
* **Serviços:** EMQX Cloud (MQTT), PostgreSQL, InfluxDB Cloud (opcional), provedores de IA (Claude, Codex, OpenAI).
* **Ferramentas:** Arduino IDE, VS Code, Docker, Git.

## Instruções de utilização

Resumo (passo a passo completo em [`Codigo/CardioSense/README.md`](Codigo/CardioSense/README.md)):

1. **Montagem:** AD8232 no 3V3 e GND do ESP32, saída no GPIO36, LO+ no GPIO25, LO− no GPIO26, LED verde no GPIO12 e vermelho no GPIO14.
2. **Firmware:** copie `CardioSense_MQTT/config.h.example` para `config.h`, preencha Wi-Fi e MQTT e grave `CardioSense_MQTT.ino`.
3. **Servidor:** em `Codigo/CardioSense/backend`, copie `.env.example` para `.env`, preencha o MQTT e rode `npm install`.
4. **Execução:** dê dois cliques em `Codigo/CardioSense/INICIAR_SENSOR.bat` e abra <http://localhost:3000>.
5. **Testes:** `Codigo/CardioSense/testes/executar.ps1`.

## Estrutura do repositório

* **`/Codigo`** — firmware, servidor, painel web, classificador e testes (`Codigo/CardioSense`).
* **`/Hardware`** — esquemáticos e lista de materiais.
* **`/Documentacao`** — contexto, requisitos e documentação técnica.
* **`/Artefatos`** — atas, diagramas e demais artefatos.
* **`/Divulgacao`** — apresentações, vídeos e fotos.
