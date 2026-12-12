// Executa o backend real em modo simulado contra um servidor Influx descartável.
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WebSocket = createRequire(path.join(root, 'backend', 'package.json'))('ws');
const portProbe = http.createServer();
await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
const appPort = portProbe.address().port;
await new Promise(resolve => portProbe.close(resolve));
let requests = 0, lines = 0;
const server = http.createServer((req, res) => {
  const chunks = []; req.on('data', chunk => { chunks.push(chunk); });
  req.on('end', () => {
    const payload = Buffer.concat(chunks);
    const body = (req.headers['content-encoding'] === 'gzip' ? gunzipSync(payload) : payload).toString('utf8');
    requests++; lines += body.trim().split('\n').length; res.writeHead(204); res.end();
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const env = { ...process.env, MOCK_MODE: 'true', PORT: String(appPort), BIND_HOST: '127.0.0.1', DATABASE_URL: '', INFLUX_ALLOW_SIMULATED: 'true', INFLUX_URL: `http://127.0.0.1:${server.address().port}`, INFLUX_TOKEN: 'somente-teste', INFLUX_ORG: 'teste', INFLUX_BUCKET: 'teste', CLASSIFIER_URL: 'http://127.0.0.1:1' };
const child = spawn(process.execPath, ['src/server.js'], { cwd: path.join(root, 'backend'), env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
try {
  await Promise.race([
    new Promise((resolve, reject) => { child.stdout.on('data', chunk => { if (chunk.toString().includes('CardioSense Web:')) resolve(); }); child.on('error', reject); child.on('exit', () => reject(new Error('Backend encerrou antes de iniciar.'))); }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Backend não iniciou.')), 15000)),
  ]);
  const base = `127.0.0.1:${appPort}`;
  const open = new WebSocket(`ws://${base}/live`, { origin: `http://${base}` });
  await new Promise((resolve, reject) => { open.once('message', resolve); open.once('error', reject); });
  open.close();
  const invalid = new WebSocket(`ws://${base}/live`, { origin: 'http://exemplo.invalido' });
  const rejection = await new Promise((resolve, reject) => {
    invalid.once('unexpected-response', (_request, response) => { response.resume(); resolve(response.statusCode); });
    invalid.once('open', () => { invalid.close(); reject(new Error('Origem externa aceita.')); });
    invalid.once('error', reject);
  });
  assert.equal(rejection, 403, 'WebSocket deve rejeitar origem externa');
  console.log('OK: WebSocket aceita origem local e bloqueia origem externa.');
  await new Promise(resolve => setTimeout(resolve, 2500));
  assert.equal(requests, 0, 'Não deveria enviar lote nos primeiros 2,5 segundos');
  await new Promise(resolve => setTimeout(resolve, 4000));
  assert.equal(requests, 1, 'Deveria enviar um lote após 5 segundos');
  assert.ok(lines >= 1000 && lines <= 1500, `Quantidade inesperada de pontos: ${lines}`);
  console.log(`OK: backend agrupou ${lines} amostras em um lote após aproximadamente 5 segundos.`);
} finally { child.kill(); server.close(); }
