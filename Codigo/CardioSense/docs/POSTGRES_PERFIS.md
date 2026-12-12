# Perfis locais no PostgreSQL

Neste computador, foi criado um PostgreSQL dedicado em Docker na porta local 55432. A configuração do backend principal já aponta para ele, e os dados permanecem no volume Docker `cardiosense_cardiosense_pgdata`. Para iniciar banco e classificador, execute `docker compose up -d` na pasta `C:\Users\talit\Documents\ChatGPT\CardioSense`. Guarde os arquivos `.env` e `.env.postgres` em local privado e nunca os inclua no ZIP. Não execute `docker compose down -v`, pois isso remove o volume com os dados.

As instruções a seguir servem para configurar outro PostgreSQL dedicado manualmente, caso necessário.

Crie um banco e usuário PostgreSQL dedicados ao CardioSense, sem reutilizar a conta administrativa de outro aplicativo. Defina uma senha forte fora do chat. O usuário precisa de permissão para criar e usar tabelas no banco próprio. Execute as configurações de acordo com a sua instalação do PostgreSQL.

No arquivo `backend/.env` já existente, **adicione** uma linha com este formato, substituindo pelos valores do banco dedicado, sem apagar nem sobrescrever as demais configurações:

```env
DATABASE_URL=postgresql://USUARIO:SENHA@127.0.0.1:5432/NOME_DO_BANCO
```

Se o servidor usar outra porta, substitua `5432`. Caracteres especiais em usuário e senha devem usar codificação percentual própria de URLs. Não compartilhe o arquivo `.env`, não coloque a senha no código nem a inclua no ZIP. Reinicie o backend. Ele cria as tabelas com prefixo `cs_` no banco configurado e não apaga as existentes.

O cadastro local exige usuário e senha. As contas, sessões e alertas ficam no PostgreSQL; o ECG ainda não é associado automaticamente ao usuário. A API de contas está restrita ao computador servidor e confere a origem. O visitante não grava os alertas. A edição do perfil ainda não foi implementada; o botão de perfil encerra a sessão. O acesso a perfis pelo celular requer autenticação e transporte seguro adicionais.

Faça backup do banco antes de usá-lo com informações importantes. O sistema é um protótipo educacional e não deve ser tratado como ambiente pronto para informações reais de saúde.
