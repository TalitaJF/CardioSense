const canvas = document.querySelector('#ecg');
const ctx = canvas.getContext('2d');
const connection = document.querySelector('#connection');
const sampleRate = document.querySelector('#sampleRate');
const deviceId = document.querySelector('#deviceId');
const leads = document.querySelector('#leads');
const classification = document.querySelector('#classification');
const scale = document.querySelector('#scale');
const scaleValue = document.querySelector('#scaleValue');

// <chat> ——— Assistente e conectores ———
// A conversa fica só nesta página; uma troca de conta apaga tudo (ver limparChat).
const historicoChat = [];
let geracaoChat = 0;
let requisicaoChat = null;
let provedores = [];            // Vindo de /api/ai/status: nomes, modelos e disponibilidade, nunca chaves.
let agente = lerAgente();       // { provider, model } escolhido em Conectores.
let conectorDisponivel = false;
let anexoAtual = null;          // { nome, type, data(base64) }
let anexoProcessando = false;
let pdfServidor = true;          // O servidor informa se consegue ler PDF (pypdf instalado).    // Evita enviar antes de o anexo ficar pronto.
let autorizacaoHistorico = false;
// Agentes para os quais a pessoa permitiu o envio nesta sessão da página (zera ao trocar de conta).
// Permissões de envio: valem para um agente E um destino exatos (se o destino mudar, pede de novo).
const consentimentos = new Set();
const chaveConsentimento = (p) => (p ? `${p.id}\n${p.destination || ''}` : '');
const temConsentimento = (p) => Boolean(p) && consentimentos.has(chaveConsentimento(p));
let ultimoTrecho = null;        // Último trecho exibido (arquivo/base), já normalizado.
// Nomes amigáveis só para exibição; a lista de modelos permitidos continua vindo do servidor.
const NOMES_MODELO = { padrao: 'Modelo padrão do Codex', sonnet: 'Sonnet (mais recente)', opus: 'Opus (mais recente)', haiku: 'Haiku (mais recente)', 'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-haiku-5-5': 'Claude Haiku 5.5' };

function lerAgente() {
  try {
    const valor = JSON.parse(localStorage.getItem('cardiosense.agente') || 'null');
    return valor && typeof valor.provider === 'string' && typeof valor.model === 'string' ? valor : null;
  } catch { return null; }
}
function salvarAgente() {
  try { if (agente) localStorage.setItem('cardiosense.agente', JSON.stringify(agente)); else localStorage.removeItem('cardiosense.agente'); } catch { /* armazenamento indisponível */ }
}
const nomeModelo = (m) => NOMES_MODELO[m] || m;

// Uma troca de usuário não deve reutilizar nem exibir a conversa anterior.
function limparChat() {
  geracaoChat += 1;
  requisicaoChat?.abort();
  requisicaoChat = null;
  historicoChat.length = 0;
  consentimentos.clear();
  if (typeof tokenAdmin !== 'undefined') tokenAdmin = '';
  document.querySelector('#mensagens').replaceChildren();
  document.querySelector('#chatInput').value = '';
  document.querySelector('#chatIntro').hidden = false;
  const feedback = document.querySelector('#chatFeedback');
  feedback.textContent = '';
  feedback.className = 'chat-feedback';
  removerAnexo();
  document.querySelector('#chatSend').disabled = !conectorDisponivel;
}

function provedorAtual() { return provedores.find((p) => p.id === agente?.provider) || null; }

// Recalcula o estado do Assistente a partir da escolha atual, sem consultar o servidor.
function aplicarEstadoConector() {
  const provedor = provedorAtual();
  if (provedor && !provedor.models.includes(agente.model)) { agente = { provider: provedor.id, model: provedor.models[0] || '' }; salvarAgente(); }
  conectorDisponivel = Boolean(provedor?.available);
  // Antes do primeiro envio a um agente, a pessoa confirma para onde vão os dados.
  const precisaPermissao = conectorDisponivel && !temConsentimento(provedor);
  const aviso = document.querySelector('#consentimento');
  aviso.hidden = !precisaPermissao;
  if (precisaPermissao) {
    document.querySelector('#consentimentoTexto').textContent = `Sua mensagem, o anexo e os itens marcados acima do campo serão enviados para ${provedor.destination}. Do ECG vão só 2 s por trecho.`;
    document.querySelector('#consentir').textContent = `Permitir envio para ${provedor.label}`;
  }
  // O estado da conexão aparece uma vez só (barra superior); aqui fica apenas o agente e o modelo.
  document.querySelector('#agenteNome').textContent = provedor ? `${provedor.label} · ${nomeModelo(agente.model)}` : 'Escolher agente';
  document.querySelector('#aiChatStatus').textContent = conectorDisponivel ? 'Como posso ajudar?' : provedor ? `${provedor.label} indisponível` : 'Escolha um agente para começar';
  document.querySelector('#chatHint').textContent = conectorDisponivel
    ? 'Tire dúvidas sobre o traçado, os eventos da sessão ou um documento.'
    : provedor ? (provedor.help || 'O agente não está disponível neste computador.') : 'Abra Conectores e selecione Codex, OpenAI ou Claude.';
  document.querySelector('#chatIntro').className = conectorDisponivel ? 'empty-chat' : 'empty-chat off';
  const bloqueado = !conectorDisponivel || precisaPermissao;
  document.querySelector('#chatInput').disabled = bloqueado;
  document.querySelector('#chatSend').disabled = bloqueado || Boolean(requisicaoChat);
  document.querySelector('#abrirAnexos').disabled = bloqueado;
  document.querySelectorAll('.suggestion').forEach((b) => { b.disabled = bloqueado; });
  renderConectores();
  renderMenuAgente();
}

// Seletor de agente e modelo no próprio campo de mensagem (como um seletor de modelo).
function renderMenuAgente() {
  const menu = document.querySelector('#menuAgente');
  if (!menu?.append || !document.createElementNS) return;
  menu.replaceChildren();
  const disponiveis = provedores.filter((p) => p.available && p.models.length);
  for (const p of disponiveis) {
    menu.append(h('p', { class: 'popover-label', text: p.label }));
    for (const m of p.models) {
      const ativo = agente?.provider === p.id && agente.model === m;
      menu.append(h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(ativo), class: ativo ? 'ativo' : '', onclick: () => {
        agente = { provider: p.id, model: m }; salvarAgente(); fecharMenus(); aplicarEstadoConector();
        document.querySelector('#chatInput')?.focus?.();
      } }, h('span', { text: nomeModelo(m) }), ativo ? h('span', { class: 'popover-check', 'aria-hidden': 'true', text: '✓' }) : null));
    }
  }
  if (!disponiveis.length) menu.append(h('p', { class: 'popover-empty', text: 'Nenhum agente disponível neste computador.' }));
  menu.append(h('hr'), h('button', { type: 'button', role: 'menuitem', text: 'Gerenciar conectores', onclick: () => { fecharMenus(); location.hash = 'conectores'; } }));
}
function fecharMenus(focar = null) {
  for (const [menu, botao] of [['#menuAnexos', '#abrirAnexos'], ['#menuAgente', '#agenteAtual']]) {
    const m = document.querySelector(menu); if (m) m.hidden = true;
    document.querySelector(botao)?.setAttribute('aria-expanded', 'false');
  }
  if (focar) document.querySelector(focar)?.focus?.();
}

async function verificarConector() {
  try {
    const status = await (await fetch('/api/ai/status')).json();
    provedores = Array.isArray(status.providers) ? status.providers : [];
    pdfServidor = status.pdf_available !== false;
    configInterface = { ativa: status.ui_config === true, motivo: status.ui_config_reason || '' };
    const dicaDoc = document.querySelector('#opcaoDocumento small');
    if (dicaDoc) dicaDoc.textContent = pdfServidor ? 'PDF, TXT ou imagem até 3 MB' : 'TXT ou imagem até 3 MB (PDF indisponível no servidor)';
    document.querySelector('#conectoresErro').textContent = '';
  } catch {
    provedores = [];
    document.querySelector('#conectoresErro').textContent = 'Servidor sem resposta. Recarregue a página.';
  }
  aplicarEstadoConector();
}

