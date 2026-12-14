// Executar: node --test testes/chat_isolamento.test.cjs
// Testa o trecho <chat> de app.js com um DOM mínimo e dados fictícios.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const fonte = fs.readFileSync(path.join(__dirname, '../backend/public/app.js'), 'utf8');
const trechoChat = fonte.slice(fonte.indexOf('// <chat>'), fonte.indexOf('// </chat>'));

const PROVEDORES_PADRAO = () => [
  { id: 'codex', label: 'Codex', available: false, models: ['padrao'], help: 'Instale.', destination: 'CLI local' },
  { id: 'anthropic', label: 'Claude', available: true, models: ['modelo-ficticio-a', 'modelo-ficticio-b'], destination: 'API externa fictícia' },
];
function criarAmbiente({ respostas, perfil = {}, globais = {}, provedores = PROVEDORES_PADRAO() }) {
  const estado = { provedores };
  const elementos = new Map();
  const novo = (id = '') => {
    const el = {
      id, textContent: '', value: '', hidden: false, disabled: false, checked: false, className: '', title: '',
      children: [], listeners: {}, files: [], style: {}, attrs: {}, scrollTop: 0, scrollHeight: 0, parent: null,
      addEventListener(nome, fn) { this.listeners[nome] = fn; },
      append(...filhos) { for (const f of filhos) { f.parent = this; this.children.push(f); } },
      replaceChildren(...filhos) { this.children = []; this.append(...filhos); },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); },
      setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
      focus() {}, querySelector: () => novo(), querySelectorAll: () => [],
      get texto() { return [this.textContent, ...this.children.map((c) => c.texto)].join(''); },
    };
    return el;
  };
  const el = (sel) => { if (!elementos.has(sel)) elementos.set(sel, novo(sel)); return elementos.get(sel); };
  el('#incluirTrecho').checked = true;
  const sugestoes = [novo('sug-1'), novo('sug-2')];
  sugestoes[0].textContent = 'O que significa o traçado exibido?';
  sugestoes[1].textContent = 'Como o eletrodo sem contato afeta o sinal?';
  const pendentes = [];
  el('#chatForm').requestSubmit = () => { pendentes.push(el('#chatForm').listeners.submit({ preventDefault() {} })); };
  const chamadas = [];
  const fetch = async (url, options) => {
    if (url === '/api/ai/status') return { json: async () => ({ providers: JSON.parse(JSON.stringify(estado.provedores)) }) };
    chamadas.push(JSON.parse(options.body));
    return respostas(chamadas.length);
  };
  const armazenamento = new Map([['cardiosense.agente', JSON.stringify({ provider: 'anthropic', model: 'modelo-ficticio-b' })]]);
  const context = vm.createContext({
    document: { querySelector: el, querySelectorAll: (sel) => (sel === '.suggestion' ? sugestoes : []), createElement: () => novo(), createElementNS: undefined },
    localStorage: { getItem: (k) => armazenamento.get(k) ?? null, setItem: (k, v) => armazenamento.set(k, v), removeItem: (k) => armazenamento.delete(k) },
    fetch, AbortController, Date, Math, JSON,
    perfilApi: async (rota) => { if (!perfil[rota]) throw new Error('indisponível'); return typeof perfil[rota] === 'function' ? perfil[rota]() : perfil[rota]; },
    ...globais,
  });
  vm.runInContext(`${trechoChat}\nglobalThis.api = { limparChat, verificarConector, consentir: (id) => { consentimentos.add(chaveConsentimento(provedores.find((p) => p.id === id))); aplicarEstadoConector(); }, escolher: (provider, model) => { agente = { provider, model }; aplicarEstadoConector(); }, definirTrecho: (t) => { ultimoTrecho = t; }, autorizar: (v) => { autorizacaoHistorico = v; } };`, context);
  return { context, el, chamadas, sugestoes, pendentes, estado };
}
const enviar = (el, texto) => { el('#chatInput').value = texto; return el('#chatForm').listeners.submit({ preventDefault() {} }); };

test('trocar usuário limpa a conversa e ignora resposta atrasada', async () => {
  let liberar;
  const { context, el, chamadas } = criarAmbiente({ respostas: (n) => n === 1 ? new Promise((r) => { liberar = r; }) : { ok: true, json: async () => ({ reply: 'Resposta para a nova sessão' }) } });
  await context.api.verificarConector();
  context.api.consentir('anthropic');
  const primeira = enviar(el, 'mensagem da primeira pessoa');
  await new Promise(setImmediate);
  assert.equal(el('#mensagens').children.length, 1);
  context.api.limparChat();
  assert.equal(el('#mensagens').children.length, 0);
  liberar({ ok: true, json: async () => ({ reply: 'resposta antiga' }) });
  await primeira;
  assert.equal(el('#mensagens').children.length, 0);
  // A troca de conta também zera a permissão de envio.
  await enviar(el, 'sem nova permissão');
  assert.equal(chamadas.length, 1, 'Nada enviado sem permissão');
  context.api.consentir('anthropic');
  await enviar(el, 'mensagem da segunda pessoa');
  assert.deepEqual(chamadas[1].history, []);
  assert.deepEqual(el('#mensagens').children.map((m) => m.children[0].textContent), ['mensagem da segunda pessoa', 'Resposta para a nova sessão']);
});

