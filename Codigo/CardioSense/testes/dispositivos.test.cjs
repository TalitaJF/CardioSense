// Executar: node --test testes/dispositivos.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('não mistura sinais ou classificações de dispositivos distintos', () => {
  const file = fs.readFileSync(path.join(__dirname, '../backend/public/app.js'), 'utf8');
  const functions = file.slice(file.indexOf('function addPacket('), file.indexOf('function connect()'));
  const nodes = new Map();
  const el = (name) => { if (!nodes.has(name)) nodes.set(name, { textContent:'', className:'', title:'', hidden:false, addEventListener() {} }); return nodes.get(name); };
  const context = vm.createContext({ document: { querySelector: el }, Date, Math, Number, Array, setTimeout, clearTimeout });
  vm.runInContext(`
    const points=[]; let fonteEscolhida='base', dispositivoAtivo=null, lastPacketAt=0, sinalValido=false, ultimaExibicao=0, classificacaoPendente=null, temporizadorClassificacao=null, ultimoAlerta='';
    const connection=document.querySelector('#connection'), sampleRate=document.querySelector('#sampleRate'), deviceId=document.querySelector('#deviceId'), source=document.querySelector('#source'), leads=document.querySelector('#leads'), classification=document.querySelector('#classification'), confidence=document.querySelector('#confidence');
    function limparClassificacao() {} function registrarAlerta() {}
    ${functions}
    globalThis.testApi = { addPacket, addClassification, points, statusDoRotulo, StatusLeitura };
  `, context);
  const packet = (id, value) => ({device_id:id, samples:[value], t0_ms:Date.now(), fs_hz:250, synthetic:true, lo_plus:false, lo_minus:false});
  context.testApi.addPacket(packet('primeiro', 123));
  context.testApi.addPacket(packet('outro', 999));
  assert.equal(context.testApi.points.length, 1);
  assert.equal(context.testApi.points[0].value, 123);
  context.testApi.addClassification({device_id:'outro', label:'anormal', confidence:1, synthetic:true});
  assert.equal(el('#classification').textContent, '');
  context.testApi.addClassification({device_id:'primeiro', label:'normal', confidence:1, synthetic:true, nearest_distances:{normal:0,abnormal:1}});
  assert.equal(el('#classification').textContent, 'Normal', 'Status padronizado');
  assert.equal(el('#classification').className, 'dot-label normal');
  assert.match(el('#classificationNote').textContent, /sem valor diagnóstico/);
  // Enum de status: só NORMAL e ANORMAL; rótulos desconhecidos não viram resultado.
  assert.equal(context.testApi.statusDoRotulo('anormal').codigo, 'ANORMAL');
  assert.equal(context.testApi.statusDoRotulo('anormal').rotulo, 'Anormal');
  assert.equal(context.testApi.statusDoRotulo('qualquer'), null);
  assert.deepEqual(Object.keys(context.testApi.StatusLeitura), ['NORMAL', 'ANORMAL']);
  assert.ok(Object.isFrozen(context.testApi.StatusLeitura));
});