const ICONES_PROVEDOR = { claudecli: '#i-brain', codex: '#i-terminal', openai: '#i-spark', anthropic: '#i-brain' };
// Estado da tela Conectores preservado entre redesenhos (a chave digitada nunca é guardada).
let configAberta = null;
// Token de administrador: digitado pela pessoa, mantido só nesta página (nunca em localStorage).
let tokenAdmin = '';
let configInterface = { ativa: false, motivo: '' };
const modelosConsultados = {};
const rascunhoModelos = {};
const mensagemConfig = {};
function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.filter(Boolean));
  return el;
}
async function aiApi(rota, corpo) {
  const resposta = await fetch(`/api/ai/${rota}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CardioSense-Admin': tokenAdmin }, body: JSON.stringify(corpo) });
  const dados = await resposta.json().catch(() => ({}));
  if (resposta.status === 401) { tokenAdmin = ''; setTimeout(renderConectores, 0); }
  if (!resposta.ok) throw new Error(dados.error || 'Não foi possível concluir.');
  return dados;
}
function atualizarProvedor(novo) {
  provedores = provedores.map((p) => (p.id === novo.id ? novo : p));
  aplicarEstadoConector();
}
const SITUACAO_MODELO = { confirmado: ' · confirmado', 'não encontrado': ' · não encontrado' };
const ORIGEM_CHAVE = { servidor: 'no servidor (variável de ambiente)', interface: 'definida pela interface (memória do servidor)' };

function painelConfig(p) {
  const id = p.id;
  const aviso = h('p', { class: `config-msg${mensagemConfig[id]?.erro ? ' erro' : ''}`, role: 'status', text: mensagemConfig[id]?.texto || '' });
  const definirMsg = (texto, erro = false) => { mensagemConfig[id] = { texto, erro }; aviso.textContent = texto; aviso.className = `config-msg${erro ? ' erro' : ''}`; };
  const painel = h('div', { class: 'config-panel', id: `config-${id}` });
  // Alterações valem para o servidor inteiro (todas as contas e abas): exigem o token de administrador.
  if (!tokenAdmin) {
    const campoToken = h('input', { id: `token-${id}`, type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Token definido em AI_ADMIN_TOKEN' });
    painel.append(
      h('label', { for: `token-${id}`, class: 'config-label', text: 'Token de administrador' }), campoToken,
      h('p', { class: 'config-note', text: 'A configuração vale para todo o servidor. O token fica só nesta página e é esquecido ao recarregar ou trocar de conta.' }),
      h('div', { class: 'config-actions' }, h('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Usar token', onclick: () => { tokenAdmin = campoToken.value.trim(); campoToken.value = ''; mensagemConfig[id] = null; renderConectores(); } })),
      aviso,
    );
    return painel;
  }
  painel.append(h('div', { class: 'config-actions' }, h('span', { class: 'config-note', text: 'Token de administrador informado nesta página.' }), h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Esquecer token', onclick: () => { tokenAdmin = ''; renderConectores(); } })));
  if (id === 'claudecli') {
    painel.append(h('p', { class: 'config-note', text: 'O Claude Code não usa chave de API aqui: faça "claude auth login" no terminal deste computador. O navegador nunca recebe nem envia credenciais da sua conta Claude.' }));
  } else if (id === 'codex') {
    painel.append(h('p', { class: 'config-note', text: 'O Codex não usa chave de API aqui: instale o Codex CLI e execute "codex login" no terminal deste computador; depois reinicie o servidor. O navegador nunca recebe nem envia credenciais do Codex.' }));
  } else {
    const campo = h('input', { id: `chave-${id}`, type: 'password', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'none', placeholder: p.key_source ? 'Substituir a chave atual' : 'Cole a chave da API', maxlength: '400' });
    const salvar = h('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Salvar chave', onclick: async () => {
      const chave = campo.value.trim();
      campo.value = '';
      if (!chave) { definirMsg('Cole a chave antes de salvar.', true); return; }
      salvar.setAttribute('aria-busy', 'true');
      try { const { provider } = await aiApi('config', { provider: id, api_key: chave }); definirMsg('Chave salva na memória do servidor. Ela não volta ao navegador.'); atualizarProvedor(provider); }
      catch (e) { definirMsg(e.message, true); salvar.removeAttribute('aria-busy'); }
    } });
    const acoesChave = h('div', { class: 'config-actions' }, salvar);
    if (p.key_source === 'interface') acoesChave.append(h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Remover chave da interface', onclick: async () => {
      try { const { provider } = await aiApi('config', { provider: id, clear_key: true }); definirMsg('Chave da interface removida.'); atualizarProvedor(provider); } catch (e) { definirMsg(e.message, true); }
    } }));
    painel.append(
      h('label', { for: `chave-${id}`, class: 'config-label', text: 'Chave da API' }), campo,
      h('p', { class: 'config-note', text: 'Enviada só ao servidor local e guardada apenas na memória dele. Ao reiniciar, vale a variável de ambiente.' }),
      acoesChave,
    );
  }
  const area = h('textarea', { id: `modelos-${id}`, rows: '3', spellcheck: 'false', autocapitalize: 'none', placeholder: id === 'codex' ? 'Opcional: modelos extras do Codex, um por linha' : 'Um modelo por linha, exatamente como o provedor nomeia' });
  area.value = rascunhoModelos[id] ?? p.models.filter((m) => m !== 'padrao').join('\n');
  area.addEventListener('input', () => { rascunhoModelos[id] = area.value; });
  const salvarModelos = h('button', { type: 'button', class: 'btn btn-outline btn-sm', text: 'Salvar modelos', onclick: async () => {
    const lista = area.value.split(/[\n,]/).map((m) => m.trim()).filter(Boolean);
    try { const { provider } = await aiApi('config', { provider: id, models: lista }); delete rascunhoModelos[id]; definirMsg(lista.length ? 'Lista de modelos atualizada.' : 'Lista de modelos vazia.'); atualizarProvedor(provider); }
    catch (e) { definirMsg(e.message, true); }
  } });
  const acoesModelos = h('div', { class: 'config-actions' }, salvarModelos);
  if (p.models_source === 'interface') acoesModelos.append(h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Usar lista do servidor', onclick: async () => {
    try { const { provider } = await aiApi('config', { provider: id, reset_models: true }); delete rascunhoModelos[id]; definirMsg('Lista do servidor restaurada.'); atualizarProvedor(provider); } catch (e) { definirMsg(e.message, true); }
  } }));
  if (p.can_verify) acoesModelos.append(h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Consultar modelos', onclick: async (ev) => {
    ev.currentTarget.setAttribute('aria-busy', 'true');
    try { const r = await aiApi('verify', { provider: id }); modelosConsultados[id] = r.available_models; definirMsg(`${r.available_models.length} modelos disponíveis para esta chave.`); atualizarProvedor(r.provider); }
    catch (e) { definirMsg(e.message, true); renderConectores(); }
  } }));
  painel.append(h('label', { for: `modelos-${id}`, class: 'config-label', text: id === 'codex' ? 'Modelos extras (opcional)' : 'Modelos permitidos' }), area, acoesModelos);
  const consultados = modelosConsultados[id];
  if (consultados?.length) {
    const lista = h('div', { class: 'model-picks', role: 'group', 'aria-label': 'Modelos informados pelo provedor' });
    for (const m of consultados.slice(0, 60)) lista.append(h('button', { type: 'button', class: 'model-pick', text: `+ ${m}`, onclick: () => {
      const atuais = area.value.split(/\n/).map((x) => x.trim()).filter(Boolean);
      if (!atuais.includes(m)) { area.value = [...atuais, m].join('\n'); rascunhoModelos[id] = area.value; }
      area.focus();
    } }));
    painel.append(h('p', { class: 'config-note', text: 'Nomes informados pelo provedor para esta chave (clique para adicionar):' }), lista);
  }
  painel.append(aviso);
  return painel;
}

// Conectores compactos: uma linha por agente (ícone, nome, uma frase, um botão).
// Agentes de linha de comando (Claude Code, Codex) são detectados sozinhos; o modelo é escolhido no Assistente.
const DESCRICAO_CURTA = {
  claudecli: 'Converse com o Claude instalado no computador.',
  codex: 'Converse com o Codex instalado no computador.',
  openai: 'Modelos da OpenAI pela API.',
  anthropic: 'Modelos Claude pela API da Anthropic.',
};
const ORDEM_CONECTORES = ['claudecli', 'codex', 'anthropic', 'openai'];
let configAbertaCompacta = null;
let ajudaAberta = null;          // Conector sem acesso cuja orientação está aberta.
let loginTimer = null;
function iconeSvg(href) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'i'); svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', href); svg.append(use);
  return svg;
}
async function iniciarLogin(p) {
  try {
    const r = await fetch('/api/ai/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: p.id }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Não foi possível iniciar o login.');
    p.login_running = true; renderConectores();
    // Confere o login a cada 3 s por até 3 min.
    clearInterval(loginTimer);
    const inicio = Date.now();
    loginTimer = setInterval(async () => {
      await verificarConector();
      const atual = provedores.find((x) => x.id === p.id);
      if (atual?.available || Date.now() - inicio > 180000) clearInterval(loginTimer);
    }, 3000);
  } catch (e) { const nota = document.querySelector('#configNota'); if (nota) nota.textContent = e.message; }
}
function linhaConector(p) {
  const emUso = agente?.provider === p.id && p.available;
  const botao = h('button', { type: 'button', class: `btn btn-outline btn-sm${emUso ? ' connected' : ''}` });
  botao.id = `conectar-${p.id}`;
  if (p.available) {
    botao.setAttribute('aria-pressed', String(emUso));
    botao.setAttribute('aria-label', emUso ? `${p.label} conectado. Clique para desconectar` : `Conectar ${p.label}`);
    botao.append(emUso ? iconeSvg('#i-check') : '', emUso ? 'Conectado' : 'Conectar');
    botao.addEventListener('click', () => {
      agente = emUso ? null : { provider: p.id, model: p.models[0] || '' };
      salvarAgente(); aplicarEstadoConector();
      document.querySelector(`#conectar-${p.id}`)?.focus();
    });
  } else if (p.can_login) {
    // Sempre clicável: se a página de login foi fechada, um novo clique reinicia o login.
    botao.textContent = p.login_running ? 'Entrar de novo' : 'Entrar';
    botao.setAttribute('aria-label', `${p.login_running ? 'Reiniciar o login' : 'Entrar'} na conta do ${p.label}`);
    botao.addEventListener('click', () => iniciarLogin(p));
  } else {
    // Sem acesso ainda: o botão mostra, na própria linha, o que falta para conectar.
    const aberto = ajudaAberta === p.id;
    botao.textContent = 'Conectar';
    botao.setAttribute('aria-expanded', String(aberto));
    botao.setAttribute('aria-controls', `ajuda-${p.id}`);
    botao.addEventListener('click', () => { ajudaAberta = aberto ? null : p.id; renderConectores(); });
  }
  const frase = p.available ? (DESCRICAO_CURTA[p.id] || p.description)
    : p.login_running ? 'Conclua o login no navegador. Fechou a página? Clique em "Entrar de novo".'
    : p.can_login ? p.help : (DESCRICAO_CURTA[p.id] || p.description);
  const li = h('li', { class: `service${emUso ? ' active' : ''}` },
    h('span', { class: 'service-icon', 'aria-hidden': 'true' }, iconeSvg(ICONES_PROVEDOR[p.id] || '#i-spark')),
    h('div', { class: 'service-text' }, h('h2', { text: p.label }), h('p', { text: frase })),
    botao,
  );
  if (!p.available && !p.can_login && ajudaAberta === p.id) li.append(h('p', { class: 'service-help', id: `ajuda-${p.id}`, role: 'status', text: p.help }));
  if (p.editable) {
    const aberto = configAbertaCompacta === p.id;
    li.querySelector('.service-text').append(h('button', { type: 'button', class: 'service-more', 'aria-expanded': String(aberto), text: aberto ? 'Fechar configuração' : 'Configurar', onclick: () => { configAbertaCompacta = aberto ? null : p.id; configAberta = configAbertaCompacta; renderConectores(); } }));
    if (aberto) li.append(h('div', { class: 'service-details' }, painelConfig(p)));
  }
  return li;
}
function renderConectores() {
  const lista = document.querySelector('#listaConectores');
  if (!lista?.append || !document.createElementNS) return;
  const foco = document.activeElement?.id;
  lista.removeAttribute('aria-busy');
  const ordenados = [...provedores].sort((a, b) => ORDEM_CONECTORES.indexOf(a.id) - ORDEM_CONECTORES.indexOf(b.id));
  lista.replaceChildren(...ordenados.map(linhaConector));
  if (!ordenados.length) lista.append(h('li', { class: 'service service-empty', text: 'Nenhum conector disponível.' }));
  const nota = document.querySelector('#configNota');
  if (nota && !nota.textContent) nota.textContent = '';
  if (foco) document.getElementById(foco)?.focus();
}

