# CardioSense IoT

Prototipo academico de ECG de uma derivacao com ESP32, AD8232, MQTT/TLS, series temporais e dashboard web.

## Estrutura

- `CardioSense_AD8232_Test`: teste pelo Serial Plotter.
- `CardioSense_MQTT`: firmware Wi-Fi e HiveMQ Cloud.
- `backend`: MQTT, InfluxDB e dashboard JavaScript.
- `docs/ARQUITETURA_MQTT.md`: explicacao das decisoes.

## Broker MQTT em nuvem (EMQX Cloud Serverless)

O HiveMQ Cloud Serverless citado na proposta deixou de aceitar novos clusters e sera encerrado em 31/12/2026. Para o prototipo, usamos EMQX Cloud Serverless, que possui cota gratuita e MQTT/TLS compativel.

1. Crie um deployment Serverless com limite mensal de gasto em zero.
2. Em `Access Control > Client Authentication`, crie um usuario do dispositivo e outro para o backend.
3. Copie o host completo, a porta TLS `8883` e baixe o certificado CA na pagina Overview.
4. Copie `CardioSense_MQTT/config.h.example` para `CardioSense_MQTT/config.h` e preencha Wi-Fi, host, credenciais e CA raiz.
5. Instale `PubSubClient` pelo Gerenciador de Bibliotecas do Arduino IDE.
6. Grave `CardioSense_MQTT.ino`.

O firmware atual está configurado para entrada do AD8232. Teste com um simulador de ECG, sem conectar eletrodos ao corpo: uma bateria não comprova isolamento médico.

## Backend e dashboard

```powershell
cd backend
Copy-Item .env.example .env
npm install
npm start
```

Preencha no `.env` o usuario do backend e abra `http://localhost:3000`. O endpoint `/api/health` mostra MQTT, ultimo pacote e InfluxDB.

Para testar sem nuvem, mantenha `MOCK_MODE=true`. A pagina recebera um ECG sintetico pelo mesmo WebSocket usado pelos pacotes MQTT. Ao configurar o HiveMQ, altere para `MOCK_MODE=false`.

## InfluxDB Cloud

Crie um bucket `cardiosense` e um token limitado a escrita. Preencha `INFLUX_URL`, `INFLUX_TOKEN`, `INFLUX_ORG` e `INFLUX_BUCKET` no `.env`.

## Hospedagem no Render

O arquivo `render.yaml` publica o backend e o dashboard como um unico Web Service. As senhas e tokens marcados com `sync: false` devem ser informados na tela do Render e nunca enviados ao GitHub.

## Seguranca

- Nao versionar `config.h` nem `.env`.
- Nao expor credenciais MQTT no navegador.
- Nao usar `setInsecure()` no firmware final.
- Nao conectar eletrodos ao corpo com equipamentos ligados a rede eletrica.
- O prototipo nao e equipamento medico e nao realiza diagnostico.