test('envia agente e modelo escolhidos, trecho e histórico autorizado, e informa o envio', async () => {
  const perfil = { 'ecg/list': { items: [{ id: 'x', filename: 'ficticio.csv', label: 'normal', confidence: 0.7, created_at: '2026-01-01T00:00:00Z' }] } };
  const { context, el, chamadas } = criarAmbiente({ perfil, globais: { sessaoMonitor: 'sessao-ficticia' }, respostas: () => ({ ok: true, json: async () => ({ reply: 'ok' }) }) });
  await context.api.verificarConector();
  assert.equal(el('#chatInput').disabled, true, 'Bloqueado até permitir o envio');
  assert.equal(el('#consentimento').hidden, false);
  assert.match(el('#consentimentoTexto').textContent, /API externa fictícia/);
  await enviar(el, 'antes da permissão');
  assert.equal(chamadas.length, 0);
  context.api.consentir('anthropic');
  assert.equal(el('#chatInput').disabled, false);
  assert.equal(el('#consentimento').hidden, true);
  context.api.definirTrecho({ origem: 'Arquivo de ECG', nome: 'ficticio.csv', duracao_s: 2, duracao_total_arquivo_s: 130, amostras: [0.1, 0.2] });

  await enviar(el, 'sem autorização');
  assert.equal(chamadas[0].provider, 'anthropic');
  assert.equal(chamadas[0].model, 'modelo-ficticio-b');
  assert.deepEqual(chamadas[0].context.ultimo_trecho.amostras, [0.1, 0.2]);
  assert.equal(chamadas[0].context.historico_ecg, undefined, 'histórico só com autorização');

  context.api.autorizar(true);
  await enviar(el, 'com autorização');
  assert.equal(chamadas[1].context.historico_ecg.length, 1);
  assert.equal(chamadas[1].context.historico_ecg[0].status, 'NORMAL');
  const bolha = el('#mensagens').children.at(-2);
  assert.match(bolha.texto, /Enviado para Claude com: último trecho \(ficticio\.csv, 2 s\), histórico \(1 registro\)/);
  assert.doesNotMatch(bolha.texto, /Ver dados enviados/, 'Sem o painel de dados enviados');

  el('#incluirTrecho').checked = false;
  await enviar(el, 'sem trecho');
  assert.equal(chamadas[2].context.ultimo_trecho, undefined);
});

test('visitante não envia histórico mesmo se a autorização ficar ligada', async () => {
  const { context, el, chamadas } = criarAmbiente({ perfil: { 'ecg/list': { items: [{ filename: 'a', label: 'normal', confidence: 1 }] } }, globais: { sessaoMonitor: null }, respostas: () => ({ ok: true, json: async () => ({ reply: 'ok' }) }) });
  await context.api.verificarConector();
  context.api.consentir('anthropic');
  context.api.autorizar(true);
  await enviar(el, 'oi');
  assert.equal(chamadas[0].context.historico_ecg, undefined);
});

test('sugestões ficam desativadas e não enviam nada sem permissão do agente', async () => {
  const { context, el, chamadas, sugestoes, pendentes } = criarAmbiente({ respostas: () => ({ ok: true, json: async () => ({ reply: 'ok' }) }) });
  await context.api.verificarConector();
  assert.ok(sugestoes.every((b) => b.disabled), 'Sugestões desativadas antes da permissão');
  // Mesmo que o clique chegue (ex.: botão reabilitado por fora), nada é enviado.
  sugestoes[0].listeners.click();
  // E o envio direto do formulário também é barrado no próprio handler.
  el('#chatInput').value = 'tentativa direta';
  await el('#chatForm').listeners.submit({ preventDefault() {} });
  await Promise.all(pendentes);
  assert.equal(chamadas.length, 0, 'Nenhuma requisição ao chat sem permissão');
  assert.equal(el('#mensagens').children.length, 0);
  context.api.consentir('anthropic');
  assert.ok(sugestoes.every((b) => !b.disabled), 'Sugestões liberadas após permitir');
  sugestoes[1].listeners.click();
  await Promise.all(pendentes);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].message, 'Como o eletrodo sem contato afeta o sinal?');
  // Trocar de conta zera a permissão: sugestões voltam a ficar bloqueadas.
  context.api.limparChat();
  context.api.verificarConector && await context.api.verificarConector();
  assert.ok(sugestoes.every((b) => b.disabled));
  sugestoes[0].listeners.click();
  await Promise.all(pendentes);
  assert.equal(chamadas.length, 1, 'Nada enviado após a troca de conta sem nova permissão');
});