// ——— Contexto enviado com cada mensagem ———
function trechoAtual() {
  if (typeof fonteEscolhida !== 'undefined' && fonteEscolhida === 'sensor' && typeof points !== 'undefined' && points.length >= 250 && Date.now() - lastPacketAt <= 3000) {
    const amostras = points.slice(-500).map((p) => p.value);
    return { origem: 'Sensor AD8232 (ao vivo)', fs_hz: 250, duracao_s: Math.round(amostras.length / 25) / 10, observacao: 'Últimos segundos recebidos, não um registro completo.', unidade: 'ADC 12 bits (0–4095)', amostras };
  }
  return ultimoTrecho;
}
function atualizarContexto() {
  const trecho = trechoAtual();
  const caixa = document.querySelector('#incluirTrecho');
  const chip = document.querySelector('#chipHistorico');
  const logado = typeof sessaoMonitor !== 'undefined' && Boolean(sessaoMonitor);
  // Sem trecho na tela, com histórico autorizado, o último ECG salvo na conta é usado.
  const usaSalvo = !trecho && logado && autorizacaoHistorico;
  caixa.disabled = !trecho && !usaSalvo;
  // Só aparece o que pode ir junto: sem traçado, o chip some; o histórico aparece apenas quando autorizado.
  caixa.closest?.('label')?.toggleAttribute?.('hidden', caixa.disabled);
  document.querySelector('#rotuloTrecho').textContent = trecho ? `${trecho.nome || trecho.origem} · 2 s` : usaSalvo ? 'Último ECG salvo · 2 s' : 'Sem traçado';
  chip.textContent = 'Histórico';
  chip.className = 'context-chip static on';
  chip.hidden = !(logado && autorizacaoHistorico);
  chip.title = 'Resumo do histórico autorizado. Alterar em Conectores.';
  const caixaAut = document.querySelector('#autorizarHistorico');
  caixaAut.checked = logado && autorizacaoHistorico;
  caixaAut.disabled = !logado;
  document.querySelector('#autorizarHistoricoNota').textContent = !logado ? 'Disponível ao entrar na sua conta.' : autorizacaoHistorico ? 'Histórico e perfil acompanham as mensagens.' : 'Desligado: nada da conta é enviado.';
}
async function montarContexto() {
  const contexto = { aviso: 'Dados de protótipo acadêmico, experimentais e não validados. Não usar para diagnóstico.', fonte_atual: (typeof fonteEscolhida !== 'undefined' && fonteEscolhida) || 'nenhuma' };
  const enviados = [];
  const eventos = (typeof eventosSessao !== 'undefined' ? eventosSessao : []).slice(0, 10).map((m) => String(m).slice(0, 120));
  if (eventos.length) { contexto.eventos_sessao = eventos; enviados.push('eventos da sessão'); }
  let trecho = document.querySelector('#incluirTrecho').checked ? trechoAtual() : null;
  const logado = typeof sessaoMonitor !== 'undefined' && Boolean(sessaoMonitor);
  // Leitura exibida no Monitoramento (resultado experimental, eletrodos e fonte), junto com o traçado.
  const texto = (sel) => (document.querySelector(sel)?.textContent || '').trim();
  const resultadoTela = texto('#classification');
  const codigoStatus = document.querySelector('#classification')?.dataset?.status;
  if (trecho && ['NORMAL', 'ANORMAL'].includes(codigoStatus)) {
    contexto.leitura_atual = { status: codigoStatus, resultado_experimental: resultadoTela, eletrodos: texto('#leads') || null };
  }
  if (autorizacaoHistorico && logado) {
    // Perfil informado pela pessoa (idade, sexo, histórico médico): só com a mesma autorização do histórico.
    try {
      const eu = await perfilApi('me');
      const perfil = Object.fromEntries(Object.entries({ idade: eu.age, sexo: eu.sex, historico_medico: eu.history }).filter(([, v]) => v !== null && v !== undefined && v !== ''));
      if (Object.keys(perfil).length) { contexto.perfil = perfil; enviados.push('perfil'); }
    } catch (e) { if (e.status === 409) throw e; }
    try {
      const { items } = await perfilApi('ecg/list');
      contexto.historico_ecg = items.slice(0, 20).map((i) => ({ arquivo: i.filename, status: ({ normal: 'NORMAL', anormal: 'ANORMAL' })[i.label] || null, janela_analisada_s: i.window_seconds ?? 2, duracao_total_arquivo_s: i.total_seconds ?? null, data: i.created_at }));
      enviados.push(`histórico (${contexto.historico_ecg.length} ${contexto.historico_ecg.length === 1 ? 'registro' : 'registros'})`);
      if (!trecho && document.querySelector('#incluirTrecho').checked && items.length) {
        const { item } = await perfilApi('ecg/latest');
        if (item) trecho = { origem: 'Último ECG salvo na conta', nome: item.filename, fs_hz: 250, duracao_s: 2, duracao_total_arquivo_s: item.total_seconds ?? null, observacao: 'Apenas os primeiros 2 s do arquivo, não o ECG completo.', unidade: 'normalizada (z-score)', amostras: item.samples.map((v) => Math.round(v * 1000) / 1000), resultado_experimental: `semelhante a ${item.label}` };
      }
    } catch (e) { if (e.status === 409) throw e; /* histórico indisponível: não inventa dados */ }
  }
  if (trecho) { contexto.ultimo_trecho = trecho; enviados.unshift(`último trecho (${trecho.nome || trecho.origem}, 2 s)`); }
  if (contexto.leitura_atual) enviados.push('leitura atual');
  return { contexto, enviados };
}

