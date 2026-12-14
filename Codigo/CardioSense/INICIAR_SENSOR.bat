@echo off
setlocal
rem Inicia o CardioSense recebendo o ECG real do ESP32 pelo MQTT.
rem As credenciais do broker sao lidas de backend\.env (MQTT_HOST, MQTT_USER, MQTT_PASSWORD).
cd /d "%~dp0backend"
where node >nul 2>nul
if errorlevel 1 (
  echo Instale o Node.js LTS pelo site oficial https://nodejs.org/ e tente novamente.
  pause
  exit /b 1
)
if not exist .env (
  echo Arquivo backend\.env nao encontrado. Copie backend\.env.example para backend\.env e preencha o MQTT.
  pause
  exit /b 1
)
if not exist node_modules\express (
  echo Instalando dependencias do projeto...
  call npm install
  if errorlevel 1 (
    echo Falha ao instalar dependencias. Verifique sua conexao com a internet.
    pause
    exit /b 1
  )
)
rem Garante o modo real, mesmo que o .env tenha MOCK_MODE=true.
set "MOCK_MODE=false"
rem Classificacao experimental do sinal do sensor.
set "CLASSIFY_SENSOR_SIMULATOR=true"
rem LEDs do ESP32: verde = normal, vermelho = anormal (leitura experimental, sem valor diagnostico).
set "LED_COMMANDS_ENABLED=true"
rem Classificador novo (atributos de ritmo e forma) em uma janela separada, na porta 8010.
set "CLASSIFIER_PORT=8010"
set "CLASSIFIER_URL=http://127.0.0.1:8010"
where python >nul 2>nul
if errorlevel 1 (
  echo Python nao encontrado: o painel abre, mas sem classificacao.
) else (
  start "CardioSense - classificador" /min /d "%~dp0ml" python -u classifier_service.py
)
echo.
echo Modo sensor real: aguardando o ESP32 pelo MQTT.
echo Procure abaixo as linhas "MQTT conectado" e "Primeiro pacote recebido".
echo Mantenha esta janela aberta enquanto estiver usando o painel.
echo.
node src/server.js
pause
