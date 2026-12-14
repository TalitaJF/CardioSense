// Envia cada amostra do gabarito pelo mesmo caminho da interface: POST /api/classify-series no backend.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
const pasta = process.argv[2], base = process.argv[3] || 'http://127.0.0.1:3917';
const gabarito = Object.fromEntries(readFileSync(path.join(pasta, 'GABARITO.txt'), 'utf8').split('\n')
  .map((l) => l.match(/^(amostra_\d+\.csv)\s*\|\s*(NORMAL|ANORMAL)\s*\|\s*(\d+)/)).filter(Boolean).map((m) => [m[1], { classe: m[2], registro: m[3] }]));
const linhas = [];
for (const arq of readdirSync(pasta).filter((f) => f.endsWith('.csv')).sort()) {
  const valores = readFileSync(path.join(pasta, arq), 'utf8').split(/\r?\n/).slice(1).map(Number).filter(Number.isFinite);
  const r = await fetch(`${base}/api/classify-series`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ samples: valores.slice(0, 500) }) });
  const j = await r.json();
  const previsto = j.label === 'anormal' ? 'ANORMAL' : j.label === 'normal' ? 'NORMAL' : `erro ${r.status}`;
  linhas.push({ arq, registro: gabarito[arq].registro, real: gabarito[arq].classe, previsto, conf: j.confidence });
}
let vp = 0, vn = 0, fp = 0, fn = 0;
for (const l of linhas) {
  if (l.real === 'ANORMAL' && l.previsto === 'ANORMAL') vp++; else if (l.real === 'NORMAL' && l.previsto === 'NORMAL') vn++;
  else if (l.real === 'NORMAL') fp++; else fn++;
  console.log(`${l.arq} reg ${l.registro}  real ${l.real.padEnd(7)}  previsto ${l.previsto.padEnd(7)} ${Math.round(l.conf * 100)}% ${l.real === l.previsto ? '' : '  <-- erro'}`);
}
console.log(`\nAcurácia ${vp + vn}/${linhas.length} = ${((vp + vn) / linhas.length * 100).toFixed(0)}%  | sensibilidade (anormal) ${vp}/${vp + fn}  | especificidade (normal) ${vn}/${vn + fp}`);
