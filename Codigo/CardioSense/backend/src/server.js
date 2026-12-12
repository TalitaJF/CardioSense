import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mqtt from 'mqtt';
import { WebSocketServer, WebSocket } from 'ws';
import { InfluxDB, Point } from '@influxdata/influxdb-client';
import { installProfiles } from './profiles.js';

const mockMode = process.env.MOCK_MODE === 'true';
const required = mockMode ? [] : ['MQTT_HOST', 'MQTT_USER', 'MQTT_PASSWORD'];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  throw new Error(`Variaveis MQTT ausentes: ${missing.join(', ')}`);
}

const port = Number(process.env.PORT || 3000);
const mqttPort = Number(process.env.MQTT_PORT || 8883);
const mqttTopic = process.env.MQTT_TOPIC || 'cardiosense/v1/devices/+/ecg';
const classifierUrl = process.env.CLASSIFIER_URL || 'http://127.0.0.1:8000';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json({ limit: '32kb' }));
installProfiles(app);
app.use(express.static(path.join(__dirname, '..', 'public')));

// A chave fica exclusivamente no servidor. Sem autenticação de usuários, o chat
// fica restrito ao próprio computador para não expor a chave ou gerar custos na rede.
function isLocalRequest(request) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
}

const codexExecutable = process.platform === 'win32' ? 'codex.exe' : 'codex';
const codexFound = !spawnSync(codexExecutable, ['--version'], { windowsHide: true, stdio: 'ignore' }).error;
let codexBusy = false;
app.get('/api/ai/status', (request, response) => {
  response.json({ configured: codexFound, available: isLocalRequest(request) && codexFound, local_only: true });
});

app.post('/api/ai/chat', async (request, response) => {
  if (!isLocalRequest(request)) return response.status(403).json({ error: 'O chat está disponível apenas no computador servidor.' });
  const origin = request.get('origin');
  const host = request.get('host') || '';
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) || origin !== `${request.protocol}://${host}`) return response.status(403).json({ error: 'Origem não autorizada.' });
  if (!codexFound) return response.status(503).json({ error: 'Codex não encontrado neste computador. Instale-o e reinicie o servidor.' });
  const message = request.body?.message;
  if (typeof message !== 'string' || !message.trim() || message.length > 4000) return response.status(400).json({ error: 'Digite uma mensagem de até 4000 caracteres.' });
  if (codexBusy) return response.status(429).json({ error: 'Aguarde a resposta em andamento antes de enviar outra mensagem.' });
  codexBusy = true;
  try {
    const history = Array.isArray(request.body?.history) ? request.body.history.slice(-8).filter((item) => ['user', 'assistant'].includes(item?.role) && typeof item.text === 'string' && item.text.length <= 4000) : [];
    const directory = await mkdtemp(path.join(os.tmpdir(), 'cardiosense-chat-'));
    let text;
    try {
      text = await new Promise((resolve, reject) => {
        const child = spawn(codexExecutable, ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '--sandbox', 'read-only', '--json', '-'], { cwd: directory, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
        let output = '';
        const timer = setTimeout(() => { child.kill(); reject(new Error('Tempo esgotado')); }, 120000);
        const abortOnDisconnect = () => { if (!response.writableEnded) child.kill(); };
        response.once('close', abortOnDisconnect);
        child.stdout.on('data', (chunk) => { output += chunk.toString(); if (output.length > 1000000) child.kill(); });
        child.on('error', (error) => { clearTimeout(timer); response.off('close', abortOnDisconnect); reject(error); });
        child.on('close', (code) => {
          clearTimeout(timer);
          response.off('close', abortOnDisconnect);
          if (code !== 0) return reject(new Error('Codex não concluiu'));
          const messages = output.split('\n').flatMap((line) => { try { const event = JSON.parse(line); return event.type === 'item.completed' && event.item?.type === 'agent_message' ? [event.item.text] : []; } catch { return []; } });
          resolve(messages.at(-1));
        });
        child.stdin.on('error', () => {});
        child.stdin.end('Você é um assistente educacional do CardioSense. Responda em português. Não use ferramentas, shell, rede ou arquivos; responda somente com base nos dados fornecidos. Não diagnostique nem confirme ou descarte doenças. Oriente procurar atendimento profissional quando apropriado. Você não tem acesso automático a perfil, ECG ou histórico.\n' + JSON.stringify({ historico: history, mensagem: message.trim() }));
      });
    } finally { await rm(directory, { recursive: true, force: true }); }
    if (!text) return response.status(502).json({ error: 'O serviço de IA não retornou uma resposta de texto.' });
    response.json({ reply: text });
  } catch (error) {
    console.error('Falha no conector de IA:', error.message);
    response.status(502).json({ error: 'O Codex não respondeu. Verifique a autenticação e tente novamente.' });
  } finally { codexBusy = false; }
});

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: '/live',
  verifyClient(info, done) {
    const request = info.req;
    const host = request.headers.host || '';
    const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
    const scheme = request.socket.encrypted ? 'https' : 'http';
    const sameOrigin = request.headers.origin === `${scheme}://${host}`;
    const allowed = sameOrigin && (mockMode || (localHost && isLocalRequest(request)));
    done(allowed, allowed ? 200 : 403, allowed ? 'OK' : 'Forbidden');
  },
});

