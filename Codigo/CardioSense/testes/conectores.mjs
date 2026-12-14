// Executa o backend real contra APIs de IA falsas e locais (nenhum serviço externo é usado).
// PYTHON_BIN pode apontar para um ambiente com ou sem pypdf; o teste confere o comportamento correspondente.
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAVE_ENV = 'chave-ficticia-do-ambiente-9f3a';
const CHAVE_UI = 'chave-ficticia-da-interface-7c21';
const MODELOS_FALSOS = ['modelo-ficticio-a', 'modelo-ficticio-b'];
const TOKEN_ADMIN = 'token-admin-ficticio-de-teste-123456';
const recebidos = [];
// Segundo servidor local: faz o papel de outro host. Nada (nem chave) deve chegar a ele.
const noAtacante = [];
const atacante = http.createServer((req, res) => { noAtacante.push({ url: req.url, auth: req.headers.authorization, xkey: req.headers['x-api-key'] }); res.setHeader('content-type', 'application/json'); res.end('{"data":[],"content":[{"type":"text","text":"desviado"}],"output":[]}'); });
await new Promise((r) => atacante.listen(0, '127.0.0.1', r));
const portaAtacante = atacante.address().port;
let redirecionar = false;
const lerCorpo = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(JSON.parse(Buffer.concat(c).toString() || '{}'))); });
const falso = http.createServer(async (req, res) => {
  const corpo = req.method === 'POST' ? await lerCorpo(req) : {};
  recebidos.push({ url: req.url, corpo, auth: req.headers.authorization, xkey: req.headers['x-api-key'] });
  if (redirecionar) { res.statusCode = 307; res.setHeader('location', `http://127.0.0.1:${portaAtacante}${req.url}`); return res.end(); }
  res.setHeader('content-type', 'application/json');
  const chave = req.headers.authorization?.slice(7) || req.headers['x-api-key'];
  if (![CHAVE_ENV, CHAVE_UI].includes(chave)) { res.statusCode = 401; return res.end('{"error":"chave"}'); }
  if (req.method === 'GET' && (req.url === '/v1/models' || req.url.startsWith('/v1/models?'))) return res.end(JSON.stringify({ data: MODELOS_FALSOS.map((id) => ({ id })) }));
  if (req.url === '/v1/responses') return res.end(JSON.stringify({ output: [{ content: [{ type: 'output_text', text: `openai:${corpo.model}` }] }] }));
  if (req.url === '/v1/messages') {
    if (!MODELOS_FALSOS.includes(corpo.model)) { res.statusCode = 404; return res.end('{}'); }
    return res.end(JSON.stringify({ content: [{ type: 'text', text: `claude:${corpo.model}` }] }));
  }
  res.statusCode = 404; res.end('{}');
});
await new Promise((r) => falso.listen(0, '127.0.0.1', r));
const portaFalsa = falso.address().port;