// ——— Anexos: documento ou imagem da câmera ———
function lerBase64(blob) {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject; r.readAsDataURL(blob); });
}
// Converte qualquer imagem (inclusive HEIC no Safari) para JPEG de até 1600 px.
async function imagemParaJpeg(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Não foi possível abrir a imagem.')); i.src = url; });
    const fator = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement('canvas');
    tela.width = Math.round(img.naturalWidth * fator); tela.height = Math.round(img.naturalHeight * fator);
    tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
    return await new Promise((resolve) => tela.toBlob(resolve, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
async function definirAnexo(arquivo, nome) {
  const feedback = document.querySelector('#chatFeedback');
  anexoProcessando = true;
  document.querySelector('#chatSend').disabled = true;
  feedback.textContent = 'Preparando anexo…'; feedback.className = 'chat-feedback';
  try {
    let blob = arquivo, tipo = arquivo.type;
    if (tipo.startsWith('image/')) { blob = await imagemParaJpeg(arquivo); tipo = 'image/jpeg'; }
    else if (!['application/pdf', 'text/plain'].includes(tipo) && !/\.(pdf|txt)$/i.test(arquivo.name || '')) throw new Error('Use PDF, TXT ou imagem.');
    else if (!tipo) tipo = /\.pdf$/i.test(arquivo.name) ? 'application/pdf' : 'text/plain';
    if (tipo === 'application/pdf' && !pdfServidor) throw new Error('Leitura de PDF indisponível no servidor (instale backend/requirements.txt). Envie TXT ou imagem.');
    if (!blob || blob.size > 3000000) throw new Error('O arquivo deve ter até 3 MB.');
    anexoAtual = { nome, type: tipo, data: await lerBase64(blob) };
    document.querySelector('#nomeAnexo').textContent = nome;
    document.querySelector('#chipAnexo').hidden = false;
    feedback.textContent = ''; feedback.className = 'chat-feedback';
  } catch (error) {
    removerAnexo();
    feedback.textContent = error.message || 'Não foi possível anexar.'; feedback.className = 'chat-feedback erro';
  } finally {
    anexoProcessando = false;
    document.querySelector('#chatSend').disabled = !conectorDisponivel || Boolean(requisicaoChat);
  }
}
function removerAnexo() {
  anexoAtual = null;
  document.querySelector('#nomeAnexo').textContent = '';
  document.querySelector('#chipAnexo').hidden = true;
  document.querySelector('#chatAnexo').value = '';
  document.querySelector('#chatCamera').value = '';
}
function fecharMenuAnexos(focar = false) { fecharMenus(focar ? '#abrirAnexos' : null); }
let fluxoCamera = null;
function fecharCamera() {
  fluxoCamera?.getTracks().forEach((t) => t.stop());
  fluxoCamera = null;
  const dialogo = document.querySelector('#cameraDialog');
  if (dialogo.open) dialogo.close();
}
async function abrirCamera() {
  const toque = window.matchMedia?.('(pointer: coarse)').matches;
  // No celular, o seletor nativo abre a câmera traseira diretamente.
  if (toque || !navigator.mediaDevices?.getUserMedia) { document.querySelector('#chatCamera').click(); return; }
  const dialogo = document.querySelector('#cameraDialog');
  const erro = document.querySelector('#cameraErro');
  erro.textContent = '';
  dialogo.showModal();
  try {
    fluxoCamera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (!dialogo.open) { fecharCamera(); return; }
    const video = document.querySelector('#cameraVideo');
    video.srcObject = fluxoCamera;
    await video.play();
  } catch {
    erro.textContent = 'Câmera indisponível ou bloqueada. Você pode anexar uma imagem pelo menu +.';
    document.querySelector('#cameraCapturar').disabled = true;
    return;
  }
  document.querySelector('#cameraCapturar').disabled = false;
}

// Formata a resposta do agente (parágrafos, listas, títulos e **negrito**) só com nós de texto: nada vira HTML.
function formatarResposta(texto) {
  const inline = (el, linha) => {
    linha.split(/(\*\*[^*]+\*\*)/g).forEach((parte) => {
      if (/^\*\*[^*]+\*\*$/.test(parte)) { const b = document.createElement('strong'); b.textContent = parte.slice(2, -2); el.append(b); }
      else if (parte) el.append(document.createTextNode(parte));
    });
    return el;
  };
  const blocos = [];
  let lista = null;
  for (const bruta of String(texto).replace(/\r/g, '').split('\n')) {
    const linha = bruta.trim();
    const item = linha.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (item) {
      const tipo = /^\d/.test(linha) ? 'ol' : 'ul';
      if (!lista || lista.tagName.toLowerCase() !== tipo) { lista = document.createElement(tipo); blocos.push(lista); }
      lista.append(inline(document.createElement('li'), item[1]));
      continue;
    }
    lista = null;
    if (!linha) continue;
    const titulo = linha.match(/^#{1,4}\s+(.*)$/);
    blocos.push(inline(document.createElement(titulo ? 'h4' : 'p'), titulo ? titulo[1] : linha));
  }
  return blocos.length ? blocos : [Object.assign(document.createElement('p'), { textContent: texto })];
}
function formatarDuracao(segundos) {
  if (!Number.isFinite(segundos)) return '—';
  const m = Math.floor(segundos / 60), s = Math.round(segundos % 60);
  return m ? `${m} min${s ? ` ${s} s` : ''}` : `${s} s`;
}
document.querySelector('#chatForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = document.querySelector('#chatInput');
  const message = input.value.trim();
  // Sem permissão explícita para este agente e destino, nada é enviado.
  const provedorInicial = provedorAtual();
  if (!message || requisicaoChat || anexoProcessando || !conectorDisponivel || !temConsentimento(provedorInicial)) return;
  // Cópia fixa do que foi autorizado: trocas de agente, modelo ou destino durante a preparação não mudam o envio.
  const autorizado = Object.freeze({ provider: provedorInicial.id, model: agente.model, label: provedorInicial.label, destination: provedorInicial.destination, chave: chaveConsentimento(provedorInicial) });
  const geracao = geracaoChat;
  const controlador = new AbortController();
  requisicaoChat = controlador;
  const messages = document.querySelector('#mensagens');
  const feedback = document.querySelector('#chatFeedback');
  const add = (text, role, meta = '') => {
    const item = document.createElement('div');
    item.className = `message ${role}`;
    if (role === 'assistant' && document.createElementNS) item.append(...formatarResposta(text));
    else { const corpo = document.createElement('p'); corpo.textContent = text; item.append(corpo); }
    if (meta) { const nota = document.createElement('small'); nota.className = 'message-meta'; nota.textContent = meta; item.append(nota); }
    messages.append(item);
    messages.scrollTop = messages.scrollHeight;
    return item;
  };
  const anexo = anexoAtual;
  document.querySelector('#chatIntro').hidden = true;
  const bolha = add(message, 'user', anexo ? `Anexo: ${anexo.nome}` : '');
  input.value = '';
  if (input.style) input.style.height = '';
  document.querySelector('#chatSend').disabled = true;
  feedback.className = 'chat-feedback';
  feedback.textContent = 'Preparando contexto…';
  try {
    const { contexto, enviados } = await montarContexto();
    if (geracao !== geracaoChat) return;
    // Revalida após a espera: a permissão ainda existe e o agente autorizado mantém o mesmo destino e modelo.
    const atual = provedores.find((p) => p.id === autorizado.provider);
    if (!atual?.available || chaveConsentimento(atual) !== autorizado.chave || !consentimentos.has(autorizado.chave) || !atual.models.includes(autorizado.model)) {
      throw new Error('O agente ou o destino dos dados mudou durante a preparação. Nada foi enviado; confira e envie de novo.', { cause: 'api' });
    }
    // Informa exatamente o que acompanhou a mensagem.
    const provedor = autorizado;
    const nota = document.createElement('small');
    nota.className = 'message-meta';
    nota.textContent = `Enviado para ${provedor?.label || 'agente'}${enviados.length ? ` com: ${enviados.join(', ')}` : ', sem dados de ECG'}`;
    bolha.append(nota);
    feedback.textContent = 'Respondendo…';
    const response = await fetch('/api/ai/chat', { method: 'POST', signal: controlador.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: autorizado.provider, model: autorizado.model, destination: autorizado.destination, message, history: historicoChat.slice(-8), context: contexto, attachments: anexo ? [{ type: anexo.type, data: anexo.data }] : [] }) });
    const result = await response.json().catch(() => ({}));
    if (geracao !== geracaoChat) return;
    if (response.status === 409) verificarConector();
    if (!response.ok || typeof result.reply !== 'string') throw new Error(result.error || 'Falha ao enviar. Tente de novo.', { cause: 'api' });
    add(result.reply, 'assistant');
    historicoChat.push({ role: 'user', text: message }, { role: 'assistant', text: result.reply });
    if (anexoAtual === anexo) removerAnexo();
    feedback.textContent = '';
  } catch (error) {
    if (geracao === geracaoChat && error.name !== 'AbortError') {
      feedback.textContent = error.cause === 'api' ? error.message : 'Falha ao enviar. Tente de novo.';
      bolha.remove();
      if (!input.value) input.value = message;
      if (!messages.children.length) document.querySelector('#chatIntro').hidden = false;
      feedback.className = 'chat-feedback erro';
    }
  } finally {
    if (requisicaoChat === controlador) {
      requisicaoChat = null;
      document.querySelector('#chatSend').disabled = !conectorDisponivel;
    }
  }
});
// Sugestões usam o mesmo envio (e a mesma verificação de permissão) do formulário.
document.querySelectorAll('.suggestion').forEach((botao) => botao.addEventListener('click', () => {
  if (!conectorDisponivel || !temConsentimento(provedorAtual())) return;
  document.querySelector('#chatInput').value = botao.textContent;
  document.querySelector('#chatForm').requestSubmit();
}));
// </chat>

const textoChat = document.querySelector('#chatInput');
textoChat.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); document.querySelector('#chatForm').requestSubmit(); }
});
textoChat.addEventListener('input', () => { textoChat.style.height = ''; textoChat.style.height = `${Math.min(textoChat.scrollHeight, 160)}px`; textoChat.style.overflowY = textoChat.scrollHeight > 160 ? 'auto' : 'hidden'; });
// Menus do compositor (+ e agente): um aberto por vez, fecham com Esc ou clique fora.
for (const [botao, menuSel] of [['#abrirAnexos', '#menuAnexos'], ['#agenteAtual', '#menuAgente']]) {
  document.querySelector(botao).addEventListener('click', (event) => {
    event.stopPropagation();
    const menu = document.querySelector(menuSel);
    const abrir = menu.hidden;
    fecharMenus();
    menu.hidden = !abrir;
    event.currentTarget.setAttribute('aria-expanded', String(abrir));
    if (abrir) (menu.querySelector('[aria-checked="true"]') || menu.querySelector('button'))?.focus();
  });
  document.querySelector(menuSel).addEventListener('keydown', (event) => {
    const itens = Array.from(event.currentTarget.querySelectorAll('button'));
    const i = itens.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); fecharMenus(botao); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); itens[(i + (event.key === 'ArrowDown' ? 1 : itens.length - 1)) % itens.length].focus(); }
  });
}
document.addEventListener('click', (event) => { if (!event.target.closest?.('.attachment-wrap, .agent-wrap')) fecharMenus(); });
document.querySelector('#opcaoDocumento').addEventListener('click', () => { fecharMenuAnexos(); document.querySelector('#chatAnexo').click(); });
document.querySelector('#opcaoCamera').addEventListener('click', () => { fecharMenuAnexos(); abrirCamera(); });
document.querySelector('#chatAnexo').addEventListener('change', (event) => { const f = event.target.files[0]; if (f) definirAnexo(f, f.name); });
document.querySelector('#chatCamera').addEventListener('change', (event) => { const f = event.target.files[0]; if (f) definirAnexo(f, 'Foto da câmera.jpg'); });
document.querySelector('#removerAnexo').addEventListener('click', () => { removerAnexo(); textoChat.focus(); });
document.querySelector('#cameraCancelar').addEventListener('click', fecharCamera);
document.querySelector('#cameraDialog').addEventListener('close', fecharCamera);
document.querySelector('#cameraCapturar').addEventListener('click', async () => {
  const video = document.querySelector('#cameraVideo');
  if (!video.videoWidth) return;
  const tela = document.createElement('canvas');
  tela.width = video.videoWidth; tela.height = video.videoHeight;
  tela.getContext('2d').drawImage(video, 0, 0);
  const blob = await new Promise((resolve) => tela.toBlob(resolve, 'image/jpeg', 0.9));
  fecharCamera();
  if (blob) await definirAnexo(blob, `Foto ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.jpg`);
  textoChat.focus();
});
document.querySelector('#incluirTrecho').addEventListener('change', atualizarContexto);
document.querySelector('#consentir').addEventListener('click', () => {
  const p = provedorAtual();
  if (!p) return;
  consentimentos.add(chaveConsentimento(p));
  aplicarEstadoConector();
  textoChat.focus();
});
document.querySelector('#autorizarHistorico').addEventListener('change', (event) => {
  autorizacaoHistorico = event.target.checked && Boolean(sessaoMonitor);
  atualizarContexto();
});

// Contas locais usam autenticação própria; a visita continua sem persistência.
let sessaoMonitor = null;
const perfilForm = document.querySelector('#perfil');
const contaStatus = document.querySelector('#contaStatus');
const enviarPerfil = document.querySelector('#enviarPerfil');
const campoSenha = document.querySelector('#campoSenha');
const botaoSenha = document.querySelector('#mostrarSenha');

