# CardioSense no computador e no celular

Este pacote inicia uma demonstração em rede local, com sinal simulado e sem gravar no InfluxDB. Não use dados pessoais ou de saúde reais nesta demonstração: não há login nem controle de acesso ao painel.

1. Instale o Node.js LTS no computador: https://nodejs.org/.
2. Extraia o ZIP e execute `INICIAR_DEMONSTRACAO.bat`. Na primeira vez, ele instalará dependências pela internet.
3. Mantenha a janela aberta. No computador, abra http://localhost:3010.
4. Conecte o celular à mesma rede Wi-Fi. Na janela do computador, procure o endereço IPv4 da rede usada e abra no celular `http://ENDERECO:3010` (por exemplo, `http://192.168.1.20:3010`). `localhost` no celular aponta para o próprio celular.
5. Se não conectar, verifique se a rede permite comunicação entre dispositivos e se o firewall permite acesso à porta 3010. Redes públicas ou de faculdade podem bloquear acesso entre aparelhos.

Fechar a janela encerra o site. O navegador do celular exige permissão de câmera e, geralmente, conexão HTTPS para acessar a câmera; esta versão ainda não implementa câmera nem anexos.

## Conector de IA

O chat funciona somente no computador servidor. Ele usa o Codex instalado e autenticado nesse computador; não é necessário inserir chave de API. As mensagens e as últimas respostas da aba são enviadas ao serviço do Codex. O assistente não acessa automaticamente perfil, ECG, alertas, arquivos ou câmera. Não envie dados pessoais ou de saúde sem considerar essa transferência.

O classificador Python e o modelo podem ser iniciados separadamente seguindo `ml/README.md`; o gráfico simulado funciona sem ele.
