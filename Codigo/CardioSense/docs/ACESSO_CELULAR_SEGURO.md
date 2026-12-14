# Acesso pelo celular com segurança — avaliação

Situação atual (código desta cópia): contas, histórico, análise de arquivos, Assistente e configuração dos conectores só respondem a pedidos que chegam pelo *loopback* do próprio computador, com `Host` local e `Origin` igual à página. Pela rede, só o painel em modo simulado (`MOCK_MODE=true`) aparece. Nenhuma das opções abaixo foi habilitada nem testada com um celular real nesta revisão.

## Por que não basta abrir a porta na rede local

- O tráfego seria HTTP sem criptografia: senha, cookie de sessão, ECG e respostas da IA trafegariam legíveis na rede Wi-Fi.
- O cookie `cs_session` não tem `Secure` (não há HTTPS), e não há proteção contra força bruta distribuída nem limite por conta, apenas por IP.
- O Assistente consome créditos de API: qualquer aparelho da rede poderia gerar custo.
- Por isso a decisão foi **não** liberar a rede local insegura.

## Opções avaliadas

| Opção | Criptografia | Quem alcança o servidor | Esforço | Observações |
|---|---|---|---|---|
| A. VPN privada (Tailscale ou WireGuard) + HTTPS da própria VPN | Sim (WireGuard) e TLS | Só aparelhos autorizados na VPN | Baixo/médio | **Recomendada.** Exige as mudanças de código da seção seguinte. |
| B. Túnel SSH do celular (ex.: Termux, `ssh -L 3000:localhost:3000`) | Sim (SSH) | Quem tem a chave SSH | Médio para o usuário | Funciona **sem mudar o código**: para o servidor, o pedido chega pelo loopback com `Host: localhost`. Exige servidor SSH no computador e cuidado com as chaves. |
| C. Proxy reverso HTTPS na rede local (Caddy/nginx com certificado) | TLS | Toda a rede local | Médio | Ainda expõe a página à rede; precisa de autenticação forte e das mudanças abaixo. |
| D. Publicar na internet (Render) | TLS | Qualquer pessoa | Alto | Não recomendado para dados de saúde neste protótipo; exige revisão completa de segurança e privacidade (LGPD). |
| E. Liberar `BIND_HOST=0.0.0.0` sem TLS | Não | Toda a rede | Mínimo | **Rejeitada.** |

## Mudanças necessárias para A ou C (não implementadas)

1. `TRUSTED_HOSTS` explícito (ex.: `cardiosense.tail1234.ts.net`) no lugar da verificação "somente loopback"; recusar qualquer outro `Host`/`Origin`.
2. Exigir HTTPS (`X-Forwarded-Proto` só de proxy confiável) e cookie `Secure; HttpOnly; SameSite=Strict`.
3. Exigir conta autenticada em **todas** as rotas de dados e no WebSocket (hoje o painel simulado é público).
4. Limite de tentativas por conta e por IP, e bloqueio progressivo.
5. Assistente e `/api/ai/config` restritos a uma conta administradora, com limite de uso para evitar custo.
6. Registro de auditoria de acesso e revisão de privacidade dos dados de saúde.

Até essas mudanças existirem, a única forma segura de usar pelo celular sem mudar código é a **opção B** (túnel SSH), e ainda assim apenas para o próprio usuário do computador.
