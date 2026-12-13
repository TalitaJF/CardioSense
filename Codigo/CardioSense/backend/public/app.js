const canvas = document.querySelector('#ecg');
const ctx = canvas.getContext('2d');
const connection = document.querySelector('#connection');
const sampleRate = document.querySelector('#sampleRate');
const deviceId = document.querySelector('#deviceId');
const source = document.querySelector('#source');
const leads = document.querySelector('#leads');
const classification = document.querySelector('#classification');
const confidence = document.querySelector('#confidence');
const scale = document.querySelector('#scale');
const scaleValue = document.querySelector('#scaleValue');

// O histórico fica apenas nesta página e é enviado junto das próximas mensagens.
const historicoChat = [];
let geracaoChat = 0;
let requisicaoChat = null;
let conectorDisponivel = false;

// Uma troca de usuário não deve reutilizar nem exibir a conversa anterior.
function limparChat() {
  geracaoChat += 1;
  requisicaoChat?.abort();
  requisicaoChat = null;
  historicoChat.length = 0;
  document.querySelector('#mensagens').replaceChildren();
  document.querySelector('#chatInput').value = '';
  document.querySelector('#chatIntro').hidden = false;
  const feedback = document.querySelector('#chatFeedback');
  feedback.textContent = '';
  feedback.className = 'chat-feedback';
  document.querySelector('#chatSend').disabled = !conectorDisponivel;
}
async function verificarConector() {
  const aiStatus = document.querySelector('#aiStatus');
  const aiBadge = document.querySelector('#aiBadge');
  const titulo = document.querySelector('#aiChatStatus');
  const dica = document.querySelector('#chatHint');
  const intro = document.querySelector('#chatIntro');
  try {
    const status = await (await fetch('/api/ai/status')).json();
    const disponivel = status.available === true;
    conectorDisponivel = disponivel;
    aiStatus.textContent = aiBadge.textContent = disponivel ? 'Localizado' : 'Indisponível';
    aiStatus.className = aiBadge.className = disponivel ? 'pill ok' : 'pill off';
    titulo.textContent = disponivel ? 'Faça uma pergunta' : 'Disponível só no computador servidor';
    dica.textContent = disponivel ? '' : 'Requer o Codex instalado e autenticado.';
    intro.className = disponivel ? 'empty-chat' : 'empty-chat off';
    document.querySelector('#chatInput').disabled = !disponivel;
    document.querySelector('#chatSend').disabled = !disponivel;
  } catch {
    conectorDisponivel = false;
    aiStatus.textContent = aiBadge.textContent = 'Sem resposta';
    aiStatus.className = aiBadge.className = 'pill warn';
    titulo.textContent = 'Servidor sem resposta';
    dica.textContent = 'Recarregue a página.';
    intro.className = 'empty-chat';
    document.querySelector('#chatInput').disabled = true;
    document.querySelector('#chatSend').disabled = true;
  }
}
document.querySelector('#chatForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = document.querySelector('#chatInput');
  const message = input.value.trim();
  if (!message || requisicaoChat || !conectorDisponivel) return;
  const geracao = geracaoChat;
  const controlador = new AbortController();
  requisicaoChat = controlador;
  const messages = document.querySelector('#mensagens');
  const feedback = document.querySelector('#chatFeedback');
  const add = (text, role) => {
    const item = document.createElement('p');
    item.className = `message ${role}`;
    item.textContent = text;
    messages.append(item);
    messages.scrollTop = messages.scrollHeight;
  };
  document.querySelector('#chatIntro').hidden = true;
  add(message, 'user');
  input.value = '';
  if (document.activeElement === document.querySelector('#chatSend')) input.focus();
  document.querySelector('#chatSend').disabled = true;
  feedback.className = 'chat-feedback';
  feedback.textContent = 'Respondendo…';
  try {
    const response = await fetch('/api/ai/chat', { method: 'POST', signal: controlador.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, history: historicoChat.slice(-8) }) });
    const result = await response.json().catch(() => ({}));
    if (geracao !== geracaoChat) return;
    if (!response.ok || typeof result.reply !== 'string') throw new Error(result.error || 'Falha ao enviar. Tente de novo.', { cause: 'api' });
    add(result.reply, 'assistant');
    historicoChat.push({ role: 'user', text: message }, { role: 'assistant', text: result.reply });
    feedback.textContent = '';
  } catch (error) {
    if (geracao === geracaoChat && error.name !== 'AbortError') {
      feedback.textContent = error.cause === 'api' ? error.message : 'Falha ao enviar. Tente de novo.';
      messages.lastElementChild?.remove();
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
verificarConector();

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
async function perfilApi(path, body = {}) {
  const response = await fetch(`/api/profiles/${path}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) })
    .catch(() => { throw new Error('Contas indisponíveis. Entre como visitante.'); });
  const result = await response.json().catch(() => ({error:'Contas indisponíveis. Entre como visitante.'}));
  if (!response.ok) throw new Error(result.error || 'Contas indisponíveis. Entre como visitante.');
  return result;
}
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

// Alertas: lista enxuta, contador de não lidos e anúncio discreto para leitores de tela.
let pendentesAlerta = 0;
function atualizarContador() {
  document.querySelectorAll('[data-contador]').forEach((badge) => {
    badge.textContent = pendentesAlerta > 99 ? '99+' : String(pendentesAlerta);
    badge.hidden = pendentesAlerta === 0;
    const n = pendentesAlerta;
    const rotulo = n > 99 ? 'mais de 99 novos' : `${n} ${n === 1 ? 'novo' : 'novos'}`;
    badge.closest('button').setAttribute('aria-label', n ? `Alertas, ${rotulo}` : 'Alertas');
  });
}
function estadoVazioAlertas() {
  const item = document.createElement('li');
  item.className = 'empty-alert';
  item.textContent = 'Nenhum alerta';
  return item;
}
function criarItemAlerta(mensagem, quando) {
  const item = document.createElement('li');
  item.className = 'alert-item';
  item.innerHTML = '<span class="alert-dot" aria-hidden="true"></span><div class="alert-body"><strong></strong><small></small></div><time class="alert-time"></time>';
  item.querySelector('strong').textContent = mensagem;
  const hora = item.querySelector('time');
  hora.dateTime = quando.toISOString();
  hora.textContent = formatarHora(quando);
  return item;
}
// Hoje: só a hora. Outros dias: data e hora. Revalidado ao abrir a lista, pois a data muda à meia-noite.
function formatarHora(quando) {
  return quando.toDateString() === new Date().toDateString()
    ? quando.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit', second:'2-digit' })
    : `${quando.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit' })} ${quando.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' })}`;
}
function atualizarHorasAlertas() {
  document.querySelectorAll('#alertas time').forEach((t) => { t.textContent = formatarHora(new Date(t.dateTime)); });
}
function limparHistoricoLocal() {
  const lista = document.querySelector('#alertas');
  lista.replaceChildren(estadoVazioAlertas());
  delete lista.dataset.vazia;
  document.querySelector('#avisoAlerta').textContent = '';
  ultimoAlerta = '';
  ultimoRegistro = { msg: '', t: 0 };
  pendentesAlerta = 0;
  atualizarContador();
}

function abrirPainel(nome, visitante) {
  document.querySelector('#nomePerfil').textContent = nome;
  document.querySelector('#tipoSessao').textContent = visitante ? 'Sem conta' : 'Conta local';
  document.querySelector('#avatar').textContent = nome.trim().charAt(0).toUpperCase() || 'C';
  document.querySelector('#notaAlertas').textContent = visitante ? 'Como visitante, os alertas ficam só nesta aba.' : '';
  document.querySelector('#cadastro').hidden = true;
  document.querySelector('#aplicacao').hidden = false;
  window.scrollTo(0, 0);
  trocarPagina(location.hash.slice(1) || 'monitoramento', true);
  requestAnimationFrame(resizeCanvas);
}
async function entrar(username, password) {
  const user = await perfilApi('login', {username,password});
  perfilForm.reset();
  sessaoMonitor = (await perfilApi('sessions')).id;
  const { alerts } = await perfilApi('alerts/list');
  limparHistoricoLocal();
  const lista = document.querySelector('#alertas');
  if (alerts.length) { lista.replaceChildren(); lista.dataset.vazia='nao'; }
  for (const alert of alerts) lista.append(criarItemAlerta(alert.message, new Date(alert.created_at)));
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
document.querySelector('#pularCadastro').addEventListener('click', async () => { if (enviarPerfil.getAttribute('aria-busy') === 'true') return; limparChat(); if (sessaoMonitor) await perfilApi('logout').catch(() => {}); sessaoMonitor=null; perfilForm.reset(); limparHistoricoLocal(); mostrarStatus(''); abrirPainel('Visitante', true); });

// Encerra a sessão e volta à tela de entrada.
async function editarPerfil() {
  limparChat();
  if (sessaoMonitor) await perfilApi('logout').catch(() => {});
  sessaoMonitor = null;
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
const titulos = { monitoramento: 'Monitoramento', historico: 'Alertas', conectores: 'Serviços', chat: 'Assistente' };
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
  if (target === 'historico') { pendentesAlerta = 0; atualizarContador(); atualizarHorasAlertas(); }
  if (target === 'conectores') atualizarServicos();
  if (target === 'monitoramento') requestAnimationFrame(resizeCanvas);
  if (focar) { window.scrollTo(0, 0); document.getElementById(target).focus({ preventScroll: true }); }
}
document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', (event) => {
  event.preventDefault();
  const target = button.dataset.page;
  if (location.hash !== `#${target}`) location.hash = target; else trocarPagina(target, true);
}));
window.addEventListener('hashchange', () => { if (!document.querySelector('#aplicacao').hidden) trocarPagina(location.hash.slice(1), true); });

