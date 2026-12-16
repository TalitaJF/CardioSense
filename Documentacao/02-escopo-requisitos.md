# Escopo e requisitos

Este documento organiza os objetivos, as características e os limites apresentados no [relatório final](Relatorio/Relatorio_Final_CardioSense_IoT.pdf). Os identificadores e as prioridades abaixo facilitam a leitura do repositório; não representam uma lista de requisitos formalmente certificada.

## Escopo da solução

O CardioSense IoT combina:

- **Dispositivo embarcado:** ESP32, sensor AD8232, eletrodos e indicadores luminosos.
- **Comunicação:** envio de amostras por MQTT com TLS para um broker configurado e distribuição para o navegador via WebSocket.
- **Aplicação web:** monitoramento do traçado, seleção de fonte, análise de arquivos, histórico por conta e assistente com conectores configuráveis.
- **Persistência:** perfis e histórico em PostgreSQL e armazenamento de séries temporais no InfluxDB quando configurado.
- **Análise de dados:** processamento de janelas de ECG e classificação experimental com modelos desenvolvidos a partir da MIT-BIH.

O modelo principal descrito no relatório utiliza 13 atributos e regressão logística. A implementação de DTW com k-NN permanece como abordagem anterior para comparação.

## Fora do escopo

- Diagnóstico, prescrição, triagem clínica ou substituição de avaliação profissional.
- Validação clínica do dispositivo e dos modelos para a população geral.
- Garantia de disponibilidade contínua de serviços de terceiros.
- Implantação pública para dados reais de saúde sem projeto adicional de segurança, privacidade e operação.
- Cobertura equivalente à de um eletrocardiógrafo clínico de 12 derivações.

## Requisitos funcionais

| ID | Requisito | Prioridade | Observações |
| --- | --- | --- | --- |
| RF-001 | Capturar o sinal do AD8232 com o ESP32. | Alta | A implementação utiliza 250 amostras por segundo. |
| RF-002 | Identificar e informar a condição dos eletrodos. | Alta | Utiliza as saídas LO+ e LO− do módulo. |
| RF-003 | Transmitir amostras ao broker MQTT. | Alta | Pacotes de 50 amostras representam 0,2 s na taxa configurada. |
| RF-004 | Exibir o sinal recebido no painel web. | Alta | O backend encaminha atualizações ao navegador por WebSocket. |
| RF-005 | Permitir selecionar uma fonte e analisar arquivos de ECG. | Alta | O projeto prevê CSV, TXT e registros WFDB compatíveis. |
| RF-006 | Classificar trechos de ECG e apresentar o resultado experimental. | Alta | O comportamento depende da fonte, da configuração e do modelo disponível. |
| RF-007 | Manter perfis e histórico por conta e permitir exclusão de registros. | Alta | A persistência depende de PostgreSQL configurado. |
| RF-008 | Armazenar séries temporais em lotes. | Média | InfluxDB depende de configuração e conexão válidas. |
| RF-009 | Enviar resultado ao dispositivo para indicação luminosa. | Média | O comportamento deve ser verificado na configuração de teste utilizada. |
| RF-010 | Oferecer um assistente com seleção de agente e anexos. | Média | O acesso ao contexto depende de autorização e do conector configurado. |

## Requisitos não funcionais

| ID | Requisito | Prioridade | Observações |
| --- | --- | --- | --- |
| RNF-001 | Proteger a comunicação MQTT em trânsito. | Alta | O firmware prevê TLS e autenticação. |
| RNF-002 | Manter segredos fora do código versionado. | Alta | Usar arquivos locais de configuração e modelos de exemplo. |
| RNF-003 | Separar os dados de cada conta e proteger o acesso. | Alta | A implementação deve validar sessão e operações sobre o histórico. |
| RNF-004 | Apresentar o traçado com atualização contínua. | Alta | A escala de exibição pode usar 25 mm/s; não altera a taxa de amostragem. |
| RNF-005 | Manter o projeto reproduzível e verificável. | Média | Documentar dependências, configuração e testes automatizados. |
| RNF-006 | Manter utilizável a interface em diferentes tamanhos de tela. | Média | O acesso a partir de outros dispositivos depende da configuração e das proteções da instalação. |
| RNF-007 | Identificar claramente a natureza experimental das análises. | Alta | Resultados não são probabilidades ou diagnósticos clínicos. |

## Requisitos físicos e ambientais

| ID | Requisito | Valor ou faixa | Observações |
| --- | --- | --- | --- |
| RF-HW-001 | Alimentar o módulo AD8232. | 3,3 V | Compartilhar o GND com o ESP32 conforme o diagrama. |
| RF-HW-002 | Ler a saída analógica do módulo. | GPIO36 / VP | Pino utilizado no firmware documentado. |
| RF-HW-003 | Ler os sinais de detecção de eletrodos. | GPIO25 e GPIO26 | LO+ e LO−, respectivamente. |
| RF-HW-004 | Acionar indicadores. | GPIO12 e GPIO14 | LEDs com resistores de 330 Ω no diagrama. |
| RF-HW-005 | Transmitir dados pela rede. | Wi-Fi e MQTT/TLS | Requer rede e broker configurados. |

Consulte o [diagrama elétrico](../Hardware/Diagramas/Diagrama_Eletrico_CardioSense.pdf) para os detalhes da montagem. Temperatura, umidade, consumo, peso e dimensões finais não foram estabelecidos como requisitos mensuráveis no relatório.

## Restrições

- O sinal é de uma derivação e sua morfologia depende do posicionamento dos eletrodos e das características do sensor.
- As gravações da MIT-BIH usam configurações de derivações e condições de aquisição que podem diferir das do AD8232.
- Os serviços de nuvem, banco de dados e conectores exigem configuração e credenciais válidas.
- A análise de arquivos trabalha com trechos; o resultado de uma janela não representa necessariamente o exame completo.
- O acesso pelo celular ou por outros computadores depende da arquitetura e das proteções habilitadas na instalação.

## Critérios de sucesso e evidências

1. Receber amostras do dispositivo e verificar no painel a atualização do traçado e a condição dos eletrodos.
2. Classificar arquivos de teste e conferir os resultados contra as anotações de referência, preservando a separação entre os registros de treino e teste.
3. Verificar criação, consulta e exclusão do histórico por conta e, quando configurado, gravação e leitura de séries no InfluxDB.
4. Executar a [suíte automatizada](../Codigo/CardioSense/testes/) e registrar os resultados e as dependências usadas.
5. Documentar as limitações do sinal, do modelo e da configuração efetivamente testada.

O relatório apresenta 89,5% de acurácia para a regressão logística e 78% para DTW com k-NN em um conjunto de 200 janelas de teste. Esses números descrevem aquele experimento e não demonstram desempenho clínico nem validam o uso com o AD8232.

## Referência

[Relatório final do CardioSense IoT](Relatorio/Relatorio_Final_CardioSense_IoT.pdf), seções 2, 4 a 7 e 9.