function mostrarStatus(texto, tipo = 'erro') {
  contaStatus.textContent = texto;
  contaStatus.className = `form-status${tipo === 'ok' ? ' ok' : ''}`;
}
// O cookie de sessão é compartilhado entre abas. Cada chamada informa a conta que esta aba
// espera (id recebido no login); o servidor recusa com 409 se outra aba trocou de conta.
let contaAtual = null;
async function perfilApi(path, body = {}, conta = contaAtual) {
  const headers = { 'Content-Type': 'application/json' };
  if (conta) headers['X-CardioSense-Profile'] = conta;
  const response = await fetch(`/api/profiles/${path}`, { method:'POST', headers, body:JSON.stringify(body) })
    .catch(() => { throw new Error('Contas indisponíveis. Entre como visitante.'); });
  const result = await response.json().catch(() => ({error:'Contas indisponíveis. Entre como visitante.'}));
  if (!response.ok) {
    if (response.status === 409 && conta && conta === contaAtual && path !== 'logout') setTimeout(contaTrocadaEmOutraAba, 0);
    throw Object.assign(new Error(result.error || 'Contas indisponíveis. Entre como visitante.'), { status: response.status });
  }
  return result;
}
// Outra aba entrou com outra conta: limpa esta aba sem chamar logout (que encerraria a outra conta).
function contaTrocadaEmOutraAba() {
  if (!contaAtual) return;
  limparChat();
  contaAtual = null;
  sessaoMonitor = null;
  perfilForm.reset();
  limparHistoricoLocal();
  definirModo('entrar');
  mostrarStatus('A conta mudou em outra aba. Entre novamente para continuar nesta aba.');
  document.querySelector('#aplicacao').hidden = true;
  document.querySelector('#cadastro').hidden = false;
}
// ——— Histórico de análises ———
// O servidor filtra pelo perfil da sessão (isolamento); aqui só se organiza a lista.
let registrosECG = [];
const detalhesECG = new Map();   // id → registro completo (com o traçado), carregado ao abrir
const rotuloResultado = (label) => statusDoRotulo(label)?.rotulo || '—';
async function carregarECGs() {
  const sessao = sessaoMonitor;
  registrosECG = [];
  detalhesECG.clear();
  document.querySelector('#novaAnalise').hidden = !sessao;
  if (!sessao) { renderHistorico('visitante'); return; }
  renderHistorico('carregando');
  try {
    const { items } = await perfilApi('ecg/list');
    if (sessao !== sessaoMonitor) return;
    registrosECG = items;
    renderHistorico();
  } catch { if (sessao === sessaoMonitor) renderHistorico('erro'); }
}
function irParaAnalise() {
  location.hash = 'monitoramento';
  const opcao = document.querySelector('input[name="fonte"][value="base"]');
  if (opcao && !opcao.checked) { opcao.checked = true; opcao.dispatchEvent(new Event('change', { bubbles: true })); }
  requestAnimationFrame(() => document.querySelector('#selecionarArquivo')?.focus());
}
function rotuloDia(data) {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const dia = new Date(data); dia.setHours(0, 0, 0, 0);
  const diff = Math.round((hoje - dia) / 86400000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  return data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', ...(data.getFullYear() !== hoje.getFullYear() ? { year: 'numeric' } : {}) });
}
function renderHistorico(estado) {
  const grupos = document.querySelector('#ecgHistorico'), vazio = document.querySelector('#ecgVazio'), nota = document.querySelector('#ecgHistoricoNota');
  const busca = document.querySelector('#buscaHistorico'), filtro = document.querySelector('#filtroHistorico');
  const n = registrosECG.length;
  grupos.replaceChildren();
  nota.textContent = '';
  vazio.hidden = true;
  const contagem = document.querySelector('#ecgContagem');
  contagem.hidden = !n; contagem.textContent = String(n);
  document.querySelector('#ferramentasHistorico').hidden = n < 2;
  const vazioCom = (titulo, texto, acao, fn) => {
    vazio.hidden = false;
    document.querySelector('#ecgVazioTitulo').textContent = titulo;
    document.querySelector('#ecgVazioTexto').textContent = texto;
    const botao = document.querySelector('#ecgVazioAcao');
    botao.textContent = acao; botao.onclick = fn;
  };
  if (estado === 'visitante') return vazioCom('Entre para guardar suas análises', 'Como visitante, nada é salvo. Com uma conta, cada arquivo classificado fica aqui para consultar ou excluir.', 'Entrar ou criar conta', () => editarPerfil());
  if (estado === 'carregando') { nota.textContent = 'Carregando análises…'; return; }
  if (estado === 'erro') return vazioCom('Não foi possível carregar', 'O servidor não respondeu. Verifique a conexão e tente de novo.', 'Tentar de novo', carregarECGs);
  if (!n) return vazioCom('Nenhuma análise ainda', 'Classifique um arquivo de ECG no Monitoramento e o resultado aparece aqui.', 'Analisar um arquivo', irParaAnalise);
  const termo = busca.value.trim().toLocaleLowerCase('pt-BR');
  const visiveis = registrosECG.filter((i) => (!filtro.value || i.label === filtro.value) && (!termo || i.filename.toLocaleLowerCase('pt-BR').includes(termo)));
  if (!visiveis.length) return vazioCom('Nenhum resultado', 'Nenhuma análise corresponde à busca ou ao filtro.', 'Limpar filtros', () => { busca.value = ''; filtro.value = ''; renderHistorico(); busca.focus(); });
  let grupo = null, rotuloAtual = '';
  for (const item of visiveis) {
    const rotulo = rotuloDia(new Date(item.created_at));
    if (rotulo !== rotuloAtual) {
      rotuloAtual = rotulo;
      grupo = h('ul', { class: 'ecg-list' });
      grupos.append(h('section', { class: 'history-group' }, h('h3', { class: 'group-title', text: rotulo }), grupo));
    }
    grupo.append(criarItemECG(item));
  }
  if (visiveis.length < n) nota.textContent = `Mostrando ${visiveis.length} de ${n}.`;
}
// Traçado de 2 s em SVG, sobre papel milimetrado (CSS). Escala vertical ajustada ao próprio trecho.
function tracadoSVG(amostras) {
  const min = Math.min(...amostras), max = Math.max(...amostras), faixa = (max - min) || 1;
  const pontos = amostras.map((v, i) => `${(i / (amostras.length - 1) * 500).toFixed(1)},${(112 - (v - min) / faixa * 104).toFixed(1)}`).join(' ');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 500 120'); svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Traçado dos 2 segundos analisados');
  const linha = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  linha.setAttribute('points', pontos);
  svg.append(linha);
  return svg;
}
function criarDetalheECG(item, painel) {
  const quando = new Date(item.created_at);
  painel.replaceChildren(
    h('div', { class: 'ecg-trace' }, tracadoSVG(item.samples), h('div', { class: 'ecg-trace-axis', 'aria-hidden': 'true' }, h('span', { text: '0 s' }), h('span', { text: '1 s' }), h('span', { text: '2 s' }))),
    h('dl', { class: 'ecg-facts' },
      h('div', {}, h('dt', { text: 'Resultado experimental' }), h('dd', { text: rotuloResultado(item.label) })),
      h('div', {}, h('dt', { text: 'Trecho analisado' }), h('dd', { text: descreverJanela(item.total_seconds) })),
      h('div', {}, h('dt', { text: 'Analisado em' }), h('dd', { text: `${quando.toLocaleDateString('pt-BR')} às ${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` })),
    ),
    h('p', { class: 'ecg-detail-note', text: 'Semelhança com exemplos da base MIT-BIH. Não é diagnóstico e não substitui avaliação profissional.' }),
  );
}
function criarItemECG(item) {
  const quando = new Date(item.created_at);
  const idDetalhe = `ecg-detalhe-${item.id}`;
  const painel = h('div', { class: 'ecg-detail', id: idDetalhe, hidden: true });
  const abrir = h('button', { type: 'button', class: 'ecg-open', 'aria-expanded': 'false', 'aria-controls': idDetalhe },
    h('span', { class: `ecg-dot ${item.label}`, 'aria-hidden': 'true' }),
    h('span', { class: 'ecg-main' }, h('strong', { text: item.filename }), h('small', { text: `${descreverJanela(item.total_seconds)} analisados` })),
    h('span', { class: 'ecg-result', title: 'Resultado experimental, sem valor diagnóstico', text: rotuloResultado(item.label) }),
    h('time', { class: 'ecg-time', datetime: quando.toISOString(), text: quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }),
  );
  const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); chevron.setAttribute('class', 'i ecg-chevron'); chevron.setAttribute('aria-hidden', 'true');
  const usoChevron = document.createElementNS('http://www.w3.org/2000/svg', 'use'); usoChevron.setAttribute('href', '#i-chevron'); chevron.append(usoChevron);
  abrir.append(chevron);
  abrir.addEventListener('click', async () => {
    const aberto = abrir.getAttribute('aria-expanded') === 'true';
    abrir.setAttribute('aria-expanded', String(!aberto));
    painel.hidden = aberto;
    if (aberto) return;
    if (detalhesECG.has(item.id)) { criarDetalheECG(detalhesECG.get(item.id), painel); return; }
    painel.replaceChildren(h('p', { class: 'ecg-detail-note', text: 'Carregando traçado…' }));
    const sessao = sessaoMonitor;
    try {
      const { item: completo } = await perfilApi('ecg/get', { id: item.id });
      if (sessao !== sessaoMonitor) return;
      detalhesECG.set(item.id, completo);
      criarDetalheECG(completo, painel);
    } catch (e) { if (sessao === sessaoMonitor) painel.replaceChildren(h('p', { class: 'ecg-detail-note erro', text: e.message || 'Não foi possível carregar o traçado.' })); }
  });
  const lixeira = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); lixeira.setAttribute('class', 'i'); lixeira.setAttribute('aria-hidden', 'true');
  const usoLixeira = document.createElementNS('http://www.w3.org/2000/svg', 'use'); usoLixeira.setAttribute('href', '#i-trash'); lixeira.append(usoLixeira);
  const excluir = h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': `Excluir ${item.filename}`, title: 'Excluir' }, lixeira);
  const acoes = h('div', { class: 'ecg-actions' }, excluir);
  // Exclusão em duas etapas para evitar cliques acidentais.
  excluir.addEventListener('click', () => {
    const cancelar = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Cancelar' });
    const confirmar = h('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Excluir' });
    acoes.replaceChildren(cancelar, confirmar);
    confirmar.focus();
    cancelar.addEventListener('click', () => { acoes.replaceChildren(excluir); excluir.focus(); });
    confirmar.addEventListener('click', async () => {
      confirmar.setAttribute('aria-busy', 'true');
      try {
        await perfilApi('ecg/delete', { id: item.id });
        await carregarECGs();
        document.querySelector('#avisoAlerta').textContent = `${item.filename} excluído.`;
      } catch (e) {
        document.querySelector('#ecgHistoricoNota').textContent = e.message;
        acoes.replaceChildren(excluir);
      }
    });
  });
  return h('li', { class: 'ecg-item' }, h('div', { class: 'ecg-row' }, abrir, acoes), painel);
}
document.querySelector('#buscaHistorico').addEventListener('input', () => renderHistorico());
document.querySelector('#filtroHistorico').addEventListener('change', () => renderHistorico());
document.querySelector('#novaAnalise').addEventListener('click', irParaAnalise);
function dadosPerfil() {
  const form = new FormData(perfilForm);
  return { username:String(form.get('usuario') || '').trim(), password:form.get('senha'), name:form.get('nome'), age:form.get('idade'), sex:form.get('sexo'), history:form.get('historico') };
}

// Alterna entre entrar e criar conta no mesmo formulário.
function exibirSenha(visivel) {
  campoSenha.type = visivel ? 'text' : 'password';
  botaoSenha.textContent = visivel ? 'Ocultar' : 'Mostrar';
}
function definirModo(modo) {
  perfilForm.dataset.modo = modo;
  document.querySelectorAll('.segmented button').forEach((aba) => aba.setAttribute('aria-pressed', String(aba.dataset.modo === modo)));
  enviarPerfil.querySelector('span').textContent = modo === 'criar' ? 'Criar conta' : 'Entrar';
  campoSenha.autocomplete = modo === 'criar' ? 'new-password' : 'current-password';
  campoSenha.setAttribute('aria-describedby', modo === 'criar' ? 'dicaSenha contaStatus' : 'contaStatus');
  perfilForm.querySelectorAll('[aria-invalid]').forEach((campo) => campo.removeAttribute('aria-invalid'));
  exibirSenha(false);
  mostrarStatus('');
}
document.querySelectorAll('.segmented button').forEach((aba) => aba.addEventListener('click', () => { if (enviarPerfil.getAttribute('aria-busy') !== 'true') definirModo(aba.dataset.modo); }));
botaoSenha.addEventListener('click', () => exibirSenha(campoSenha.type === 'password'));
perfilForm.addEventListener('input', (event) => {
  if (!event.target.hasAttribute?.('aria-invalid')) return;
  event.target.removeAttribute('aria-invalid');
  const proximo = perfilForm.querySelector('[aria-invalid]');
  mostrarStatus(proximo ? proximo.dataset.erro || '' : '');
});