// Estado dos serviços que alimentam o painel (somente leitura).
function definirPill(id, texto, tipo) {
  const pill = document.querySelector(id);
  pill.textContent = texto;
  pill.className = `pill ${tipo}`;
}
// Contadores do servidor são acumulados: só um aumento recente indica falha atual.
let servicosEmCurso = false;
const falhas = { classificador: { anterior: null, em: 0 }, influx: { anterior: null, em: 0 } };
function falhaRecente(chave, total) {
  const f = falhas[chave];
  if (f.anterior !== null && total > f.anterior) f.em = Date.now();
  f.anterior = total;
  return Date.now() - f.em < 30000;
}
async function atualizarServicos() {
  if (servicosEmCurso) return;
  servicosEmCurso = true;
  try {
    const h = await (await fetch('/api/health', { signal: AbortSignal.timeout(4000) })).json();
    const n = (v) => Number(v || 0).toLocaleString('pt-BR');
    if (h.mock_mode) definirPill('#statusMqtt', 'Simulação', 'off');
    else definirPill('#statusMqtt', h.mqtt_connected ? 'Ativo' : 'Desconectado', h.mqtt_connected ? 'ok' : 'warn');
    document.querySelector('#detalheMqtt').textContent = `${n(h.packets_received)} pacotes recebidos`;
    const influxFalhando = falhaRecente('influx', Number(h.influx_write_errors || 0));
    if (!h.influx_enabled) definirPill('#statusInflux', h.mock_mode ? 'Simulação' : 'Não configurado', 'off');
    else definirPill('#statusInflux', influxFalhando ? 'Com falhas' : 'Ativo', influxFalhando ? 'warn' : 'ok');
    document.querySelector('#detalheInflux').textContent = !h.influx_enabled
      ? (h.mock_mode ? 'Gravação desativada na simulação' : 'Defina as variáveis INFLUX_*')
      : h.influx_write_errors > 0
        ? `${n(h.influx_writes_ok)} gravações · ${n(h.influx_write_errors)} com erro`
        : `${n(h.influx_writes_ok)} gravações`;
    const semClassificador = falhaRecente('classificador', Number(h.classification_errors || 0)) || (!h.latest_classification && h.classification_errors > 0);
    if (h.latest_classification) definirPill('#statusClassificador', 'Ativo', 'ok');
    else if (semClassificador) definirPill('#statusClassificador', 'Sem resposta', 'warn');
    else definirPill('#statusClassificador', 'Aguardando', 'off');
    document.querySelector('#detalheClassificador').textContent = semClassificador ? 'Verifique CLASSIFIER_URL' : 'Modelo KNN-DTW';
    if (document.querySelector('#aiStatus').textContent === 'Sem resposta') verificarConector();
  } catch {
    ['#statusMqtt', '#statusInflux', '#statusClassificador'].forEach((id) => definirPill(id, 'Sem resposta', 'warn'));
    verificarConector();
    ['#detalheMqtt', '#detalheInflux'].forEach((id) => { document.querySelector(id).textContent = '—'; });
  } finally {
    servicosEmCurso = false;
  }
}
setInterval(() => { if (paginaAtual === 'conectores' && !document.hidden && !document.querySelector('#aplicacao').hidden) atualizarServicos(); }, 5000);