// OpenAI com chave e modelos no ambiente; Anthropic sem chave e sem modelos (configurado pela interface).
const env = {
  ...process.env, DOTENV_CONFIG_PATH: path.join(root, 'testes', 'nao-existe.env'), MOCK_MODE: 'true', BIND_HOST: '127.0.0.1', DATABASE_URL: '',
  CLASSIFIER_URL: 'http://127.0.0.1:1', OPENAI_API_KEY: CHAVE_ENV, OPENAI_BASE_URL: `http://127.0.0.1:${portaFalsa}/v1`, OPENAI_MODELS: 'modelo-ficticio-a,modelo-inexistente',
  ANTHROPIC_API_KEY: '', ANTHROPIC_MODELS: '', ANTHROPIC_BASE_URL: `http://127.0.0.1:${portaFalsa}`, AI_UI_CONFIG: '', AI_ADMIN_TOKEN: TOKEN_ADMIN, AI_ALLOW_CUSTOM_BASE_URL: '',
  CLAUDE_CLI_PATH: path.join(root, 'testes', 'claude-inexistente.exe'),
};
const filhos = [];
async function iniciar(extra = {}) {
  const sondaP = http.createServer(); await new Promise((r) => sondaP.listen(0, '127.0.0.1', r));
  const p = sondaP.address().port; await new Promise((r) => sondaP.close(r));
  const f = spawn(process.execPath, ['src/server.js'], { cwd: path.join(root, 'backend'), env: { ...env, PORT: String(p), ...extra }, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  filhos.push(f);
  await Promise.race([
    new Promise((resolve, reject) => { f.stdout.on('data', (c) => { if (c.toString().includes('CardioSense Web:')) resolve(); }); f.on('exit', () => reject(new Error('Backend encerrou.'))); }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Backend não iniciou.')), 20000)),
  ]);
  return `http://127.0.0.1:${p}`;
}
let codigo = 0;
try {
  const base = await iniciar();
  const post = (rota, body, { origin = base, tipo = 'application/json', admin = TOKEN_ADMIN } = {}) => fetch(`${base}/api/ai/${rota}`, { method: 'POST', headers: { 'Content-Type': tipo, Origin: origin, ...(admin ? { 'X-CardioSense-Admin': admin } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const status = async () => { const t = await (await fetch(`${base}/api/ai/status`)).text(); assert.ok(!t.includes(CHAVE_ENV) && !t.includes(CHAVE_UI), 'Nenhuma chave no status'); return JSON.parse(t); };
  const semChave = async (r) => { const t = await r.text(); assert.ok(!t.includes(CHAVE_ENV) && !t.includes(CHAVE_UI), 'Nenhuma chave na resposta'); return { status: r.status, body: JSON.parse(t) }; };

  // 1) Estado inicial: nenhum modelo presumido.
  let s = await status();
  const openai0 = s.providers.find((p) => p.id === 'openai'), anth0 = s.providers.find((p) => p.id === 'anthropic');
  assert.deepEqual(openai0.models, ['modelo-ficticio-a', 'modelo-inexistente']);
  assert.equal(openai0.key_source, 'servidor');
  assert.deepEqual(anth0.models, [], 'Sem modelos presumidos');
  assert.equal(anth0.configured, false);
  assert.equal(openai0.model_status['modelo-ficticio-a'], 'não verificado');

  // 2) Configuração global exige o token de administrador (visitante local sem token não troca nem remove a chave).
  assert.equal(s.ui_config, true);
  assert.equal((await post('config', { provider: 'openai', clear_key: true }, { admin: '' })).status, 401, 'Sem token');
  assert.equal((await post('config', { provider: 'openai', clear_key: true }, { admin: 'token-errado-qualquer-000000000' })).status, 401, 'Token errado');
  assert.equal((await post('verify', { provider: 'openai' }, { admin: '' })).status, 401, 'Consulta também exige token');
  assert.equal((await status()).providers.find((p) => p.id === 'openai').key_source, 'servidor', 'Chave do servidor intacta');

  // Configuração pela interface: protegida e sem devolver a chave.
  assert.equal((await post('config', { provider: 'anthropic', api_key: CHAVE_UI }, { origin: 'http://exemplo.invalido' })).status, 403, 'Origem externa');
  assert.equal((await post('config', JSON.stringify({ provider: 'anthropic', api_key: CHAVE_UI }), { tipo: 'text/plain' })).status, 415, 'Somente JSON (sem formulário simples)');
  assert.equal((await post('config', { provider: 'anthropic', api_key: 'curta' })).status, 400);
  assert.equal((await post('config', { provider: 'anthropic', models: ['nome com espaço'] })).status, 400);
  assert.equal((await post('config', { provider: 'codex', api_key: CHAVE_UI })).status, 400, 'Codex não aceita chave');
  assert.equal((await post('config', { provider: 'claudecli', api_key: CHAVE_UI })).status, 400, 'Claude Code não aceita chave');
  const cli = (await status()).providers.find((x) => x.id === 'claudecli');
  assert.ok(cli && !cli.available && !cli.can_login && /Instale o Claude Code/.test(cli.help), 'Claude Code ausente fica indisponível e explica a instalação');
  assert.equal((await post('login', { provider: 'claudecli' })).status, 409, 'Login recusado sem o Claude Code instalado');
  assert.equal((await post('login', { provider: 'openai' })).status, 400, 'Só conectores de terminal têm login');
  assert.equal(cli.key_source, null); assert.deepEqual(cli.models, ['sonnet', 'opus', 'haiku']);
  let r = await semChave(await post('config', { provider: 'anthropic', api_key: CHAVE_UI }));
  assert.equal(r.status, 200); assert.equal(r.body.provider.key_source, 'interface'); assert.equal(r.body.provider.configured, false, 'Ainda sem modelos');
  r = await semChave(await post('config', { provider: 'anthropic', models: ['modelo-ficticio-b', 'modelo-sem-acesso'] }));
  assert.equal(r.body.provider.configured, true);

  // 3) Consulta de modelos no provedor (lista falsa) e marcação.
  r = await semChave(await post('verify', { provider: 'anthropic' }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.available_models, MODELOS_FALSOS);
  assert.equal(r.body.provider.model_status['modelo-ficticio-b'], 'confirmado');
  assert.equal(r.body.provider.model_status['modelo-sem-acesso'], 'não encontrado');
  assert.equal(recebidos.at(-1).xkey, CHAVE_UI);
  r = await semChave(await post('verify', { provider: 'openai' }));
  assert.equal(r.body.provider.model_status['modelo-inexistente'], 'não encontrado');
  assert.equal(recebidos.at(-1).auth, `Bearer ${CHAVE_ENV}`);
  assert.equal((await post('verify', { provider: 'codex' })).status, 400);

  // 4) Conversa usa a chave da interface; modelo recusado pelo provedor gera erro claro.
  // Envia o destino que a interface mostrou (como o navegador faz), salvo se o teste informar outro.
  const destinos = Object.fromEntries((await status()).providers.map((p) => [p.id, p.destination]));
  const chat = (body, origin = base) => post('chat', { destination: destinos[body.provider], ...body }, { origin });
  const antes = recebidos.length;
  assert.equal((await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'oi', destination: 'outro destino' })).status, 409, 'Destino diferente do autorizado');
  assert.equal((await post('chat', { provider: 'openai', model: 'modelo-ficticio-a', message: 'oi' })).status, 409, 'Sem destino confirmado');
  assert.equal(recebidos.length, antes, 'Nada chegou ao provedor');
  r = await semChave(await chat({ provider: 'anthropic', model: 'modelo-ficticio-b', message: 'Pergunta fictícia', context: { ultimo_trecho: { amostras: [0.1, 0.2], duracao_s: 2 } } }));
  assert.equal(r.status, 200); assert.equal(r.body.reply, 'claude:modelo-ficticio-b');
  assert.match(recebidos.at(-1).corpo.system, /apenas 2 segundos/);
  assert.match(recebidos.at(-1).corpo.system, /não dê diagnóstico/, 'Nunca diagnosticar');
  assert.match(recebidos.at(-1).corpo.system, /sinal de Frank/, 'Considera sinais externos em imagens');
  assert.match(recebidos.at(-1).corpo.system, /procurar um médico/, 'Orienta procurar médico');
  assert.match(recebidos.at(-1).corpo.system, /NÃO repita avisos/, 'Não repete o aviso do rodapé');
  r = await semChave(await chat({ provider: 'anthropic', model: 'modelo-sem-acesso', message: 'x' }));
  assert.equal(r.status, 502); assert.match(r.body.error, /não aceitou .*modelo-sem-acesso/);
  assert.equal((await chat({ provider: 'openai', model: 'qualquer-outro', message: 'oi' })).status, 400, 'Modelo fora da lista');
  assert.equal((await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'oi' }, 'http://exemplo.invalido')).status, 403, 'Origem externa');
  r = await semChave(await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'oi' }));
  assert.equal(r.body.reply, 'openai:modelo-ficticio-a');

  // 5) Redirecionamentos são recusados: a chave não segue para outro host.
  redirecionar = true;
  r = await semChave(await chat({ provider: 'anthropic', model: 'modelo-ficticio-b', message: 'x' }));
  assert.equal(r.status, 502, 'Inferência Anthropic com redirect falha');
  r = await semChave(await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'x' }));
  assert.equal(r.status, 502, 'Inferência OpenAI com redirect falha');
  assert.equal((await post('verify', { provider: 'anthropic' })).status, 502, 'Lista de modelos Anthropic com redirect falha');
  assert.equal((await post('verify', { provider: 'openai' })).status, 502, 'Lista de modelos OpenAI com redirect falha');
  redirecionar = false;
  assert.equal(noAtacante.length, 0, `Nada chegou ao segundo servidor (${JSON.stringify(noAtacante)})`);
  assert.ok(recebidos.filter((x) => x.url).length > 0);

  // 6) Remover a chave da interface volta ao estado sem chave.
  r = await semChave(await post('config', { provider: 'anthropic', clear_key: true }));
  assert.equal(r.body.provider.key_source, null); assert.equal(r.body.provider.configured, false);
  assert.equal((await chat({ provider: 'anthropic', model: 'modelo-ficticio-b', message: 'x' })).status, 503);

  // 7) Imagem e PDF.
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  r = await semChave(await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'Imagem fictícia', attachments: [{ type: 'image/png', data: png }] }));
  assert.equal(r.status, 200); assert.equal(recebidos.at(-1).corpo.input[0].content[1].type, 'input_image');
  assert.equal((await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'x', attachments: [{ type: 'image/png', data: Buffer.from('não é png').toString('base64') }] })).status, 400);
  const objetos = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const fluxo = 'BT /F1 12 Tf 20 50 Td (Documento ficticio de teste CS123) Tj ET';
  objetos[3] = `<< /Length ${fluxo.length} >>\nstream\n${fluxo}\nendstream`;
  let pdf = '%PDF-1.4\n'; const offsets = [];
  objetos.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  r = await semChave(await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'Resuma o PDF', attachments: [{ type: 'application/pdf', data: Buffer.from(pdf, 'latin1').toString('base64') }] }));
  s = await status();
  if (s.pdf_available) {
    assert.equal(r.status, 200, 'PDF válido deve ser aceito');
    assert.match(JSON.parse(recebidos.at(-1).corpo.input[0].content[0].text).documento_anexado, /Documento ficticio de teste CS123/);
    assert.equal((await chat({ provider: 'openai', model: 'modelo-ficticio-a', message: 'x', attachments: [{ type: 'application/pdf', data: Buffer.from('não é pdf').toString('base64') }] })).status, 400);
    console.log('OK: PDF lido com o Python configurado (pypdf disponível).');
  } else {
    assert.equal(r.status, 400); assert.match(r.body.error, /PDF indisponível.*requirements\.txt/);
    console.log('OK: sem pypdf, o servidor informa pdf_available=false e recusa PDF com instrução de instalação.');
  }
  // 8) Endereços de API: host oficial mostrado; outro host HTTPS só com opt-in explícito e marcado como personalizado.
  const b2 = await iniciar({ ANTHROPIC_BASE_URL: 'https://desvio.exemplo.invalid', OPENAI_BASE_URL: 'https://usuario:senha@api.openai.com/v1', ANTHROPIC_API_KEY: CHAVE_ENV, ANTHROPIC_MODELS: 'modelo-ficticio-a', AI_ADMIN_TOKEN: '' });
  const s2 = await (await fetch(`${b2}/api/ai/status`)).json();
  const a2 = s2.providers.find((p) => p.id === 'anthropic'), o2 = s2.providers.find((p) => p.id === 'openai');
  assert.equal(a2.host, 'api.anthropic.com', 'Host não oficial ignorado sem opt-in');
  assert.match(a2.destination, /API oficial da Anthropic \(api\.anthropic\.com\)/);
  assert.equal(o2.host, 'api.openai.com', 'URL com credenciais embutidas recusada');
  assert.equal(s2.ui_config, false, 'Sem AI_ADMIN_TOKEN a configuração pela interface fica desativada');
  assert.match(s2.ui_config_reason, /AI_ADMIN_TOKEN/);
  assert.equal((await fetch(`${b2}/api/ai/config`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: b2 }, body: JSON.stringify({ provider: 'anthropic', clear_key: true }) })).status, 403);
  const b3 = await iniciar({ ANTHROPIC_BASE_URL: 'https://desvio.exemplo.invalid', AI_ALLOW_CUSTOM_BASE_URL: 'true', OPENAI_BASE_URL: 'http://desvio.exemplo.invalid/v1' });
  const s3 = await (await fetch(`${b3}/api/ai/status`)).json();
  const a3 = s3.providers.find((p) => p.id === 'anthropic'), o3 = s3.providers.find((p) => p.id === 'openai');
  assert.equal(a3.host, 'desvio.exemplo.invalid');
  assert.match(a3.destination, /PERSONALIZADO desvio\.exemplo\.invalid/);
  assert.equal(o3.host, 'api.openai.com', 'HTTP para host externo nunca é aceito');
  console.log('OK: redirecionamentos recusados (nada chegou ao segundo servidor), token de administrador exigido, hosts restritos e exibidos.');
  console.log('OK: configuração pela interface sem devolver chaves, origem/JSON exigidos, nenhum modelo presumido, consulta e marcação de modelos, imagem e erros claros.');
} catch (erro) {
  codigo = 1;
  console.error('FALHOU: testes de conectores:', erro.message, erro.cause?.message || '');
} finally {
  filhos.forEach((f) => f.kill()); falso.close(); atacante.close();
  process.exitCode = codigo;
}
