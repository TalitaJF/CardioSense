// Executar: node --test testes/chat_isolamento.test.cjs
// Simula duas pessoas usando a mesma aba e uma resposta que chega após a troca.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('trocar usuário limpa a conversa e ignora resposta atrasada', async () => {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      id, textContent: '', value: '', hidden: false, disabled: false, children: [], listeners: {},
      getContext() { return {}; },
      addEventListener(name, fn) { this.listeners[name] = fn; },
      append(child) { this.children.push(child); },
      replaceChildren() { this.children = []; },
    });
    return elements.get(id);
  }
  let resolveFirst;
  const calls = [];
  const fetch = async (url, options) => {
    if (url === '/api/ai/status') return { json: async () => ({ available: true }) };
    calls.push(JSON.parse(options.body));
    if (calls.length === 1) return new Promise((resolve) => { resolveFirst = resolve; });
    return { ok: true, json: async () => ({ reply: 'Resposta para a nova sessão' }) };
  };
  const file = fs.readFileSync(path.join(__dirname, '../backend/public/app.js'), 'utf8');
  const chatOnly = file.slice(0, file.indexOf('verificarConector();') + 'verificarConector();'.length);
  const context = vm.createContext({
    document: { querySelector: element, createElement: () => element(`created-${Math.random()}`) },
    fetch, AbortController,
  });
  vm.runInContext(`${chatOnly}\nglobalThis.resetChat = limparChat;`, context);
  await new Promise(setImmediate);
  element('#chatInput').value = 'mensagem da primeira pessoa';
  const first = element('#chatForm').listeners.submit({ preventDefault() {} });
  assert.equal(element('#mensagens').children.length, 1);
  context.resetChat();
  assert.equal(element('#mensagens').children.length, 0);
  resolveFirst({ ok: true, json: async () => ({ reply: 'resposta antiga' }) });
  await first;
  assert.equal(element('#mensagens').children.length, 0);
  element('#chatInput').value = 'mensagem da segunda pessoa';
  await element('#chatForm').listeners.submit({ preventDefault() {} });
  assert.deepEqual(calls[1].history, []);
  assert.deepEqual(element('#mensagens').children.map((item) => item.textContent), ['mensagem da segunda pessoa', 'Resposta para a nova sessão']);
});