function validarPerfil() {
  const criar = perfilForm.dataset.modo === 'criar';
  const { username, password, name } = dadosPerfil();
  const erros = [];
  if (criar && !String(name || '').trim()) erros.push(['nome', 'Informe o nome.']);
  if (!username) erros.push(['usuario', 'Informe o usuário.']);
  else if (criar && !/^[a-zA-Z0-9_.-]{3,40}$/.test(username)) erros.push(['usuario', 'Use de 3 a 40 letras, números, ponto, hífen ou _.']);
  if (!password) erros.push(['senha', 'Informe a senha.']);
  else if (criar && password.length < 10) erros.push(['senha', 'Senha muito curta.']);
  const idade = String(new FormData(perfilForm).get('idade') || '').trim();
  if (criar && idade && !(Number.isInteger(Number(idade)) && Number(idade) >= 1 && Number(idade) <= 120)) erros.push(['idade', 'Idade entre 1 e 120.']);
  if (!erros.length) return true;
  erros.forEach(([nome, mensagem]) => { const campo = perfilForm.querySelector(`[name="${nome}"]`); campo.setAttribute('aria-invalid', 'true'); campo.dataset.erro = mensagem; });
  mostrarStatus(erros[0][1]);
  perfilForm.querySelector(`[name="${erros[0][0]}"]`).focus();
  return false;
}

// Eventos de conexão (eletrodo sem contato, perda de pacotes): não aparecem na interface,
// mas são salvos na conta e acompanham o contexto do Assistente.
let eventosSessao = [];
// Hoje: só a hora. Outros dias: data e hora. Revalidado ao abrir a lista, pois a data muda à meia-noite.
function formatarHora(quando) {
  return quando.toDateString() === new Date().toDateString()
    ? quando.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit', second:'2-digit' })
    : `${quando.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit' })} ${quando.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' })}`;
}
function limparHistoricoLocal() {
  // Nada da conta anterior permanece: análise em andamento, trecho, histórico e autorização.
  pararFonte();
  ultimoTrecho = null;
  autorizacaoHistorico = false;
  registrosECG = [];
  detalhesECG.clear();
  document.querySelector('#buscaHistorico').value = '';
  document.querySelector('#filtroHistorico').value = '';
  document.querySelector('#novaAnalise').hidden = true;
  renderHistorico('visitante');
  eventosSessao = [];
  document.querySelector('#avisoAlerta').textContent = '';
  ultimoAlerta = '';
  ultimoRegistro = { msg: '', t: 0 };
  atualizarContexto();
}

function abrirPainel(nome, visitante) {
  document.querySelector('#nomePerfil').textContent = nome;
  document.querySelector('#tipoSessao').textContent = visitante ? 'Sem conta' : 'Conta local';
  document.querySelector('#avatar').textContent = nome.trim().charAt(0).toUpperCase() || 'C';
  document.querySelector('#cadastro').hidden = true;
  document.querySelector('#aplicacao').hidden = false;
  window.scrollTo(0, 0);
  trocarPagina(location.hash.slice(1) || 'monitoramento', true);
  requestAnimationFrame(resizeCanvas);
}
async function entrar(username, password) {
  const user = await perfilApi('login', {username,password}, null);
  contaAtual = user.id;
  perfilForm.reset();
  sessaoMonitor = (await perfilApi('sessions')).id;
  const { alerts } = await perfilApi('alerts/list');
  limparHistoricoLocal();
  eventosSessao = alerts.map((a) => a.message);
  await carregarECGs();
  mostrarStatus('');
  abrirPainel(user.name, false);
}
perfilForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (enviarPerfil.getAttribute('aria-busy') === 'true' || !validarPerfil()) return;
  limparChat();
  enviarPerfil.setAttribute('aria-busy', 'true');
  const dados = dadosPerfil();
  try {
    if (perfilForm.dataset.modo === 'criar') {
      await perfilApi('register', dados);
      // Uma nova tentativa, se o login falhar, não deve recriar a conta.
      definirModo('entrar');
      mostrarStatus('Conta criada. Entrando…', 'ok');
    }
    await entrar(dados.username, dados.password);
  } catch(e) {
    mostrarStatus(e.message);
  } finally {
    enviarPerfil.removeAttribute('aria-busy');
  }
});
document.querySelector('#pularCadastro').addEventListener('click', async () => { if (enviarPerfil.getAttribute('aria-busy') === 'true') return; limparChat(); if (sessaoMonitor) await perfilApi('logout').catch(() => {}); sessaoMonitor=null; contaAtual=null; perfilForm.reset(); limparHistoricoLocal(); mostrarStatus(''); abrirPainel('Visitante', true); });

// Encerra a sessão e volta à tela de entrada.
async function editarPerfil() {
  limparChat();
  if (sessaoMonitor) await perfilApi('logout').catch(() => {});
  sessaoMonitor = null;
  contaAtual = null;
  perfilForm.reset();
  limparHistoricoLocal();
  definirModo('entrar');
  mostrarStatus('Sessão encerrada.', 'ok');
  document.querySelector('#aplicacao').hidden = true;
  document.querySelector('#cadastro').hidden = false;
  document.querySelector('#campoUsuario').focus();
}
document.querySelector('#editarPerfil').addEventListener('click', editarPerfil);
document.querySelector('#editarPerfilMobile').addEventListener('click', editarPerfil);

// Troca de abas sem recarregar a página ou enviar dados para um serviço externo.
const titulos = { monitoramento: 'Monitoramento', historico: 'Histórico', conectores: 'Conectores', chat: 'Assistente' };
let paginaAtual = 'monitoramento';
function trocarPagina(target, focar = false) {
  if (!document.getElementById(target)?.classList.contains('page')) target = 'monitoramento';
  paginaAtual = target;
  document.querySelectorAll('.page').forEach((page) => { page.hidden = page.id !== target; });
  document.querySelectorAll('.navigation button, .tabbar button').forEach((item) => {
    const ativo = item.dataset.page === target;
    item.classList.toggle('selected', ativo);
    if (ativo) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  });
  document.querySelector('#paginaAtual').textContent = titulos[target];
  document.title = `${titulos[target]} · CardioSense`;
  if (target === 'conectores') verificarConector();
  if (target === 'chat') { atualizarContexto(); if (!document.querySelector('#chatInput').disabled) requestAnimationFrame(() => document.querySelector('#chatInput').focus({ preventScroll: true })); }
  if (target === 'monitoramento') requestAnimationFrame(resizeCanvas);
  if (focar) { window.scrollTo(0, 0); document.getElementById(target).focus({ preventScroll: true }); }
}
document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', (event) => {
  event.preventDefault();
  const target = button.dataset.page;
  if (location.hash !== `#${target}`) location.hash = target; else trocarPagina(target, true);
}));
window.addEventListener('hashchange', () => { if (!document.querySelector('#aplicacao').hidden) trocarPagina(location.hash.slice(1), true); });


const PAPER_SPEED_MM_S = 25;
const points = [];
let pxPerMm = Number(scale.value);
let lastPacketAt = 0;
// Para evitar misturar sinais, a página fixa o primeiro dispositivo até ser atualizada.
let dispositivoAtivo = null;
let fonteEscolhida = '';
let socketConectado = false;
let sinalValido = false;
let ultimoAlerta = '';
// Um eletrodo intermitente não deve repetir a mesma linha a cada oscilação.
let ultimoRegistro = { msg: '', t: 0 };
// A última decisão exibida fica visível por cinco segundos; novas decisões aguardam sua vez.
let ultimaExibicao = 0;
let classificacaoPendente = null;
let temporizadorClassificacao = null;

// Estado do traçado em modo varredura: o cursor avança e reescreve o batimento anterior.
let ratio = 1, cssW = 0, cssH = 0, rafId = 0, cursorT = 0, estavaAoVivo = false;
const grade = document.createElement('canvas');
const PAD = 12, APAGAR = 12, LACUNA_MS = 50, ATRASO_MS = 400;
function agendarRender() { if (!rafId) rafId = requestAnimationFrame(render); }
function trimPoints(limite) { let i = 0; while (i < points.length && points[i].t < limite) i += 1; if (i) points.splice(0, i); }

function limparClassificacao() {
  clearTimeout(temporizadorClassificacao);
  temporizadorClassificacao = null;
  classificacaoPendente = null;
  ultimaExibicao = 0;
}

// Registra apenas mudanças de estado durante esta sessão; não substitui histórico persistente.
function registrarAlerta(mensagem) {
  if (mensagem === ultimoAlerta) return;
  ultimoAlerta = mensagem;
  const agora = Date.now();
  if (mensagem === ultimoRegistro.msg && agora - ultimoRegistro.t < 10000) { ultimoRegistro.t = agora; return; }
  ultimoRegistro = { msg: mensagem, t: agora };
  eventosSessao = [mensagem, ...eventosSessao].slice(0, 100);
  const aviso = document.querySelector('#avisoAlerta');
  aviso.textContent = '';
  setTimeout(() => { aviso.textContent = mensagem; }, 50);
  if (sessaoMonitor) perfilApi('alerts', { sessionId:sessaoMonitor, message:mensagem }).catch(() => {});
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  ratio = window.devicePixelRatio || 1;
  cssW = rect.width;
  cssH = rect.height;
  canvas.width = Math.round(cssW * ratio);
  canvas.height = Math.round(cssH * ratio);
  construirGrade();
  agendarRender();
}

// Papel milimetrado desenhado uma única vez, fora da tela: 1 mm fino e 5 mm mais forte.
function construirGrade() {
  const w = canvas.width, h = canvas.height, g = grade.getContext('2d');
  grade.width = w;
  grade.height = h;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  const step = pxPerMm * ratio;
  const linhas = (major, cor) => {
    g.beginPath();
    for (let i = 0; Math.round(i * step) <= w; i += 1) { if ((i % 5 === 0) !== major) continue; const p = Math.round(i * step) + 0.5; g.moveTo(p, 0); g.lineTo(p, h); }
    for (let i = 0; Math.round(i * step) <= h; i += 1) { if ((i % 5 === 0) !== major) continue; const p = Math.round(i * step) + 0.5; g.moveTo(0, p); g.lineTo(w, p); }
    g.lineWidth = 1;
    g.strokeStyle = cor;
    g.stroke();
  };
  if (step >= 5) linhas(false, 'rgba(27, 18, 20, 0.05)');
  linhas(true, 'rgba(27, 18, 20, 0.11)');
}

