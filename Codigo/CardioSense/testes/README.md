# Testes repetíveis do CardioSense

No PowerShell, na pasta do projeto, execute:

```powershell
powershell -ExecutionPolicy Bypass -File .\testes\executar.ps1
```

É necessário ter Node.js, as dependências do backend instaladas e Docker Desktop em execução. O primeiro uso pode baixar a imagem PostgreSQL. O script cria um contêiner PostgreSQL isolado com banco e senha descartáveis, executa testes e para o contêiner ao finalizar. Ele não altera nem usa o PostgreSQL real ou o InfluxDB em nuvem.

Os testes cobrem cadastro, login, limite de tentativas, isolamento entre contas, alertas, rejeição de origem externa, encerramento da sessão, origem do WebSocket, agrupamento de amostras do backend em lotes de cinco segundos, isolamento do chat e separação dos sinais de dispositivos. Os dados usados são artificiais. O teste de lote inicializa um backend temporário em modo simulado e uma API Influx falsa, ambos locais.

Estes testes não validam o sensor, a classificação clínica, a segurança elétrica nem a conexão real ao InfluxDB. Para verificar a conexão real separadamente, consulte `docs/EXECUCAO_LOCAL.md`.