const PAPER_SPEED_MM_S = 25;
const points = [];
let pxPerMm = Number(scale.value);
let lastPacketAt = 0;
// Para evitar misturar sinais, a página fixa o primeiro dispositivo até ser atualizada.
let dispositivoAtivo = null;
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
  const lista = document.querySelector('#alertas');
  if (lista.dataset.vazia !== 'nao') { lista.replaceChildren(); lista.dataset.vazia = 'nao'; }
  const item = criarItemAlerta(mensagem, new Date());
  lista.prepend(item);
  while (lista.children.length > 100) lista.lastElementChild.remove();
  const aviso = document.querySelector('#avisoAlerta');
  aviso.textContent = '';
  setTimeout(() => { aviso.textContent = mensagem; }, 50);
  if (paginaAtual !== 'historico' || document.querySelector('#aplicacao').hidden) { pendentesAlerta += 1; atualizarContador(); }
  if (sessaoMonitor) perfilApi('alerts', { sessionId:sessaoMonitor, message:mensagem }).catch(() => {
    const nota = item.querySelector('small');
    nota.textContent = 'Não salvo na conta';
    nota.className = 'erro';
  });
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
  if (Date.now() - lastPacketAt <= 3000) { estavaAoVivo = true; return; }
  sinalValido = false;
  definir(classification, 'textContent', '—');
  definir(classification, 'className', 'dot-label');
  definir(classification, 'title', '');
  definir(confidence, 'textContent', '—');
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
  packet.samples.forEach((value, index) => points.push({ t: packet.t0_ms + index * interval, value }));
  lastPacketAt = Date.now();
  const semContato = Boolean(packet.lo_plus || packet.lo_minus);
  sinalValido = !packet.packet_gap && !semContato;
  definir(connection, 'textContent', 'Conectado');
  definir(connection, 'className', 'status online');
  definir(document.querySelector('#semSinal'), 'hidden', true);
  definir(document.querySelector('#legendaSinal'), 'textContent', packet.packet_gap ? 'Perda de pacotes' : 'Ao vivo');
  definir(document.querySelector('#legendaSinal'), 'className', packet.packet_gap ? 'dot-label gap' : 'dot-label live');
  definir(sampleRate, 'textContent', `${packet.fs_hz} Hz`);
  definir(deviceId, 'textContent', packet.device_id);
  definir(deviceId, 'title', packet.device_id);
  definir(source, 'textContent', packet.synthetic ? 'Simulação' : 'AD8232');
  definir(leads, 'textContent', semContato ? 'Sem contato' : 'OK');
  definir(leads, 'className', semContato ? 'anormal' : '');
  if (packet.packet_gap || semContato) {
    limparClassificacao();
    registrarAlerta(packet.packet_gap ? 'Perda de pacotes' : 'Eletrodo sem contato');
    definir(classification, 'textContent', '—');
    definir(classification, 'className', 'dot-label');
    definir(classification, 'title', '');
    definir(confidence, 'textContent', '—');
  } else {
    ultimoAlerta = '';
  }
}

function addClassification(event) {
  // Nunca mostrar uma decisão atrasada após perda de sinal ou contato.
  if (!sinalValido || event.device_id !== dispositivoAtivo || Date.now() - lastPacketAt > 3000) return;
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
  classification.textContent = `${event.synthetic ? 'Simulação' : 'Experimental'}: ${event.label}`;
  classification.className = `dot-label ${event.label}`;
  confidence.textContent = `${Math.round(event.confidence * 100)}%`;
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
    if (message.type === 'classification') addClassification(message);
    else addPacket(message);
    // Limita a memória mesmo com a aba em segundo plano, quando o desenho fica pausado.
    if (points.length) trimPoints(points[points.length - 1].t - 30000);
    agendarRender();
  });
  socket.addEventListener('close', () => {
    socketConectado = false;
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
resizeCanvas();
connect();
agendarRender();