function render() {
  rafId = 0;
  if (document.hidden || paginaAtual !== 'monitoramento' || document.querySelector('#aplicacao').hidden || !cssW) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(grade, 0, 0);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const now = Date.now();
  if (now - lastPacketAt > 3000 || points.length < 2) return;
  const sweepMs = cssW / (PAPER_SPEED_MM_S * pxPerMm) * 1000;
  const ultimo = points[points.length - 1].t;
  cursorT = Math.max(cursorT, Math.min(ultimo, ultimo + (now - lastPacketAt) - ATRASO_MS));
  trimPoints(cursorT - sweepMs - 1000);
  const cursorX = (cursorT % sweepMs) / sweepMs * cssW;
  ctx.strokeStyle = '#b0143c';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  let prev = null, head = null;
  for (const p of points) {
    if (p.t <= cursorT - sweepMs || p.t > cursorT) { prev = null; continue; }
    const x = (p.t % sweepMs) / sweepMs * cssW;
    const frente = (x - cursorX + cssW) % cssW;
    if (frente > 0 && frente <= APAGAR) { prev = null; continue; }
    const y = PAD + (1 - p.value / 4095) * (cssH - 2 * PAD);
    if (!prev || x < prev.x || p.t - prev.t > LACUNA_MS) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    prev = head = { x, y, t: p.t };
  }
  ctx.stroke();
  if (head) { ctx.fillStyle = '#b0143c'; ctx.beginPath(); ctx.arc(head.x, head.y, 2.5, 0, Math.PI * 2); ctx.fill(); }
  agendarRender();
}

// Sem pacotes há mais de 3 s: limpa o estado (roda em qualquer página).
function verificarSinal() {
  // A base é reproduzida no navegador e não depende do estado do sensor.
  if (fonteEscolhida === 'base') return;
  if (Date.now() - lastPacketAt <= 3000) { estavaAoVivo = true; return; }
  sinalValido = false;
  limparLeitura();
  definir(leads, 'textContent', '—');
  definir(leads, 'className', '');
  definir(document.querySelector('#semSinal'), 'hidden', false);
  definir(document.querySelector('#legendaSinal'), 'textContent', 'Sem sinal');
  definir(document.querySelector('#legendaSinal'), 'className', 'dot-label');
  if (estavaAoVivo) { estavaAoVivo = false; cursorT = 0; limparClassificacao(); registrarAlerta('Sem sinal'); agendarRender(); }
}

function addPacket(packet) {
  if (!packet || typeof packet.device_id !== 'string' || !Array.isArray(packet.samples) || !Number.isFinite(packet.t0_ms) || !Number.isFinite(packet.fs_hz) || packet.fs_hz <= 0) return;
  if (dispositivoAtivo === null) dispositivoAtivo = packet.device_id;
  if (packet.device_id !== dispositivoAtivo) return;
  const interval = 1000 / packet.fs_hz;
  const semContato = Boolean(packet.lo_plus || packet.lo_minus);
  // Saturado: a saída do AD8232 está presa no limite do conversor (0 ou 4095) na maior parte do pacote.
  const saturado = !packet.synthetic && !semContato && packet.samples.filter((v) => v <= 5 || v >= 4090).length >= packet.samples.length * 0.6;
  if (packet.synthetic) {
    packet.samples.forEach((value, index) => points.push({ t: packet.t0_ms + index * interval, value }));
  } else {
    // Sensor: sem contato, o AD8232 só capta ruído da rede elétrica; desenha linha de base em vez do ruído.
    // Com contato, filtra 0,5–40 Hz e rejeita 60 Hz (rede elétrica no Brasil) antes de desenhar.
    const semSinalUtil = semContato || saturado;
    if (semSinalUtil) filtroSensor = null;
    else if (!filtroSensor || filtroSensor.fs !== packet.fs_hz || filtroSensor.dispositivo !== packet.device_id || packet.packet_gap) filtroSensor = new FiltroECG(packet.fs_hz, packet.device_id);
    packet.samples.forEach((value, index) => points.push({ t: packet.t0_ms + index * interval, value: semSinalUtil ? 2048 : Math.max(0, Math.min(4095, 2048 + filtroSensor.aplicar(value))) }));
  }
  lastPacketAt = Date.now();
  sinalValido = !packet.packet_gap && !semContato && !saturado;
  definir(connection, 'textContent', 'Conectado');
  definir(connection, 'className', 'status online');
  definir(document.querySelector('#semSinal'), 'textContent', semContato ? 'Eletrodos sem contato: confira o cabo no AD8232 e os adesivos na pele' : 'Sinal saturado: fique parada alguns segundos e confira a alimentação do AD8232 (3,3 V)');
  definir(document.querySelector('#semSinal'), 'hidden', !semContato && !saturado);
  definir(document.querySelector('#legendaSinal'), 'textContent', packet.synthetic ? (packet.source_label || 'Base MIT-BIH') : packet.packet_gap ? 'Perda de pacotes' : 'Ao vivo');
  definir(document.querySelector('#legendaSinal'), 'className', packet.packet_gap ? 'dot-label gap' : 'dot-label live');
  definir(sampleRate, 'textContent', `${packet.fs_hz} Hz`);
  definir(deviceId, 'textContent', packet.device_id);
  definir(deviceId, 'title', packet.device_id);
  fonteLeitura = packet.synthetic ? (packet.source_label || 'Base MIT-BIH') : 'AD8232';
  definir(leads, 'textContent', packet.synthetic ? '—' : semContato ? 'Sem contato' : 'OK');
  definir(leads, 'className', semContato ? 'anormal' : '');
  if (packet.packet_gap || semContato) {
    limparClassificacao();
    registrarAlerta(packet.packet_gap ? 'Perda de pacotes' : 'Eletrodo sem contato');
    limparLeitura();
  } else {
    ultimoAlerta = '';
  }
}