// Leitura lenta do histórico controlada por uma Promise: a troca acontece enquanto montarContexto() aguarda.
function leituraLenta() {
  let liberar;
  const promessa = new Promise((r) => { liberar = r; });
  return { perfil: { 'ecg/list': () => promessa }, liberar: () => liberar({ items: [{ filename: 'ficticio.csv', label: 'normal', confidence: 0.7, window_seconds: 2, total_seconds: 10, created_at: '2026-01-01' }] }) };
}
const comOpenAI = () => [...PROVEDORES_PADRAO(), { id: 'openai', label: 'OpenAI', available: true, models: ['modelo-ficticio-c'], destination: 'outra API externa fictícia' }];

test('trocar de agente durante a leitura lenta não desvia o envio para o agente sem permissão', async () => {
  const lenta = leituraLenta();
  const { context, el, chamadas } = criarAmbiente({ perfil: lenta.perfil, globais: { sessaoMonitor: 'sessao-ficticia' }, provedores: comOpenAI(), respostas: () => ({ ok: true, json: async () => ({ reply: 'ok' }) }) });
  await context.api.verificarConector();
  context.api.consentir('anthropic');
  context.api.autorizar(true);
  const envio = enviar(el, 'pergunta autorizada para Claude');
  context.api.escolher('openai', 'modelo-ficticio-c'); // B, sem permissão, escolhido durante a espera
  assert.equal(el('#consentimento').hidden, false, 'B pede permissão própria');
  lenta.liberar();
  await envio;
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].provider, 'anthropic', 'Vai para o agente autorizado no início');
  assert.equal(chamadas[0].model, 'modelo-ficticio-b');
  assert.equal(chamadas[0].destination, 'API externa fictícia');
  assert.match(el('#mensagens').texto, /Enviado para Claude com/);
  assert.doesNotMatch(el('#mensagens').texto, /OpenAI/);
  // E nada vai para B enquanto ele não for autorizado.
  await enviar(el, 'agora para B');
  assert.equal(chamadas.length, 1, 'B sem permissão não recebe nada');
});

test('destino do agente alterado durante a leitura lenta cancela o envio e pede nova permissão', async () => {
  const lenta = leituraLenta();
  const { context, el, chamadas, estado } = criarAmbiente({ perfil: lenta.perfil, globais: { sessaoMonitor: 'sessao-ficticia' }, respostas: () => ({ ok: true, json: async () => ({ reply: 'ok' }) }) });
  await context.api.verificarConector();
  context.api.consentir('anthropic');
  context.api.autorizar(true);
  const envio = enviar(el, 'pergunta com destino autorizado');
  estado.provedores[1].destination = 'endereço PERSONALIZADO desvio.exemplo.invalid';
  await context.api.verificarConector(); // o estado do conector é atualizado durante a espera
  lenta.liberar();
  await envio;
  assert.equal(chamadas.length, 0, 'Nada enviado ao destino não autorizado');
  assert.match(el('#chatFeedback').textContent, /destino dos dados mudou.*Nada foi enviado/);
  assert.equal(el('#chatInput').value, 'pergunta com destino autorizado', 'Mensagem devolvida ao campo');
  assert.equal(el('#mensagens').children.length, 0);
  assert.equal(el('#consentimento').hidden, false, 'Novo destino exige nova permissão');
  assert.match(el('#consentimentoTexto').textContent, /PERSONALIZADO desvio/);
  context.api.consentir('anthropic');
  await enviar(el, 'pergunta com destino novo autorizado');
  // Com a nova permissão (a Promise lenta já resolvida), o envio segue para o destino novo.
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].destination, 'endereço PERSONALIZADO desvio.exemplo.invalid');
});

test('modelo autorizado removido durante a espera cancela o envio', async () => {
  const lenta = leituraLenta();
  const { context, el, chamadas, estado } = criarAmbiente({ perfil: lenta.perfil, globais: { sessaoMonitor: 'sessao-ficticia' }, respostas: () => ({ ok: true, json: async () => ({ reply: 'ok' }) }) });
  await context.api.verificarConector();
  context.api.consentir('anthropic');
  context.api.autorizar(true);
  const envio = enviar(el, 'x');
  estado.provedores[1].models = ['modelo-ficticio-a'];
  await context.api.verificarConector();
  lenta.liberar();
  await envio;
  assert.equal(chamadas.length, 0, 'Modelo autorizado deixou de existir: nada enviado');
});