const state = {
  mqttConnected: false,
  lastPacketAt: null,
  packetsReceived: 0,
  invalidPackets: 0,
  lastSequenceByDevice: new Map(),
  sampleBuffers: new Map(),
  classifierBusy: new Set(),
  lastClassificationAt: new Map(),
  latestClassification: null,
  classificationErrors: 0,
  bufferGeneration: new Map(),
  ledUntil: new Map(),
  influxWritesOk: 0,
  influxWriteErrors: 0,
  influxLastWriteAt: null,
};

const influxEnabled = Boolean(
  (!mockMode || process.env.INFLUX_ALLOW_SIMULATED === 'true') &&
  process.env.INFLUX_URL &&
  process.env.INFLUX_TOKEN &&
  process.env.INFLUX_ORG &&
  process.env.INFLUX_BUCKET
);

const writeApi = influxEnabled
  ? new InfluxDB({
      url: process.env.INFLUX_URL,
      token: process.env.INFLUX_TOKEN,
    }).getWriteApi(process.env.INFLUX_ORG, process.env.INFLUX_BUCKET, 'ms', {
      // Cinco segundos de amostras sao aproximadamente 1250 pontos por dispositivo.
      // O limite evita crescimento ilimitado, podendo antecipar o envio com muitos dispositivos.
      batchSize: 10000,
      flushInterval: 5000,
      writeSuccess() { state.influxWritesOk += 1; state.influxLastWriteAt = new Date().toISOString(); },
      writeFailed(error) { state.influxWriteErrors += 1; console.error(`Falha de escrita no InfluxDB (HTTP ${error.statusCode || 'indisponivel'}).`); },
    })
  : null;

function isValidPacket(packet) {
  return (
    packet &&
    packet.v === 1 &&
    typeof packet.device_id === 'string' &&
    Number.isInteger(packet.seq) &&
    Number.isFinite(packet.t0_ms) &&
    Number.isFinite(packet.fs_hz) &&
    packet.fs_hz >= 100 &&
    packet.fs_hz <= 1000 &&
    Array.isArray(packet.samples) &&
    packet.samples.length > 0 &&
    packet.samples.length <= 500 &&
    packet.samples.every((sample) => Number.isInteger(sample) && sample >= 0 && sample <= 4095)
  );
}

function broadcast(packet) {
  const message = JSON.stringify(packet);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(message);
  }
}