// Filtros digitais do sinal do sensor (biquads do "Audio EQ Cookbook", R. Bristow-Johnson):
// passa-alta 0,5 Hz (linha de base), rejeita-faixa 60 Hz (rede elétrica) e passa-baixa 40 Hz (ruído muscular).
class Biquad {
  constructor(tipo, f0, fs, q) {
    const w = 2 * Math.PI * f0 / fs, c = Math.cos(w), al = Math.sin(w) / (2 * q);
    const [b0, b1, b2] = tipo === 'passa-alta' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : tipo === 'passa-baixa' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [1, -2 * c, 1];
    const a0 = 1 + al;
    Object.assign(this, { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0, x1: 0, x2: 0, y1: 0, y2: 0 });
  }
  aplicar(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}
class FiltroECG {
  constructor(fs, dispositivo) {
    this.fs = fs; this.dispositivo = dispositivo; this.inicio = null;
    this.etapas = [new Biquad('passa-alta', 0.5, fs, Math.SQRT1_2), ...(fs > 130 ? [new Biquad('rejeita', 60, fs, 8)] : []), new Biquad('passa-baixa', Math.min(40, fs / 2.5), fs, Math.SQRT1_2)];
  }
  aplicar(valor) {
    // Começa do primeiro valor para evitar um salto grande na partida do passa-alta.
    if (this.inicio === null) this.inicio = valor;
    return this.etapas.reduce((x, etapa) => etapa.aplicar(x), valor - this.inicio);
  }
}
let filtroSensor = null;

let intervaloBase = null;
let amostraBase = 0;
let geracaoBase = 0;
// Interrompe a fonte atual e qualquer análise pendente (usado ao trocar fonte ou conta).
function pararFonte() {
  clearInterval(intervaloBase);
  geracaoBase += 1;
  fonteEscolhida = '';
  document.querySelectorAll('#escolhaFonte input').forEach((r) => { r.checked = false; });
  document.querySelector('#acoesBase').hidden = true;
  document.querySelector('#infoFonte').textContent = '';
  points.length = 0; dispositivoAtivo = null; lastPacketAt = 0; sinalValido = false; cursorT = 0;
  limparClassificacao();
  limparLeitura();
  definir(document.querySelector('#semSinal'), 'textContent', 'Escolha uma fonte de ECG');
  definir(document.querySelector('#semSinal'), 'hidden', false);
  definir(document.querySelector('#legendaSinal'), 'textContent', 'Sem sinal');
  definir(document.querySelector('#legendaSinal'), 'className', 'dot-label');
  fonteLeitura = '';
  agendarRender();
}
// Status padronizados da leitura (enum): só NORMAL e ANORMAL. Sem resultado, o cartão mostra "—".
const StatusLeitura = Object.freeze({
  NORMAL: Object.freeze({ codigo: 'NORMAL', rotulo: 'Normal', tom: 'normal' }),
  ANORMAL: Object.freeze({ codigo: 'ANORMAL', rotulo: 'Anormal', tom: 'anormal' }),
});
// Rótulo devolvido pelo classificador → status; qualquer outro valor não é exibido como resultado.
const statusDoRotulo = (label) => ({ normal: StatusLeitura.NORMAL, anormal: StatusLeitura.ANORMAL }[label] || null);
let fonteLeitura = '';
function exibirStatusLeitura(status, nota = '') {
  definir(classification, 'textContent', status ? status.rotulo : '—');
  definir(classification, 'className', status ? `dot-label ${status.tom}` : 'dot-label');
  if (classification.dataset) classification.dataset.status = status ? status.codigo : '';
  definir(document.querySelector('#classificationNote'), 'textContent', nota);
}
function limparLeitura() {
  exibirStatusLeitura(null);
  definir(classification, 'title', '');
}
// Só os primeiros 2 s (500 amostras) são analisados; a duração total é exibida para deixar isso claro.
const descreverJanela = (total) => (!Number.isFinite(total) ? '2 s' : total > 2.05 ? `2 s de ${formatarDuracao(total)}` : '2 s (arquivo inteiro)');
async function iniciarBase(valoresSelecionados = null, nome = '', totalSegundos = null) {
  const geracao = ++geracaoBase;
  // A conta é fixada no início: se outra pessoa entrar durante a análise, nada é salvo.
  const sessaoDaAnalise = sessaoMonitor;
  const contaDaAnalise = contaAtual;
  try {
    const lista = valoresSelecionados ? null : await (await fetch('/mitbih_amostras.json')).json();
    if (fonteEscolhida !== 'base' || geracao !== geracaoBase) return;
    const valores = valoresSelecionados || lista[amostraBase % lista.length].samples;
    const total = Number.isFinite(totalSegundos) ? Math.max(2, totalSegundos) : null;
    document.querySelector('#infoFonte').textContent = nome ? `${nome} · analisando só os primeiros 2 s${total && total > 2.05 ? ` de ${formatarDuracao(total)}` : ''} (250 Hz)` : 'Amostra MIT-BIH incluída · 2 segundos';
    limparLeitura();
    ultimoTrecho = null;
    let indice = 0;
    const inicio = Date.now();
    const id = 'mitbih-referencia';
    dispositivoAtivo = id;
    intervaloBase = setInterval(() => {
      if (fonteEscolhida !== 'base') return;
      const trecho = Array.from({length:50}, (_, i) => Math.max(0,Math.min(4095,Math.round(2048 + valores[(indice+i)%valores.length]*350))));
      addPacket({device_id:id,fs_hz:250,t0_ms:inicio+indice*4,samples:trecho,synthetic:true,source_label:nome ? 'Arquivo de ECG' : 'Base MIT-BIH',lo_plus:false,lo_minus:false});
      indice += 50;
      if (points.length) trimPoints(points[points.length - 1].t - 30000);
      agendarRender();
    },200);
    let resultado;
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      try {
        const response = await fetch('/api/classify-series',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({samples:valores}),signal:AbortSignal.timeout(15000)});
        if (response.status === 401) throw Object.assign(new Error('Entre na sua conta para analisar arquivos por este aparelho.'), { definitivo: true });
        if (response.status === 403) throw Object.assign(new Error('A análise de arquivos não está liberada por este endereço.'), { definitivo: true });
        if (!response.ok) throw new Error('Classificador indisponível');
        resultado = await response.json();
        break;
      } catch (error) { if (tentativa === 2 || error.definitivo) throw error; await new Promise(resolve=>setTimeout(resolve,1000)); }
    }
    if (geracao !== geracaoBase || fonteEscolhida !== 'base') return;
    ultimoTrecho = { origem: nome ? 'Arquivo de ECG' : 'Base MIT-BIH', nome: nome || 'Amostra MIT-BIH', fs_hz: 250, duracao_s: 2, duracao_total_arquivo_s: total, observacao: 'Apenas os primeiros 2 s do arquivo, não o ECG completo.', unidade: 'normalizada (z-score)', amostras: valores.map((v) => Math.round(v * 1000) / 1000), status: ({ normal: 'NORMAL', anormal: 'ANORMAL' })[resultado.label] || null };
    if (sessaoDaAnalise && nome) {
      const info = document.querySelector('#infoFonte');
      try {
        if (sessaoDaAnalise !== sessaoMonitor) throw new Error('conta alterada');
        // O servidor confere a conta esperada: se outra aba trocou de conta, responde 409 e nada é salvo.
        await perfilApi('ecg', { filename: nome.slice(0, 150), label: resultado.label, confidence: resultado.confidence, samples: valores, total_seconds: total }, contaDaAnalise);
        if (geracao === geracaoBase) info.textContent = `${nome} · ${descreverJanela(total)} analisados e salvos no seu histórico`;
        await carregarECGs();
      } catch (e) { if (geracao === geracaoBase) info.textContent = e.status === 409 ? 'Não salvo: a conta mudou em outra aba.' : 'Analisado, mas não foi possível salvar no histórico.'; }
    } else if (nome && geracao === geracaoBase) {
      document.querySelector('#infoFonte').textContent = `${nome} · entre na conta para salvar no histórico`;
    }
    if (geracao !== geracaoBase || fonteEscolhida !== 'base') return;
    // A resposta pode chegar antes do primeiro pacote desenhado.
    setTimeout(() => { if (fonteEscolhida === 'base' && geracao === geracaoBase) { sinalValido = true; lastPacketAt = Date.now(); addClassification({...resultado,device_id:id,synthetic:true,source_label:nome ? 'Arquivo de ECG' : 'Base MIT-BIH'}); } },300);
  } catch (error) { if (fonteEscolhida === 'base' && geracao === geracaoBase) { limparLeitura(); document.querySelector('#infoFonte').textContent = error.definitivo ? error.message : 'Não foi possível analisar. Verifique se o classificador está em execução.'; } }
}
document.querySelector('#escolhaFonte').addEventListener('change', (event) => {
  if (event.target.name !== 'fonte') return;
  const escolha = event.target.value;
  pararFonte();
  fonteEscolhida = escolha;
  event.target.checked = true;
  document.querySelector('#acoesBase').hidden = fonteEscolhida !== 'base';
  document.querySelector('#semSinal').textContent = fonteEscolhida === 'sensor' ? 'Aguardando sensor…' : 'Selecione um arquivo para começar';
  if (fonteEscolhida === 'base') document.querySelector('#arquivoECG').click();
  if (fonteEscolhida === 'sensor') fetch('/api/health').then(r=>r.json()).then(h=>{
    if (fonteEscolhida !== 'sensor') return;
    document.querySelector('#infoFonte').textContent = h.mock_mode ? 'Este painel está em simulação; inicie o servidor conectado ao sensor.' : !h.sensor_classification_enabled ? 'Leitura disponível. A análise do sensor exige configuração para teste com simulador.' : 'Análise experimental habilitada para teste com simulador.';
  }).catch(()=>{ document.querySelector('#infoFonte').textContent = 'Não foi possível verificar a conexão.'; });
  agendarRender();
});
document.querySelector('#selecionarArquivo').addEventListener('click', () => document.querySelector('#arquivoECG').click());
document.querySelector('#arquivoECG').addEventListener('change', async (event) => {
  const files = Array.from(event.target.files);
  const file = files[0];
  if (!file) return;
  try {
    if (files.some(f => /\.(hea|dat)$/i.test(f.name))) {
      const hea = files.find(f => /\.hea$/i.test(f.name)), dat = files.find(f => /\.dat$/i.test(f.name));
      if (files.length !== 2 || !hea || !dat || hea.name.slice(0,-4) !== dat.name.slice(0,-4)) throw new Error('Selecione juntos os arquivos .hea e .dat do mesmo registro.');
      if (dat.size > 3000000 || hea.size > 20000) throw new Error('O arquivo .dat deve ter até 3 MB.');
      document.querySelector('#infoFonte').textContent = 'Lendo registro PhysioNet…';
      const encoded = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(dat); });
      const response = await fetch('/api/series/wfdb', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:hea.name.slice(0,-4),header:await hea.text(),data:encoded})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Falha ao ler o registro.');
      clearInterval(intervaloBase); points.length=0; limparClassificacao();
      await iniciarBase(result.samples, `${hea.name.slice(0,-4)} · ${result.lead} · origem ${result.fs_original} Hz`, result.total_seconds);
      return;
    }
    if (files.length !== 1 || !/\.(csv|txt)$/i.test(file.name)) throw new Error('Selecione um CSV ou TXT, ou o par .hea e .dat.');
    if (file.size > 2000000) throw new Error('Escolha um arquivo de até 2 MB.');
    const rows = (await file.text()).replace(/^\uFEFF/, '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const csvComCabecalho = Boolean(rows[0] && /[A-Za-z]/.test(rows[0]) && rows[0].includes(','));
    const values = rows.map((row, i) => {
      const token = row.includes(';') ? row.split(';').at(-1).trim().replace(',', '.') : csvComCabecalho ? row.split(',').at(-1).trim() : row.replace(',', '.');
      const number = Number(token);
      if (!token || !Number.isFinite(number)) { if (i === 0) return null; throw new Error('Arquivo inválido: use valores numéricos por linha.'); }
      return number;
    }).filter(v => v !== null);
    if (values.length < 500) throw new Error('O arquivo precisa de pelo menos 500 amostras.');
    const trecho = values.slice(0,500), media = trecho.reduce((a,b)=>a+b,0)/500;
    const desvio = Math.sqrt(trecho.reduce((a,b)=>a+(b-media)**2,0)/500);
    if (desvio < 1e-9) throw new Error('A série está constante e não pode ser analisada.');
    clearInterval(intervaloBase); points.length=0; limparClassificacao();
    // Sem cabeçalho, a duração total considera 250 Hz.
    await iniciarBase(trecho.map(v=>(v-media)/desvio), file.name, values.length / 250);
  } catch (error) { document.querySelector('#infoFonte').textContent = error.message; limparLeitura(); }
  finally { event.target.value = ''; }
});

function addClassification(event) {
  // Nunca mostrar uma decisão atrasada após perda de sinal ou contato.
  const resultadoDaBase = fonteEscolhida === 'base' && event.synthetic === true;
  if (event.device_id !== dispositivoAtivo || (!resultadoDaBase && (!sinalValido || Date.now() - lastPacketAt > 3000))) return;
  const espera = 5000 - (Date.now() - ultimaExibicao);
  if (espera > 0) {
    classificacaoPendente = event;
    if (!temporizadorClassificacao) {
      temporizadorClassificacao = setTimeout(() => {
        temporizadorClassificacao = null;
        const proximo = classificacaoPendente;
        classificacaoPendente = null;
        if (proximo && Date.now() - lastPacketAt <= 3000) addClassification(proximo);
      }, espera);
    }
    return;
  }
  ultimaExibicao = Date.now();
  // O modelo não foi validado: o status vem com a nota de que é experimental.
  exibirStatusLeitura(statusDoRotulo(event.label), 'Experimental · sem valor diagnóstico');
  const d = (v) => v.toFixed(4).replace('.', ',');
  classification.title = `Modelo ${event.model} · distância normal ${d(event.nearest_distances.normal)} · anormal ${d(event.nearest_distances.abnormal)}`;
}

// Escreve só quando o valor muda, para não repetir anúncios em leitores de tela.
function definir(el, propriedade, valor) { if (el[propriedade] !== valor) el[propriedade] = valor; }

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(`${protocol}//${location.host}/live`);
  socket.addEventListener('open', () => {
    socketConectado = true;
    definir(connection, 'textContent', 'Conectado');
    definir(connection, 'className', 'status online');
  });
  socket.addEventListener('message', (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (fonteEscolhida !== 'sensor') return;
    if (message.synthetic) return;
    if (message.type === 'classification') addClassification(message);
    else addPacket(message);
    // Limita a memória mesmo com a aba em segundo plano, quando o desenho fica pausado.
    if (points.length) trimPoints(points[points.length - 1].t - 30000);
    agendarRender();
  });
  socket.addEventListener('close', () => {
    socketConectado = false;
    if (fonteEscolhida === 'base') { setTimeout(connect, 1500); return; }
    lastPacketAt = 0;
    sinalValido = false;
    cursorT = 0;
    definir(connection, 'textContent', 'Reconectando');
    definir(connection, 'className', 'status offline');
    definir(document.querySelector('#semSinal'), 'hidden', false);
    definir(document.querySelector('#legendaSinal'), 'textContent', 'Sem sinal');
    definir(document.querySelector('#legendaSinal'), 'className', 'dot-label');
    limparClassificacao();
    setTimeout(connect, 1500);
  });
}

scale.addEventListener('input', () => {
  pxPerMm = Number(scale.value);
  scaleValue.textContent = `${pxPerMm.toFixed(2).replace('.', ',')} px/mm`;
  scale.setAttribute('aria-valuetext', scaleValue.textContent);
  construirGrade();
  agendarRender();
});
new ResizeObserver(resizeCanvas).observe(canvas);
window.addEventListener('resize', resizeCanvas);
document.addEventListener('visibilitychange', agendarRender);
setInterval(verificarSinal, 500);
limparHistoricoLocal();
verificarConector();
resizeCanvas();
connect();
agendarRender();
