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
  document.querySelector('#chatFeedback').textContent = 'O assistente não acessa automaticamente seu perfil, ECG ou histórico.';
  document.querySelector('#chatSend').disabled = !conectorDisponivel;
}
async function verificarConector() {
  try {
    const status = await (await fetch('/api/ai/status')).json();
    const disponivel = status.available === true;
    conectorDisponivel = disponivel;
    document.querySelector('#aiStatus').textContent = disponivel ? 'CODEX LOCALIZADO' : 'NÃO DISPONÍVEL';
    document.querySelector('#aiBadge').textContent = disponivel ? 'DISPONÍVEL' : 'INDISPONÍVEL';
    document.querySelector('#aiChatStatus').textContent = disponivel ? 'Autenticação verificada ao enviar' : 'Conector não configurado ou acesso remoto';
    document.querySelector('#chatHint').textContent = disponivel ? 'Escreva sua mensagem para iniciar.' : 'Use o chat no computador servidor com o Codex instalado.';
    document.querySelector('#chatInput').disabled = !disponivel;
    document.querySelector('#chatSend').disabled = !disponivel;
  } catch {
    conectorDisponivel = false;
    document.querySelector('#aiStatus').textContent = 'INDISPONÍVEL';
    document.querySelector('#aiChatStatus').textContent = 'Servidor indisponível';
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
  const add = (text, role) => {
    const item = document.createElement('p');
    item.className = `message ${role}`;
    item.textContent = text;
    messages.append(item);
  };
  document.querySelector('#chatIntro').hidden = true;
  add(message, 'user');
  input.value = '';
  document.querySelector('#chatSend').disabled = true;
  document.querySelector('#chatFeedback').textContent = 'Aguarde a resposta…';
  try {
    const response = await fetch('/api/ai/chat', { method: 'POST', signal: controlador.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, history: historicoChat.slice(-8) }) });
    const result = await response.json();
    if (geracao !== geracaoChat) return;
    if (!response.ok) throw new Error(result.error || 'Não foi possível enviar.');
    add(result.reply, 'assistant');
    historicoChat.push({ role: 'user', text: message }, { role: 'assistant', text: result.reply });
    document.querySelector('#chatFeedback').textContent = 'O assistente não acessa automaticamente seu perfil, ECG ou histórico.';
  } catch (error) {
    if (geracao === geracaoChat && error.name !== 'AbortError') document.querySelector('#chatFeedback').textContent = error.message;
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
const camposConta = document.createElement('div');
camposConta.className = 'account-fields';
camposConta.innerHTML = '<label>Usuário<input name="usuario" autocomplete="username" maxlength="40" placeholder="Seu usuário"></label><label>Senha<input name="senha" type="password" autocomplete="current-password" maxlength="128" placeholder="Pelo menos 10 caracteres"></label><p id="contaStatus" role="status"></p><button type="button" id="criarConta" class="outline-button">Criar conta</button>';
perfilForm.insertBefore(camposConta, perfilForm.querySelector('.profile-storage'));
perfilForm.querySelector('.profile-storage').remove();
perfilForm.querySelector('button[type="submit"]').textContent = 'Entrar na conta';
perfilForm.querySelector('button[type="submit"]').formNoValidate = true;
async function perfilApi(path, body = {}) {
  const response = await fetch(`/api/profiles/${path}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
  const result = await response.json().catch(() => ({error:'Banco de perfis não configurado neste servidor.'}));
  if (!response.ok) throw new Error(result.error || 'Banco de perfis indisponível.');
  return result;
}
function dadosPerfil() {
  const form = new FormData(perfilForm);
  return { username:form.get('usuario'), password:form.get('senha'), name:form.get('nome'), age:form.get('idade'), sex:form.get('sexo'), history:form.get('historico') };
}
function limparHistoricoLocal() {
  const lista = document.querySelector('#alertas');
  lista.replaceChildren();
  delete lista.dataset.vazia;
  const item = document.createElement('li');
  item.className = 'empty-alert';
  item.textContent = 'Nenhum alerta por aqui';
  lista.append(item);
  ultimoAlerta = '';
}
document.querySelector('#criarConta').addEventListener('click', async () => {
  try { await perfilApi('register', dadosPerfil()); document.querySelector('#contaStatus').textContent = 'Conta criada. Agora entre com seu usuário e senha.'; }
  catch(e) { document.querySelector('#contaStatus').textContent = e.message; }
});
function abrirPainel(nome) {
  document.querySelector('#nomePerfil').textContent = nome;
  document.querySelector('#avatar').textContent = nome.charAt(0).toUpperCase();
  document.querySelector('#cadastro').hidden = true;
  document.querySelector('#aplicacao').hidden = false;
  trocarPagina(location.hash.slice(1) || 'monitoramento');
  requestAnimationFrame(resizeCanvas);
}
document.querySelector('#perfil').addEventListener('submit', async (event) => {
  event.preventDefault();
  limparChat();
  try {
    const { username, password } = dadosPerfil();
    const user = await perfilApi('login', {username,password});
    perfilForm.reset();
    sessaoMonitor = (await perfilApi('sessions')).id;
    const { alerts } = await perfilApi('alerts/list');
    limparHistoricoLocal();
    const lista = document.querySelector('#alertas');
    if (alerts.length) { lista.replaceChildren(); lista.dataset.vazia='nao'; }
    for (const alert of alerts) { const item=document.createElement('li'); item.textContent=`${new Date(alert.created_at).toLocaleString('pt-BR')} — ${alert.message}`; lista.append(item); }
    abrirPainel(user.name);
  } catch(e) { document.querySelector('#contaStatus').textContent = e.message; }
});
document.querySelector('#pularCadastro').addEventListener('click', async () => { limparChat(); if (sessaoMonitor) await perfilApi('logout').catch(() => {}); sessaoMonitor=null; perfilForm.reset(); limparHistoricoLocal(); abrirPainel('Visitante'); });

// Permite retornar ao formulário sem perder a sessão nem criar uma conta.
async function editarPerfil() {
  limparChat();
  if (sessaoMonitor) await perfilApi('logout').catch(() => {});
  sessaoMonitor = null;
  perfilForm.reset();
  limparHistoricoLocal();
  document.querySelector('#contaStatus').textContent = 'Sessão encerrada. Entre novamente ou crie outra conta.';
  document.querySelector('#aplicacao').hidden = true;
  document.querySelector('#cadastro').hidden = false;
  document.querySelector('#perfil [name="nome"]').focus();
}
document.querySelector('#editarPerfil').addEventListener('click', editarPerfil);
document.querySelector('#editarPerfilMobile').addEventListener('click', editarPerfil);

// Troca de abas sem recarregar a página ou enviar dados para um serviço externo.
function trocarPagina(target) {
  if (!document.getElementById(target)?.classList.contains('page')) target = 'monitoramento';
  document.querySelectorAll('.page').forEach((page) => { page.hidden = page.id !== target; });
  document.querySelectorAll('.navigation button').forEach((item) => {
    const ativo = item.dataset.page === target;
    item.classList.toggle('selected', ativo);
    if (ativo) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  });
  const titulos = { monitoramento: 'Monitoramento', historico: 'Histórico de alertas', conectores: 'Conectores', chat: 'Chat com IA' };
  document.querySelector('#paginaAtual').textContent = titulos[target];
  document.title = `${titulos[target]} | CardioSense`;
  if (target === 'monitoramento') requestAnimationFrame(resizeCanvas);
}
document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', (event) => {
  event.preventDefault();
  const target = button.dataset.page;
  if (location.hash !== `#${target}`) location.hash = target; else trocarPagina(target);
}));
window.addEventListener('hashchange', () => trocarPagina(location.hash.slice(1)));

