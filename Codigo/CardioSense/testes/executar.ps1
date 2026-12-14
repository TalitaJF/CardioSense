# Testes isolados: não utiliza os bancos ou credenciais reais do CardioSense.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$name = 'cardiosense-teste-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$testPassword = [guid]::NewGuid().ToString('N')
$previousTestUrl = $env:CARDIOSENSE_TEST_DATABASE_URL
$created = $false
try {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Instale e inicie o Docker Desktop.' }
  if (-not (Test-Path (Join-Path $root 'backend/node_modules/express'))) { throw 'Instale as dependências do backend antes dos testes: cd backend; npm install' }
  docker info --format '{{.ServerVersion}}' *> $null
  if ($LASTEXITCODE -ne 0) { throw 'O Docker Desktop não está disponível.' }
  Write-Host 'Iniciando PostgreSQL descartável para os testes...'
  docker run --detach --rm --name $name --publish '127.0.0.1::5432' --env 'POSTGRES_USER=teste' --env "POSTGRES_PASSWORD=$testPassword" --env 'POSTGRES_DB=cardiosense_test' postgres:16-alpine | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Não foi possível iniciar o banco temporário.' }
  $created = $true
  $ready = $false
  for ($i = 0; $i -lt 45; $i++) {
    docker exec $name pg_isready -U teste -d cardiosense_test *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { throw 'O banco de teste não ficou pronto.' }
  $mapping = docker port $name 5432/tcp
  if ($mapping -notmatch '127\.0\.0\.1:(\d+)') { throw 'Não foi possível identificar a porta isolada do teste.' }
  $port = $Matches[1]
  $env:CARDIOSENSE_TEST_DATABASE_URL = "postgresql://teste:$testPassword@127.0.0.1:$port/cardiosense_test"
  # pg_isready dentro do contêiner pode responder durante a inicialização provisória;
  # confirme também uma conexão pela mesma porta que o backend utilizará.
  $connected = $false
  $pgModule = (Join-Path $root 'backend/node_modules/pg').Replace('\', '/')
  for ($i = 0; $i -lt 20; $i++) {
    node -e "const {Client}=require('$pgModule'); const c=new Client({connectionString:process.env.CARDIOSENSE_TEST_DATABASE_URL,connectionTimeoutMillis:1000}); c.connect().then(()=>c.end()).then(()=>process.exit(0)).catch(()=>process.exit(1));" 2>$null
    if ($LASTEXITCODE -eq 0) { $connected = $true; break }
    Start-Sleep -Seconds 1
  }
  if (-not $connected) { throw 'O PostgreSQL de teste não aceitou conexão na porta local.' }
  node (Join-Path $PSScriptRoot 'perfis.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Os testes de perfis falharam.' }
  node (Join-Path $PSScriptRoot 'lotes.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Os testes dos lotes falharam.' }
  node (Join-Path $PSScriptRoot 'conectores.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Os testes dos conectores falharam.' }
  node --test (Join-Path $PSScriptRoot 'chat_isolamento.test.cjs') (Join-Path $PSScriptRoot 'dispositivos.test.cjs')
  if ($LASTEXITCODE -ne 0) { throw 'Os testes da interface falharam.' }
  Write-Host 'Todos os testes passaram.'
} finally {
  $env:CARDIOSENSE_TEST_DATABASE_URL = $previousTestUrl
  if ($created) { docker stop $name *> $null }
}
