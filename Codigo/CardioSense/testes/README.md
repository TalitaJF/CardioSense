# Testes repetíveis do CardioSense

No PowerShell, na pasta do projeto, execute:

```powershell
powershell -ExecutionPolicy Bypass -File .\testes\executar.ps1
```

É necessário ter Node.js, as dependências do backend instaladas e Docker Desktop em execução. O primeiro uso pode baixar a imagem PostgreSQL. O script cria um contêiner PostgreSQL isolado com banco e senha descartáveis, executa testes e para o contêiner ao finalizar. Ele não altera nem usa o PostgreSQL real ou o InfluxDB em nuvem.

Os testes cobrem cadastro, login, limite de tentativas, isolamento entre contas, alertas, rejeição de origem externa, encerramento da sessão, origem do WebSocket, agrupamento de amostras do backend em lotes de cinco segundos, isolamento do chat, contexto enviado ao assistente (trecho e histórico somente com autorização), conectores de IA (lista de modelos, chaves nunca expostas, validação de origem, modelo e anexos, usando APIs falsas locais), histórico de ECG por conta com exclusão e separação dos sinais de dispositivos. Os dados usados são artificiais. O teste de lote inicializa um backend temporário em modo simulado e uma API Influx falsa, ambos locais.

Estes testes não validam o sensor, a classificação clínica, a segurança elétrica nem a conexão real ao InfluxDB. Para verificar a conexão real separadamente, consulte `docs/EXECUCAO_LOCAL.md`.

## Dependências Python e PDF

`conectores.mjs` usa o Python de `PYTHON_BIN` (padrão `python`). Se `pypdf` estiver instalado, confere a extração de texto de um PDF fictício; se não estiver, confere que o servidor informa `pdf_available: false` e recusa PDFs com a instrução de instalação. Para testar num ambiente limpo:

```powershell
python -m venv $env:TEMP\cs-venv
& $env:TEMP\cs-venv\Scripts\python.exe -m pip install -r backend\requirements.txt
$env:PYTHON_BIN = "$env:TEMP\cs-venv\Scripts\python.exe"; node testes\conectores.mjs
```

`conectores.mjs` também confere: token de administrador exigido para configurar/consultar; redirecionamentos recusados (um provedor falso responde 307 para um segundo servidor local, que não pode receber nenhum pedido nem chave); hosts não oficiais ignorados sem `AI_ALLOW_CUSTOM_BASE_URL` e marcados como personalizados com ele. `chat_isolamento.test.cjs` confere que as sugestões e o formulário não enviam nada sem permissão e, com uma leitura de histórico lenta controlada por Promise, que trocar de agente, de destino ou de modelo durante a espera não desvia o envio. `conectores.mjs` confere que o servidor recusa (409) destino não confirmado.

Os testes de conectores usam APIs falsas locais e chaves fictícias: não comprovam o funcionamento com OpenAI, Anthropic ou Codex reais.
