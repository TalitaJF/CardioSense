// Teste isolado: executado apenas com DATABASE_URL apontando para banco descartável.
import assert from 'node:assert/strict';
import express from 'express';
import { installProfiles } from '../src/profiles.js';

if (!process.env.DATABASE_URL?.includes('cardiosense_test')) throw new Error('Este teste exige um banco cardiosense_test descartável.');
const app = express();
app.use(express.json());
installProfiles(app);
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
async function post(path, body, cookie = '') {
  const r = await fetch(`${base}/api/profiles/${path}`, { method:'POST', headers:{'Content-Type':'application/json', Origin:base, ...(cookie ? {Cookie:cookie} : {})}, body:JSON.stringify(body) });
  return { status:r.status, body:await r.json(), cookie:r.headers.get('set-cookie')?.split(';')[0] };
}
try {
  let r = await post('register',{username:'test_a',password:'secure-test-password',name:'Teste A',age:'30'});
  assert.equal(r.status,201);
  r = await post('login',{username:'test_a',password:'errada'}); assert.equal(r.status,401);
  r = await post('login',{username:'test_a',password:'secure-test-password'}); assert.equal(r.status,200); const cookieA=r.cookie;
  r = await post('sessions',{},cookieA); assert.equal(r.status,201); const sessionA=r.body.id;
  r = await post('alerts',{sessionId:sessionA,message:'Teste'},cookieA); assert.equal(r.status,201);
  r = await post('alerts/list',{},cookieA); assert.equal(r.body.alerts.length,1);
  r = await post('register',{username:'test_b',password:'secure-test-password',name:'Teste B'}); assert.equal(r.status,201);
  r = await post('login',{username:'test_b',password:'secure-test-password'}); const cookieB=r.cookie;
  r = await post('alerts',{sessionId:sessionA,message:'Indevido'},cookieB); assert.equal(r.status,403);
  r = await post('alerts/list',{},cookieB); assert.equal(r.body.alerts.length,0);
  const foreign=await fetch(`${base}/api/profiles/login`,{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://evil.example'},body:'{}'}); assert.equal(foreign.status,403);
  r = await post('logout',{},cookieA); assert.equal(r.status,200);
  r = await post('alerts/list',{},cookieA); assert.equal(r.status,401);
  console.log('Cadastro, senha, isolamento dos alertas, origem e logout: OK');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally { server.close(); process.exit(process.exitCode || 0); }
