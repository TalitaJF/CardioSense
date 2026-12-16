# Contexto, problema e justificativa

## Contexto

O CardioSense IoT é um projeto acadêmico da disciplina Internet das Coisas II, do curso de Engenharia de Computação da PUC Minas. Desenvolvido por Talita Justo Fernandes, o trabalho integra um sensor de eletrocardiograma (ECG) AD8232, um microcontrolador ESP32, comunicação por rede, armazenamento e uma aplicação web.

O protótipo trabalha com uma derivação de ECG e permite estudar o sinal como série temporal. Os dados podem ser apresentados em um painel, comparados com exemplos da base pública MIT-BIH e armazenados para análise posterior. O relatório final descreve a arquitetura e os experimentos realizados.

## Problema

A aquisição de um sinal biológico, isoladamente, não resolve os desafios de transmiti-lo, visualizá-lo e analisá-lo de forma consistente. O projeto investiga como conectar essas etapas em um sistema de IoT de baixo custo, levando em conta os limites do sensor, da qualidade do sinal, da proteção dos dados e dos modelos de classificação.

## Objetivos

### Objetivo geral

Desenvolver um protótipo de IoT capaz de coletar um sinal de ECG, transmiti-lo, armazená-lo e apresentá-lo em uma interface, com classificação experimental de trechos e retorno do resultado ao dispositivo.

### Objetivos específicos

- Capturar o sinal com AD8232 e ESP32 e identificar a condição dos eletrodos.
- Transmitir amostras por MQTT com autenticação e TLS.
- Apresentar o traçado e permitir a análise de arquivos de ECG no painel web.
- Guardar perfis e histórico em PostgreSQL e configurar o armazenamento das séries no InfluxDB.
- Comparar métodos de classificação usando exemplos anotados da base MIT-BIH.
- Apresentar os resultados experimentais no painel e investigar o acionamento de indicadores no dispositivo.
- Explorar um assistente conversacional com envio de contexto autorizado pela pessoa usuária.

## Justificativa

O trabalho reúne hardware embarcado, redes, middleware, bancos de dados, interface web e análise de séries temporais em uma aplicação de saúde digital. Essa integração permite estudar o percurso dos dados desde o sensor até a visualização e avaliar como decisões de amostragem, comunicação e pré-processamento afetam uma classificação.

A proposta também oferece um ambiente educacional para comparar modelos e discutir suas limitações. O relatório final descreve uma primeira abordagem com DTW e k-NN e uma versão posterior baseada em atributos do sinal e regressão logística. Os resultados dependem da base, dos trechos selecionados e da derivação utilizada.

## Público-alvo

O projeto se destina principalmente a estudantes, docentes e pessoas pesquisadoras interessadas em IoT, processamento de sinais e prototipação de sistemas de saúde digital. A interface também permite demonstrar o funcionamento do protótipo a outras pessoas interessadas.

## Fonte

Elaborado a partir do [Relatório final do CardioSense IoT](Relatorio/Relatorio_Final_CardioSense_IoT.pdf), seções 1 a 3 e 7. Disciplina ministrada pelo professor Júlio C. D. Conway.