const PAPER_SPEED_MM_S = 25;
const points = [];
let pxPerMm = Number(scale.value);
let lastPacketAt = 0;
// Para evitar misturar sinais, a página fixa o primeiro dispositivo até ser atualizada.
let dispositivoAtivo = null;
let socketConectado = false;
let sinalValido = false;
let ultimoAlerta = '';
// A última decisão exibida fica visível por cinco segundos; novas decisões aguardam sua vez.
let ultimaExibicao = 0;
let classificacaoPendente = null;
let temporizadorClassificacao = null;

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
  const lista = document.querySelector('#alertas');
  if (lista.dataset.vazia !== 'nao') { lista.replaceChildren(); lista.dataset.vazia = 'nao'; }
  const item = document.createElement('li');
  item.textContent = `${new Date().toLocaleTimeString('pt-BR')} — ${mensagem}`;
  lista.prepend(item);
  if (sessaoMonitor) perfilApi('alerts', { sessionId:sessaoMonitor, message:mensagem }).catch(() => { item.textContent += ' — não foi possível salvar'; });
}

function resizeCanvas() {
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function drawGrid(width, height) {
  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(0, 0, width, height);
  const minor = pxPerMm;
  for (let x = 0; x <= width; x += minor) {
    ctx.strokeStyle = Math.round(x / minor) % 5 === 0 ? '#ef9a9a' : '#f8d5d5';
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
  }
  for (let y = 0; y <= height; y += minor) {
    ctx.strokeStyle = Math.round(y / minor) % 5 === 0 ? '#ef9a9a' : '#f8d5d5';
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
  }
}

function render() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  drawGrid(width, height);

  const now = Date.now();
  const pxPerSecond = PAPER_SPEED_MM_S * pxPerMm;
  const visibleMs = (width / pxPerSecond) * 1000;
  const start = now - visibleMs;
  while (points.length && points[0].t < start - 1000) points.shift();

  if (points.length > 1) {
    ctx.strokeStyle = '#9c2441';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    let started = false;
    for (const point of points) {
      if (point.t < start) continue;
      const x = ((point.t - start) / 1000) * pxPerSecond;
      const y = height - (point.value / 4095) * height;
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  if (Date.now() - lastPacketAt > 3000) {
    sinalValido = false;
    connection.textContent = socketConectado ? 'Aguardando dados' : 'Reconectando';
    connection.className = 'status offline';
    classification.textContent = 'Sem dados recentes';
    classification.className = '';
    confidence.textContent = '-';
    document.querySelector('#semSinal').hidden = false;
    document.querySelector('#legendaSinal').textContent = socketConectado ? 'Aguardando dados' : 'Conexão interrompida';
    limparClassificacao();
  }
  requestAnimationFrame(render);
}

function addPacket(packet) {
  if (!packet || typeof packet.device_id !== 'string' || !Array.isArray(packet.samples) || !Number.isFinite(packet.t0_ms) || !Number.isFinite(packet.fs_hz) || packet.fs_hz <= 0) return;
  if (dispositivoAtivo === null) dispositivoAtivo = packet.device_id;
  if (packet.device_id !== dispositivoAtivo) return;
  const interval = 1000 / packet.fs_hz;
  packet.samples.forEach((value, index) => points.push({ t: packet.t0_ms + index * interval, value }));
  lastPacketAt = Date.now();
  sinalValido = !packet.packet_gap && !packet.lo_plus && !packet.lo_minus;
  connection.textContent = packet.packet_gap ? 'Conectado - perda detectada' : 'Conectado';
  connection.className = packet.packet_gap ? 'status offline' : 'status online';
  document.querySelector('#semSinal').hidden = true;
  document.querySelector('#legendaSinal').textContent = packet.packet_gap ? 'Perda de pacote detectada' : 'Sinal recebido';
  sampleRate.textContent = `${packet.fs_hz} Hz`;
  deviceId.textContent = packet.device_id;
  source.textContent = packet.synthetic ? 'Simulação' : 'AD8232';
  leads.textContent = packet.lo_plus || packet.lo_minus ? 'Verificar contato' : 'OK';
  if (packet.packet_gap || packet.lo_plus || packet.lo_minus) {
    limparClassificacao();
    registrarAlerta(packet.packet_gap ? 'Perda de pacote detectada' : 'Verificar conexão dos eletrodos');
    classification.textContent = 'Aguardando sinal válido';
    classification.className = '';
    confidence.textContent = '-';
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
  classification.className = event.label;
  confidence.textContent = `${Math.round(event.confidence * 100)}%`;
  classification.title = `Modelo: ${event.model} | distância normal: ${event.nearest_distances.normal.toFixed(4)} | distância anormal: ${event.nearest_distances.abnormal.toFixed(4)}`;
}

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(`${protocol}//${location.host}/live`);
  socket.addEventListener('open', () => { socketConectado = true; });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.type === 'classification') addClassification(message);
    else addPacket(message);
  });
  socket.addEventListener('close', () => {
    socketConectado = false;
    lastPacketAt = 0;
    sinalValido = false;
    connection.textContent = 'Reconectando';
    connection.className = 'status offline';
    document.querySelector('#semSinal').hidden = false;
    document.querySelector('#legendaSinal').textContent = 'Conexão interrompida';
    limparClassificacao();
    setTimeout(connect, 1500);
  });
}

async function loadLatestClassification() {
  try {
    const response = await fetch('/api/classification/latest');
    const latest = await response.json();
    if (latest.type === 'classification') addClassification(latest);
  } catch {
    // O WebSocket continuara tentando; esta consulta e apenas para restaurar o ultimo estado.
  }
}

scale.addEventListener('input', () => {
  pxPerMm = Number(scale.value);
  scaleValue.textContent = `${pxPerMm.toFixed(2).replace('.', ',')} px/mm`;
});
window.addEventListener('resize', resizeCanvas);
resizeCanvas();
loadLatestClassification();
connect();
requestAnimationFrame(render);
