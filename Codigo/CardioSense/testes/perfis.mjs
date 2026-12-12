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
async function post(route, body = {}, cookie = '', origin = base) {
  const res = await fetch(`${base}/api/profiles/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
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
  const loginA = await post('login', { username: a, password });
  assert.equal(loginA.status, 200); assert.ok(loginA.cookie);
  const session = await post('sessions', {}, loginA.cookie);
  assert.equal(session.status, 201);
  assert.equal((await post('alerts', { sessionId: session.body.id, message: 'Alerta de teste' }, loginA.cookie)).status, 201);
  assert.equal((await post('alerts/list', {}, loginA.cookie)).body.alerts.length, 1);
  assert.equal((await post('register', { username: b, password, name: 'Teste B' })).status, 201);
  const loginB = await post('login', { username: b, password });
  assert.equal(loginB.status, 200);
  assert.equal((await post('alerts', { sessionId: session.body.id, message: 'Não autorizado' }, loginB.cookie)).status, 403);
  assert.equal((await post('alerts/list', {}, loginB.cookie)).body.alerts.length, 0, 'Isolamento entre usuários');
  assert.equal((await post('login', { username: a, password }, '', 'http://exemplo.invalido')).status, 403, 'Origem externa');
  assert.equal((await post('logout', {}, loginA.cookie)).status, 200);
  assert.equal((await post('alerts/list', {}, loginA.cookie)).status, 401, 'Cookie encerrado');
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
