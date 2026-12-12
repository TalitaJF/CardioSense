# CardioSense: decisoes de arquitetura MQTT

## Fluxo

```text
AD8232 ou simulador -> ESP32 -> MQTT/TLS -> HiveMQ Cloud
                                             |
                                             v
                                  Node.js/Express backend
                                      |             |
                                      v             v
                               InfluxDB Cloud   WebSocket
                                                    |
                                                    v
                                           Dashboard web JS
```

## 1. Aquisicao em 250 Hz e exibicao em 25 mm/s

25 mm/s e velocidade de papel ou tela, nao frequencia de amostragem. O firmware coleta 250 amostras por segundo. O navegador converte tempo em posicao horizontal com `25 * pxPorMm` pixels por segundo.

A medida fisica depende da densidade da tela. O dashboard oferece calibracao em `px/mm`; 3,78 px/mm corresponde a 96 dpi. A escala vertical usa ADC de 0 a 4095. Antes de declarar 10 mm/mV, sera necessario calibrar ganho e offset do AD8232 e do ADC do ESP32.

## 2. Pacotes de 50 amostras

O ESP32 envia 50 amostras por mensagem, ou uma mensagem a cada 200 ms. Isso reduz o overhead de MQTT/TLS em relacao a 250 mensagens por segundo sem prejudicar uma demonstracao ao vivo.

Cada pacote contem versao, dispositivo, sequencia, instante inicial, frequencia, estado dos eletrodos e amostras. O backend reconstroi os instantes com `t0_ms + indice * 1000 / fs_hz`.

## 3. MQTT com TLS

O firmware usa `WiFiClientSecure` e valida a CA raiz do HiveMQ Cloud. Nao usamos `setInsecure()`. O relogio do ESP32 e sincronizado por NTP antes da conexao TLS.

```text
cardiosense/v1/devices/{device_id}/ecg
cardiosense/v1/devices/{device_id}/status
```

O status usa mensagem retida e Last Will `offline`. O ECG usa QoS 0 para evitar bloqueios durante a aquisicao. Perdas sao detectadas pelo campo `seq`. Alertas futuros devem usar topico separado com QoS 1.

## 4. Credenciais separadas

O usuario do ESP32 publica apenas nos topicos do proprio dispositivo. O usuario do backend assina `cardiosense/v1/devices/+/ecg`. O navegador nunca recebe credenciais MQTT; o backend retransmite dados por WebSocket.

## 5. InfluxDB

O backend grava a medicao `ecg`, tag `device_id`, campo inteiro `adc` e campos booleanos de origem e eletrodos. O cliente oficial agrupa escritas. O banco pode ficar desativado no primeiro teste deixando `INFLUX_*` vazio.

## 6. MIT-BIH

A MIT-BIH Arrhythmia Database possui 48 registros de meia hora, duas derivacoes e anotacoes. Foi digitalizada a 360 Hz. Para comparar com o ESP32 a 250 Hz:

1. selecionar derivacao compativel;
2. aplicar a mesma faixa de filtragem;
3. reamostrar 360 Hz para 250 Hz com filtro anti-alias;
4. normalizar janelas sem apagar a morfologia;
5. separar pacientes entre treino e teste;
6. manter a classificacao como resultado experimental, nunca diagnostico.
