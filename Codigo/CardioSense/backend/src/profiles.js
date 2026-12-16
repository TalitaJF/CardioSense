// Perfis: API restrita ao próprio computador ou, com NETWORK_ACCESS=true, a HTTPS na rede privada.
import crypto from 'node:crypto';
import { ehLoopback, origemConfiavel, viaHttps } from './acesso.js';
import { promisify } from 'node:util';
import pg from 'pg';

const scrypt = promisify(crypto.scrypt);
const digest = (s) => crypto.createHash('sha256').update(s).digest('hex');
const cookie = (req) => (req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith('cs_session='))?.slice(11) || '';
const err = (res, code, message) => res.status(code).json({ error: message });
// Limite local de tentativas: não substitui segurança de uma implantação pública.
const loginFailures = new Map();
// Cookie de sessão: com HTTPS, também Secure (não trafega sem criptografia).
const cookieSessao = (req, valor, maxAge) => `cs_session=${valor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${viaHttps(req) ? '; Secure' : ''}`;

// Retorna { sessaoDe(req) } para o servidor conferir o login em rotas e no WebSocket.
export function installProfiles(app) {
  if (!process.env.DATABASE_URL) return { sessaoDe: async () => null };
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  db.on('error', () => console.error('Conexão PostgreSQL interrompida.'));
  const ready = db.query(`
    CREATE TABLE IF NOT EXISTS cs_profiles (
      id UUID PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
      password_salt TEXT NOT NULL, password_hash TEXT NOT NULL,
      age INTEGER CHECK (age BETWEEN 1 AND 120), sex TEXT, medical_history TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS cs_login_sessions (
      token_hash TEXT PRIMARY KEY, profile_id UUID NOT NULL REFERENCES cs_profiles(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL);
    CREATE TABLE IF NOT EXISTS cs_monitor_sessions (
      id UUID PRIMARY KEY, profile_id UUID NOT NULL REFERENCES cs_profiles(id) ON DELETE CASCADE,
      started_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS cs_alerts (
      id UUID PRIMARY KEY, session_id UUID NOT NULL REFERENCES cs_monitor_sessions(id) ON DELETE CASCADE,
      message TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS cs_ecg_history (
      id UUID PRIMARY KEY, profile_id UUID NOT NULL REFERENCES cs_profiles(id) ON DELETE CASCADE,
      filename TEXT NOT NULL, label TEXT NOT NULL, confidence REAL NOT NULL,
      samples JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    -- Cada análise usa só uma janela de 2 s; a duração total do arquivo é guardada para deixar isso claro.
    ALTER TABLE cs_ecg_history ADD COLUMN IF NOT EXISTS window_seconds REAL NOT NULL DEFAULT 2;
    ALTER TABLE cs_ecg_history ADD COLUMN IF NOT EXISTS total_seconds REAL;
  `).catch((e) => { console.error(`Não foi possível preparar as tabelas do PostgreSQL (${e.code || e.name}).`); return false; });
  const restricted = async (req, res, next) => {
    if (!origemConfiavel(req)) return err(res, 403, ehLoopback(req) ? 'Origem não autorizada.' : 'Acesso pela rede desativado ou sem HTTPS.');
    if ((await ready) === false) return err(res, 503, 'Banco de perfis indisponível.');
    next();
  };
  // Criar contas só no computador servidor: quem está só na mesma rede não consegue se cadastrar.
  const soNoComputador = (req, res, next) => ehLoopback(req) ? next() : err(res, 403, 'Crie a conta no computador que executa o CardioSense. Depois entre aqui com ela.');
  const sessaoDe = async (req) => {
    const value = cookie(req);
    if (!/^[a-f0-9]{64}$/.test(value) || (await ready) === false) return null;
    const result = await db.query('SELECT p.id FROM cs_login_sessions s JOIN cs_profiles p ON p.id=s.profile_id WHERE s.token_hash=$1 AND s.expires_at>now()', [digest(value)]);
    return result.rows[0] || null;
  };
  const authenticate = async (req, res, next) => {
    try {
      const value = cookie(req);
      if (!/^[a-f0-9]{64}$/.test(value)) return err(res, 401, 'Entre na sua conta.');
      const result = await db.query('SELECT p.id,p.username,p.display_name,p.age,p.sex,p.medical_history FROM cs_login_sessions s JOIN cs_profiles p ON p.id=s.profile_id WHERE s.token_hash=$1 AND s.expires_at>now()', [digest(value)]);
      if (!result.rows[0]) return err(res, 401, 'Entre na sua conta.');
      req.profile = result.rows[0]; next();
    } catch { err(res, 503, 'Banco de perfis indisponível.'); }
  };
  // O cookie é compartilhado entre abas. A página informa a conta que espera (id recebido no
  // login); se outra aba trocou de conta, a operação é recusada em vez de usar a conta errada.
  const mesmaConta = (req, res, next) => {
    const esperado = req.get('x-cardiosense-profile') || '';
    if (esperado !== req.profile.id) return err(res, 409, 'A conta ativa mudou em outra aba. Entre novamente nesta aba.');
    next();
  };
  // Só aceite nomes curtos e dados limitados para evitar arquivos e cargas excessivas.
  app.post('/api/profiles/register', soNoComputador, restricted, async (req, res) => {
    const { username, password, name, age, sex, history } = req.body || {};
    if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,40}$/.test(username) || typeof password !== 'string' || password.length < 10 || password.length > 128 || typeof name !== 'string' || !name.trim() || name.length > 80 || (age && (!Number.isInteger(Number(age)) || Number(age)<1 || Number(age)>120)) || (sex && !['Feminino','Masculino','Outro','Prefiro não informar'].includes(sex)) || (history && (typeof history !== 'string' || history.length > 2000))) return err(res, 400, 'Confira os campos: usuário sem espaços e senha com 10 a 128 caracteres.');
    try {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = (await scrypt(password, salt, 64)).toString('hex');
      await db.query('INSERT INTO cs_profiles(id,username,display_name,password_salt,password_hash,age,sex,medical_history) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [crypto.randomUUID(),username.toLowerCase(),name.trim(),salt,hash,age ? Number(age) : null,sex || null,history || null]);
      res.status(201).json({ ok: true });
    } catch (e) { err(res, e.code === '23505' ? 409 : 503, e.code === '23505' ? 'Este usuário já existe.' : 'Não foi possível salvar o cadastro.'); }
  });
  app.post('/api/profiles/login', restricted, async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || username.length > 40 || typeof password !== 'string' || password.length > 128) return err(res, 400, 'Informe usuário e senha.');
    const key = req.socket.remoteAddress;
    const now = Date.now();
    const failures = (loginFailures.get(key) || []).filter((time) => now - time < 10 * 60 * 1000);
    if (failures.length >= 5) { loginFailures.set(key, failures); return err(res, 429, 'Muitas tentativas. Aguarde alguns minutos.'); }
    try {
      const { rows } = await db.query('SELECT * FROM cs_profiles WHERE username=$1', [username.toLowerCase()]);
      const profile = rows[0];
      const candidate = await scrypt(password, profile?.password_salt || '00000000000000000000000000000000', 64);
      if (!profile || !crypto.timingSafeEqual(candidate, Buffer.from(profile.password_hash, 'hex'))) { failures.push(now); loginFailures.set(key, failures); return err(res, 401, 'Usuário ou senha incorretos.'); }
      loginFailures.delete(key);
      const token = crypto.randomBytes(32).toString('hex');
      await db.query("INSERT INTO cs_login_sessions(token_hash,profile_id,expires_at) VALUES($1,$2,now()+interval '12 hours')", [digest(token),profile.id]);
      res.setHeader('Set-Cookie', cookieSessao(req, token, 43200));
      res.json({ id: profile.id, name: profile.display_name });
    } catch { err(res, 503, 'Não foi possível entrar.'); }
  });
  app.post('/api/profiles/me', restricted, authenticate, (req, res) => res.json({ id:req.profile.id, name:req.profile.display_name, age:req.profile.age, sex:req.profile.sex, history:req.profile.medical_history }));
  app.post('/api/profiles/logout', restricted, authenticate, mesmaConta, async (req, res) => {
    try { await db.query('DELETE FROM cs_login_sessions WHERE token_hash=$1',[digest(cookie(req))]); res.setHeader('Set-Cookie', cookieSessao(req, '', 0)); res.json({ok:true}); }
    catch { err(res,503,'Não foi possível sair.'); }
  });
  app.post('/api/profiles/sessions', restricted, authenticate, mesmaConta, async (req,res) => {
    try { const id=crypto.randomUUID(); await db.query('INSERT INTO cs_monitor_sessions(id,profile_id) VALUES($1,$2)',[id,req.profile.id]); res.status(201).json({id}); }
    catch { err(res,503,'Não foi possível iniciar a sessão.'); }
  });
  app.post('/api/profiles/alerts', restricted, authenticate, mesmaConta, async (req,res) => {
    const {sessionId,message}=req.body || {};
    if (typeof sessionId !== 'string' || !/^[a-f0-9-]{36}$/.test(sessionId) || typeof message !== 'string' || !message.trim() || message.length>300) return err(res,400,'Alerta inválido.');
    try { const inserted=await db.query('INSERT INTO cs_alerts(id,session_id,message) SELECT $1,id,$2 FROM cs_monitor_sessions WHERE id=$3 AND profile_id=$4 RETURNING id',[crypto.randomUUID(),message.trim(),sessionId,req.profile.id]); if (!inserted.rowCount) return err(res,403,'Sessão não encontrada.'); res.status(201).json({ok:true}); }
    catch { err(res,503,'Não foi possível salvar o alerta.'); }
  });
  app.post('/api/profiles/alerts/list', restricted, authenticate, mesmaConta, async (req,res) => {
    try { const {rows}=await db.query('SELECT a.message,a.created_at FROM cs_alerts a JOIN cs_monitor_sessions s ON s.id=a.session_id WHERE s.profile_id=$1 ORDER BY a.created_at DESC LIMIT 100',[req.profile.id]); res.json({alerts:rows}); }
    catch { err(res,503,'Não foi possível carregar os alertas.'); }
  });
  app.post('/api/profiles/ecg', restricted, authenticate, mesmaConta, async (req,res) => {
    const {filename,label,confidence,samples,total_seconds:total}=req.body || {};
    if (total !== undefined && total !== null && (!Number.isFinite(total) || total < 2 || total > 86400)) return err(res,400,'Duração do arquivo inválida.');
    if (typeof filename !== 'string' || filename.length > 150 || !['normal','anormal'].includes(label) || !Number.isFinite(confidence) || confidence<0 || confidence>1 || !Array.isArray(samples) || samples.length !== 500 || samples.some(v=>!Number.isFinite(v) || Math.abs(v)>50)) return err(res,400,'Dados do ECG inválidos.');
    try { await db.query('INSERT INTO cs_ecg_history(id,profile_id,filename,label,confidence,samples,window_seconds,total_seconds) VALUES($1,$2,$3,$4,$5,$6,2,$7)',[crypto.randomUUID(),req.profile.id,filename,label,confidence,JSON.stringify(samples),total ?? null]); res.status(201).json({ok:true}); }
    catch { err(res,503,'Não foi possível salvar o ECG.'); }
  });
  app.post('/api/profiles/ecg/list', restricted, authenticate, mesmaConta, async (req,res) => {
    try { const r=await db.query('SELECT id,filename,label,confidence,window_seconds,total_seconds,created_at FROM cs_ecg_history WHERE profile_id=$1 ORDER BY created_at DESC LIMIT 100',[req.profile.id]); res.json({items:r.rows}); }
    catch { err(res,503,'Não foi possível carregar o histórico.'); }
  });
  app.post('/api/profiles/ecg/latest', restricted, authenticate, mesmaConta, async (req,res) => {
    try { const r=await db.query('SELECT filename,label,confidence,samples,window_seconds,total_seconds,created_at FROM cs_ecg_history WHERE profile_id=$1 ORDER BY created_at DESC LIMIT 1',[req.profile.id]); res.json({item:r.rows[0] || null}); }
    catch { err(res,503,'Não foi possível carregar o ECG.'); }
  });
  // Traçado (2 s) de um registro da própria conta, para visualização no Histórico.
  app.post('/api/profiles/ecg/get', restricted, authenticate, mesmaConta, async (req,res) => {
    const id=req.body?.id;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return err(res,400,'Registro inválido.');
    try { const r=await db.query('SELECT id,filename,label,confidence,samples,window_seconds,total_seconds,created_at FROM cs_ecg_history WHERE id=$1 AND profile_id=$2',[id,req.profile.id]); if (!r.rowCount) return err(res,404,'Registro não encontrado.'); res.json({item:r.rows[0]}); }
    catch { err(res,503,'Não foi possível carregar o ECG.'); }
  });
  app.post('/api/profiles/ecg/delete', restricted, authenticate, mesmaConta, async (req,res) => {
    const id=req.body?.id;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return err(res,400,'Registro inválido.');
    try { const r=await db.query('DELETE FROM cs_ecg_history WHERE id=$1 AND profile_id=$2',[id,req.profile.id]); if (!r.rowCount) return err(res,404,'Registro não encontrado.'); res.json({ok:true}); }
    catch { err(res,503,'Não foi possível excluir o registro.'); }
  });
  return { sessaoDe };
}
