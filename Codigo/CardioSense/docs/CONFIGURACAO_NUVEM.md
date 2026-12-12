# Configuracao da nuvem do CardioSense

## 1. EMQX Cloud Serverless

1. Acesse `https://cloud.emqx.com/` e crie uma conta.
2. Crie um **Serverless Deployment**. Mantenha o limite mensal de gasto em **0** para que o deployment pare, em vez de gerar cobranca, caso a cota gratuita seja ultrapassada.
3. Na pagina **Overview**, anote somente o host MQTT e a porta TLS. Use o host completo, nunca o endereco IP. Baixe tambem o certificado CA em formato PEM.
4. Em **Access Control > Client Authentication**, habilite a autenticacao por senha com a base interna e crie dois usuarios:
   - `cardiosense-esp32-01`: usado somente no ESP32;
   - `cardiosense-backend`: usado somente pelo Node.js.
5. Durante o primeiro teste academico, ambos podem usar as permissoes padrao. Depois do teste, restrinja o ESP32 a publicar no proprio topico e o backend a assinar os topicos do CardioSense.

Nao use o broker publico `broker.emqx.io` para sinais de ECG: qualquer pessoa poderia assinar os topicos.

## 2. Configuracao local sem expor senhas

### Backend

No PowerShell, dentro da pasta `backend`:

```powershell
Copy-Item .env.example .env
notepad .env
```

Preencha:

```text
MOCK_MODE=false
MQTT_HOST=host-completo-mostrado-no-emqx
MQTT_PORT=8883
MQTT_USER=cardiosense-backend
MQTT_PASSWORD=sua-senha-do-backend
```

O arquivo `.env` e ignorado pelo Git.

### ESP32

Copie `CardioSense_MQTT/config.h.example` para `CardioSense_MQTT/config.h`. Preencha o Wi-Fi, o mesmo host, o usuario `cardiosense-esp32-01`, sua senha e cole todo o certificado CA entre as linhas `BEGIN CERTIFICATE` e `END CERTIFICATE`.

## 3. Teste MQTT antes do ESP32

Execute:

```powershell
cd backend
npm start
```

Abra `http://localhost:3000/api/health`. O campo `mqtt.connected` deve ficar `true`. O dashboard continuara sem onda ate o ESP32 publicar dados; isso e esperado.

## 4. InfluxDB

O InfluxDB e opcional no primeiro teste. Primeiro confirme que o ECG chega ao dashboard. Depois:

1. Crie uma conta no InfluxDB Cloud.
2. Crie o bucket `cardiosense`, inicialmente com retencao de 30 dias.
3. Crie um token com permissao somente de escrita nesse bucket.
4. Copie URL, organizacao, bucket e token para `backend/.env`.
5. Reinicie `npm start` e confira `/api/health`.

O token fica apenas no backend. Ele nunca deve ser colocado no ESP32 nem no JavaScript enviado ao navegador.
