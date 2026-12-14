// Exercita apenas o banco descartável criado por executar.ps1.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireBackend = createRequire(path.join(root, 'backend', 'package.json'));
const express = requireBackend('express');
const { installProfiles } = await import('../backend/src/profiles.js');
const testUrl = process.env.CARDIOSENSE_TEST_DATABASE_URL;
if (!testUrl) throw new Error('Execute este teste por executar.ps1; nenhum banco existente será utilizado.');
const parsed = new URL(testUrl);
if (parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/cardiosense_test') throw new Error('Banco de teste inválido.');
process.env.DATABASE_URL = testUrl;
const app = express();
app.use(express.json());
installProfiles(app);
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
// `cookie` pode ser texto ou { cookie, conta }: a conta é a identidade que a aba espera.
async function post(route, body = {}, sessao = '', origin = base) {
  const { cookie = '', conta = '' } = typeof sessao === 'string' ? { cookie: sessao } : sessao;
  const res = await fetch(`${base}/api/profiles/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(conta ? { 'X-CardioSense-Profile': conta } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
let exitCode = 0;
try {
  const suffix = randomBytes(5).toString('hex');
  const a = `a_${suffix}`, b = `b_${suffix}`, password = 'senha-do-teste-123';
  assert.equal((await post('alerts/list')).status, 401, 'Acesso sem login');
  assert.equal((await post('register', { username: a, password, name: 'Teste A' })).status, 201);
  assert.equal((await post('register', { username: a, password, name: 'Teste A' })).status, 409, 'Usuário duplicado');
  assert.equal((await post('login', { username: a, password: 'senha-errada' })).status, 401);
  const loginA0 = await post('login', { username: a, password });
  assert.equal(loginA0.status, 200); assert.ok(loginA0.cookie); assert.match(loginA0.body.id, /^[0-9a-f-]{36}$/);
  assert.equal((await post('ecg/list', {}, loginA0.cookie)).status, 409, 'Sem conta esperada deve ser recusado');
  const loginA = { cookie: loginA0.cookie, conta: loginA0.body.id };
  const session = await post('sessions', {}, loginA);
  assert.equal(session.status, 201);
  assert.equal((await post('alerts', { sessionId: session.body.id, message: 'Alerta de teste' }, loginA)).status, 201);
  assert.equal((await post('alerts/list', {}, loginA)).body.alerts.length, 1);
  assert.equal((await post('register', { username: b, password, name: 'Teste B' })).status, 201);
  const loginB0 = await post('login', { username: b, password });
  assert.equal(loginB0.status, 200);
  const loginB = { cookie: loginB0.cookie, conta: loginB0.body.id };
  // Duas abas: a aba da conta A ainda espera A, mas o cookie compartilhado agora é de B.
  const abaAntigaComCookieDeB = { cookie: loginB.cookie, conta: loginA.conta };
  assert.equal((await post('ecg', { filename: 'atrasado.csv', label: 'normal', confidence: 0.5, samples: Array(500).fill(0.2) }, abaAntigaComCookieDeB)).status, 409, 'Resultado atrasado não pode ir para B');
  assert.equal((await post('ecg/list', {}, abaAntigaComCookieDeB)).status, 409, 'Aba antiga não lê histórico de B');
  assert.equal((await post('logout', {}, abaAntigaComCookieDeB)).status, 409, 'Aba antiga não encerra a sessão de B');
  assert.equal((await post('ecg/list', {}, loginB)).body.items.length, 0, 'Nada salvo em B');
  assert.equal((await post('ecg',{filename:'longo.csv',label:'normal',confidence:0.5,samples:Array(500).fill(0.1),total_seconds:1},loginA)).status,400,'Duração menor que a janela');
  assert.equal((await post('ecg',{filename:'teste.csv',label:'normal',confidence:0.67,samples:Array(500).fill(0.1),total_seconds:130},loginA)).status,201);
  const registros = (await post('ecg/list',{},loginA)).body.items;
  assert.equal(registros.length,1);
  assert.equal(registros[0].window_seconds,2,'Janela analisada registrada');
  assert.equal(registros[0].total_seconds,130,'Duração total registrada');
  assert.equal((await post('ecg/list',{},loginB)).body.items.length,0);
  const proprio = await post('ecg/get',{id:registros[0].id},loginA);
  assert.equal(proprio.status,200); assert.equal(proprio.body.item.samples.length,500,'Traçado de 2 s disponível para a dona');
  assert.equal((await post('ecg/get',{id:registros[0].id},loginB)).status,404,'Outra conta não lê o traçado');
  assert.equal((await post('ecg/get',{id:registros[0].id},abaAntigaComCookieDeB)).status,409,'Aba com conta trocada não lê');
  assert.equal((await post('ecg/get',{id:'nao-e-uuid'},loginA)).status,400);
  assert.equal((await post('ecg/delete',{id:registros[0].id},loginB)).status,404);
  assert.equal((await post('ecg/delete',{id:registros[0].id},loginA)).status,200);
  assert.equal((await post('ecg/list',{},loginA)).body.items.length,0);
  assert.equal((await post('alerts', { sessionId: session.body.id, message: 'Não autorizado' }, loginB)).status, 403);
  assert.equal((await post('alerts/list', {}, loginB)).body.alerts.length, 0, 'Isolamento entre usuários');
  assert.equal((await post('login', { username: a, password }, '', 'http://exemplo.invalido')).status, 403, 'Origem externa');
  assert.equal((await post('logout', {}, loginA)).status, 200);
  assert.equal((await post('alerts/list', {}, loginA)).status, 401, 'Cookie encerrado');
  for (let i = 0; i < 5; i++) assert.equal((await post('login', { username: a, password: 'senha-errada' })).status, 401, 'Tentativa incorreta');
  assert.equal((await post('login', { username: a, password })).status, 429, 'Limite de tentativas deve bloquear até senha correta');
  console.log('OK: cadastro, autenticação, isolamento, alertas, origem, saída e limite de tentativas.');
} catch (error) {
  exitCode = 1;
  console.error('FALHOU: testes de perfis:', error.message);
} finally {
  server.close();
  // O módulo possui pool PostgreSQL com temporizador; encerrar não pode mascarar falhas.
  process.exit(exitCode);
}
