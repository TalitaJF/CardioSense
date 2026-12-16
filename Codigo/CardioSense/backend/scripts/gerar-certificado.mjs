// Gera um certificado HTTPS próprio (autoassinado) para o acesso pelo celular.
// Uso: node scripts/gerar-certificado.mjs  (precisa do openssl, que vem com o Git para Windows).
// A chave privada fica só em backend/certs e nunca deve ser versionada.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pasta = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'certs');
const chave = path.join(pasta, 'cardiosense.key');
const certificado = path.join(pasta, 'cardiosense.crt');
if (existsSync(chave) && existsSync(certificado) && !process.argv.includes('--novo')) {
  console.log('Certificado já existe em backend/certs. Use --novo para gerar outro.');
  process.exit(0);
}

const candidatos = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'];
const openssl = candidatos.find((c) => { try { execFileSync(c, ['version'], { stdio: 'ignore' }); return true; } catch { return false; } });
if (!openssl) {
  console.error('openssl não encontrado. Instale o Git para Windows (inclui o openssl) e rode de novo.');
  process.exit(1);
}

// O certificado vale para o próprio computador e para os endereços de rede atuais.
const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4').map((i) => i.address);
const nomes = ['DNS:localhost', `DNS:${os.hostname().toLowerCase()}.local`, ...new Set(ips.map((ip) => `IP:${ip}`))];
mkdirSync(pasta, { recursive: true });
const config = path.join(pasta, 'openssl.cnf');
writeFileSync(config, [
  '[req]', 'distinguished_name=dn', 'x509_extensions=ext', 'prompt=no',
  '[dn]', 'CN=CardioSense local',
  '[ext]', `subjectAltName=${nomes.join(',')}`, 'basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature,keyEncipherment', 'extendedKeyUsage=serverAuth',
].join('\n'));
try {
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825', '-keyout', chave, '-out', certificado, '-config', config], { stdio: 'ignore' });
} finally {
  rmSync(config, { force: true });
}
console.log(`Certificado criado em backend/certs para: ${nomes.join(', ')}`);
