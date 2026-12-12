# CardioSense local: serviços e limites

O Docker Compose fornecido inicia o classificador, com os 80 protótipos montados como arquivo de leitura e porta 18000 local, e um PostgreSQL dedicado na porta 55432 local, com volume persistente. O backend Node.js e o conector Codex permanecem no Windows. O broker MQTT e o InfluxDB configurados podem estar na nuvem.

1. Inicie Docker Desktop e execute `docker compose up -d --build` na pasta do projeto.
2. Configure `CLASSIFIER_URL=http://127.0.0.1:18000` em `backend/.env` ou na sessão do terminal. Não sobrescreva as credenciais existentes.
3. Para persistir perfis, configure uma conta e banco PostgreSQL dedicados conforme `docs/POSTGRES_PERFIS.md`.
4. No diretório `backend`, execute `npm install` e `npm start`. Em modo real o servidor fica restrito ao próprio computador por padrão. O modo simulado não grava no InfluxDB, a menos que haja opt-in explícito e um bucket separado.
5. Teste o conector no computador servidor. O Codex usa a autenticação local do Windows e requer internet; não compartilhe a autenticação com o contêiner.

Gravação Influx é agrupada por até 5 segundos, com limite de 10 mil pontos que pode disparar lote antes. O estado `influx_enabled` mostra apenas configuração; `influx_writes_ok`, `influx_write_errors` e `influx_last_write_at` informam os retornos de escrita no processo atual. O script `node scripts/check-influx.js` grava um ponto de teste identificado e tenta lê-lo; requer permissões de escrita e leitura no token. O buffer é em memória e pode ser perdido em uma queda.

As contas locais e alertas ficam no PostgreSQL apenas após a configuração. Alertas dependem da página autenticada aberta; ECG ainda não é vinculado automaticamente ao usuário. Dados sensíveis não estão prontos para uso real: faltam proteção abrangente, transporte seguro, acesso autenticado ao sinal e backups. O backend em modo real não deve ser exposto à rede só alterando `BIND_HOST`.

O hardware e a classificação física não foram validados; usar exclusivamente simulador de ECG. Consulte `docs/BASE_E_DERIVACOES.md`.