function persist(packet) {
  if (!writeApi) return;
  const intervalMs = 1000 / packet.fs_hz;
  packet.samples.forEach((sample, index) => {
    const point = new Point('ecg')
      .tag('device_id', packet.device_id)
      .booleanField('synthetic', Boolean(packet.synthetic))
      .booleanField('lo_plus', Boolean(packet.lo_plus))
      .booleanField('lo_minus', Boolean(packet.lo_minus))
      .intField('adc', sample)
      .timestamp(new Date(packet.t0_ms + index * intervalMs));
    writeApi.writePoint(point);
  });
}

function persistClassification(deviceId, classification) {
  if (!writeApi) return;
  const point = new Point('ecg_classification')
    .tag('device_id', deviceId)
    .tag('label', classification.label)
    .tag('model', classification.model)
    .intField('class_id', classification.class_id)
    .floatField('confidence', classification.confidence)
    .floatField('distance_normal', classification.nearest_distances.normal)
    .floatField('distance_abnormal', classification.nearest_distances.abnormal)
    .timestamp(new Date());
  writeApi.writePoint(point);
}

async function classifyWindow(packet) {
  const id = packet.device_id;
  // O AD8232 e o modelo nao foram validados para pessoas. Habilitar somente
  // quando a entrada fisica estiver conectada a um simulador de ECG.
  if (!packet.synthetic && process.env.CLASSIFY_SENSOR_SIMULATOR !== 'true') {
    state.sampleBuffers.delete(id);
    return;
  }
  // Resultado experimental: o modelo nao foi validado em janelas continuas do AD8232.
  if (packet.packet_gap || packet.lo_plus || packet.lo_minus || packet.fs_hz !== 250) {
    state.sampleBuffers.delete(id);
    state.bufferGeneration.set(id, (state.bufferGeneration.get(id) || 0) + 1);
    if (state.latestClassification?.device_id === id) state.latestClassification = null;
    return;
  }
  // Aguarda o LED apagar antes de coletar uma nova janela de medição.
  if (Date.now() < (state.ledUntil.get(id) || 0)) {
    state.sampleBuffers.delete(id);
    return;
  }
  const previous = state.sampleBuffers.get(id) || [];
  previous.push(...packet.samples);
  if (previous.length > 500) previous.splice(0, previous.length - 500);
  state.sampleBuffers.set(id, previous);

  const lastRun = state.lastClassificationAt.get(id) || 0;
  if (previous.length < 500 || Date.now() - lastRun < 1000 || state.classifierBusy.has(id)) return;
  state.classifierBusy.add(id);
  const generation = state.bufferGeneration.get(id) || 0;
  state.lastClassificationAt.set(id, Date.now());
  try {
    const response = await fetch(`${classifierUrl}/classify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fs_hz: packet.fs_hz, samples: previous.slice(-500) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    if ((state.bufferGeneration.get(id) || 0) !== generation) return;
    const event = {
      type: 'classification',
      device_id: id,
      classified_at: new Date().toISOString(),
      synthetic: Boolean(packet.synthetic),
      ...result,
    };
    state.latestClassification = event;
    broadcast(event);
    persistClassification(id, event);
    // Nunca enviar ao dispositivo resultados de fontes sintéticas ou rótulos desconhecidos.
    if (!packet.synthetic && process.env.CLASSIFY_SENSOR_SIMULATOR === 'true' && !mockMode && mqttClient?.connected && /^[a-zA-Z0-9_-]+$/.test(id) && ['normal', 'anormal'].includes(result.label)) {
      mqttClient.publish(`cardiosense/v1/devices/${id}/classification`, `${result.label}:${Date.now()}`, { qos: 0, retain: false });
      state.ledUntil.set(id, Date.now() + 6000);
      state.sampleBuffers.delete(id);
    }
  } catch (error) {
    state.classificationErrors += 1;
    console.error('Falha na classificacao:', error.message);
  } finally {
    state.classifierBusy.delete(id);
  }
}

function processPacket(packet) {
  try {
    if (!isValidPacket(packet)) throw new Error('schema invalido');

    const previous = state.lastSequenceByDevice.get(packet.device_id);
    packet.packet_gap = previous !== undefined && packet.seq !== previous + 1;
    state.lastSequenceByDevice.set(packet.device_id, packet.seq);

    state.lastPacketAt = new Date().toISOString();
    state.packetsReceived += 1;
    broadcast(packet);
    persist(packet);
    void classifyWindow(packet);
  } catch (error) {
    state.invalidPackets += 1;
    console.error('Pacote ECG descartado:', error.message);
  }
}

let mqttClient = null;
let mockTimer = null;

if (!mockMode) {
  mqttClient = mqtt.connect({
    protocol: 'mqtts',
    host: process.env.MQTT_HOST,
    port: mqttPort,
    username: process.env.MQTT_USER,
    password: process.env.MQTT_PASSWORD,
    clientId: `cardiosense-backend-${crypto.randomUUID()}`,
    rejectUnauthorized: true,
    reconnectPeriod: 2000,
    clean: true,
  });

  mqttClient.on('connect', () => {
    state.mqttConnected = true;
    mqttClient.subscribe(mqttTopic, { qos: 0 }, (error) => {
      if (error) console.error('Falha ao assinar MQTT:', error.message);
    });
  });
  mqttClient.on('reconnect', () => { state.mqttConnected = false; });
  mqttClient.on('close', () => { state.mqttConnected = false; });
  mqttClient.on('error', (error) => console.error('Erro MQTT:', error.message));
  mqttClient.on('message', (_topic, buffer) => {
    try { processPacket(JSON.parse(buffer.toString('utf8'))); }
    catch { state.invalidPackets += 1; }
  });
} else {
  state.mqttConnected = true;
  let mockSequence = 0;
  mockTimer = setInterval(() => {
    const fs = 250;
    const t0 = Date.now();
    const samples = Array.from({ length: 50 }, (_, index) => {
      const phase = ((t0 + index * 4) % 1000) / 1000;
      const gaussian = (center, width, amplitude) => amplitude * Math.exp(-0.5 * ((phase - center) / width) ** 2);
      return Math.round(2048 + gaussian(.18, .025, 100) + gaussian(.37, .01, -180) + gaussian(.40, .008, 1050) + gaussian(.43, .012, -320) + gaussian(.68, .055, 260));
    });
    processPacket({ v: 1, device_id: 'cardiosense-mock', seq: mockSequence++, t0_ms: t0, fs_hz: fs, synthetic: true, lo_plus: false, lo_minus: false, samples });
  }, 200);
}

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    mqtt_connected: state.mqttConnected,
    mock_mode: mockMode,
    influx_enabled: influxEnabled,
    influx_writes_ok: state.influxWritesOk,
    influx_write_errors: state.influxWriteErrors,
    influx_last_write_at: state.influxLastWriteAt,
    last_packet_at: state.lastPacketAt,
    packets_received: state.packetsReceived,
    invalid_packets: state.invalidPackets,
    classifier_url: classifierUrl,
    latest_classification: state.latestClassification,
    classification_errors: state.classificationErrors,
  });
});

app.get('/api/classification/latest', (_request, response) => {
  response.json(state.latestClassification || { status: 'waiting' });
});

app.get('/api/config', (_request, response) => {
  response.json({ paper_speed_mm_s: 25, expected_sample_rate_hz: 250 });
});

// Sem autenticação de rede, proteger por padrão medições e perfis no próprio computador.
const bindHost = process.env.BIND_HOST || (mockMode ? '0.0.0.0' : '127.0.0.1');
server.listen(port, bindHost, () => {
  console.log(`CardioSense Web: http://localhost:${port}`);
});

async function shutdown() {
  if (mockTimer) clearInterval(mockTimer);
  if (mqttClient) mqttClient.end(true);
  if (writeApi) await writeApi.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
