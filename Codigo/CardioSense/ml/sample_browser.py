"""Visualizador local de amostras preparadas da MIT-BIH (uso acadêmico)."""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np

DATA = np.load(Path(__file__).parent / 'data' / 'mitbih_binary_250hz.npz')
HTML = '''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Amostras MIT-BIH | CardioSense</title><style>
body{background:#081d1a;color:#eef8f4;font:16px system-ui;margin:0}main{max-width:1100px;margin:40px auto;padding:0 20px}h1{color:#71e4cb}select,input,button{font:inherit;padding:9px;margin:5px;border-radius:6px;border:1px solid #8bb;background:#17352f;color:white}canvas{background:#fffdf8;width:100%;height:380px;border-radius:5px}p{line-height:1.5}.nota{color:#b8d3cc}
</style><main><h1>Amostras da base MIT-BIH</h1><p>Explore janelas reais de ECG usadas no experimento. A classe identifica o batimento central anotado.</p><label>Conjunto <select id="split"><option value="test">Teste</option><option value="train">Treino</option></select></label><label>Amostra <input id="index" type="number" min="0" value="0" style="width:75px"></label><button id="prev">Anterior</button><button id="next">Próxima</button><p id="info">Carregando...</p><canvas id="chart"></canvas><p class="nota">Duração: 2 segundos · 250 amostras por segundo · amplitude normalizada, não calibrada em mV. Amostras públicas da MIT-BIH, não dados do seu ESP32. Não use para diagnóstico.</p></main><script>
const s=document.querySelector('#split'), i=document.querySelector('#index'), info=document.querySelector('#info'), c=document.querySelector('#chart'); let total=1;
async function load(){try{let r=await fetch('/api/sample?split='+s.value+'&index='+i.value);let d=await r.json();if(!r.ok)throw Error(d.error);total=d.total;i.max=total-1;info.textContent=`Amostra ${d.index+1} de ${total} | Referência: ${d.label} | Registro: ${d.record}`;let rect=c.getBoundingClientRect(),ratio=devicePixelRatio||1;c.width=rect.width*ratio;c.height=rect.height*ratio;let x=c.getContext('2d');x.setTransform(ratio,0,0,ratio,0,0);let w=rect.width,h=rect.height;x.fillStyle='#fffdf8';x.fillRect(0,0,w,h);x.strokeStyle='#f3c7c7';for(let k=0;k<=10;k++){x.beginPath();x.moveTo(k*w/10,0);x.lineTo(k*w/10,h);x.stroke()}for(let k=0;k<=8;k++){x.beginPath();x.moveTo(0,k*h/8);x.lineTo(w,k*h/8);x.stroke()}let min=Math.min(...d.samples),max=Math.max(...d.samples),range=max-min||1;x.strokeStyle='#075f59';x.lineWidth=2;x.beginPath();d.samples.forEach((v,n)=>{let px=n*w/(d.samples.length-1),py=h-20-(v-min)*(h-40)/range;n?x.lineTo(px,py):x.moveTo(px,py)});x.stroke();}catch(e){info.textContent='Não foi possível carregar: '+e.message}}
s.onchange=()=>{i.value=0;load()};i.onchange=load;document.querySelector('#prev').onclick=()=>{i.value=Math.max(0,+i.value-1);load()};document.querySelector('#next').onclick=()=>{i.value=Math.min(total-1,+i.value+1);load()};onresize=load;load();
</script></html>'''

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        if url.path == '/':
            return self.respond(200, HTML.encode(), 'text/html; charset=utf-8')
        if url.path != '/api/sample':
            return self.respond(404, b'Not found', 'text/plain')
        try:
            q = parse_qs(url.query)
            split = q.get('split', ['test'])[0]
            if split not in ('train', 'test'):
                raise ValueError('Conjunto inválido')
            index = int(q.get('index', ['0'])[0])
            x, y, source = DATA['x_' + split], DATA['y_' + split], DATA['source_' + split]
            if not 0 <= index < len(x):
                raise ValueError('Amostra fora do intervalo')
            result = {'index': index, 'total': len(x), 'label': 'normal' if int(y[index]) == 0 else 'anormal', 'record': str(source[index]), 'samples': x[index].tolist()}
            self.respond(200, json.dumps(result).encode(), 'application/json')
        except (ValueError, IndexError) as e:
            self.respond(400, json.dumps({'error': str(e)}).encode(), 'application/json')

    def respond(self, code, body, kind):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

if __name__ == '__main__':
    print('Amostras MIT-BIH: http://localhost:3003', flush=True)
    ThreadingHTTPServer(('127.0.0.1', 3003), Handler).serve_forever()
