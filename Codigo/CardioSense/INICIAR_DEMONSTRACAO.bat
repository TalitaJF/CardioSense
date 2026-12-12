@echo off
setlocal
cd /d "%~dp0backend"
where node >nul 2>nul
if errorlevel 1 (
  echo Instale o Node.js LTS pelo site oficial https://nodejs.org/ e tente novamente.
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
set "PORT=3010"
set "MOCK_MODE=true"
set "INFLUX_TOKEN="
echo.
echo Abra no computador: http://localhost:3010
echo Para abrir no celular na mesma rede, use o endereco IPv4 deste computador e a porta 3010.
echo Os dados gerados nesta demonstracao nao sao ECG real e nao sao gravados no InfluxDB.
echo Mantenha esta janela aberta enquanto estiver usando o painel.
echo.
ipconfig | findstr /i "IPv4"
echo.
node src/server.js
pause
