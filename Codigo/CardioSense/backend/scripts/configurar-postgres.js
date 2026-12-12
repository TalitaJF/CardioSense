// Cria uma credencial dedicada; nunca exibe a senha no terminal.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const postgresFile = path.join(root, '.env.postgres');
const backendFile = path.join(root, 'backend/.env');
if (!existsSync(backendFile)) throw new Error('backend/.env não encontrado; preserve suas configurações e crie-o primeiro.');
const current = readFileSync(backendFile, 'utf8');
if (existsSync(postgresFile) || /^DATABASE_URL\s*=\s*\S+/m.test(current)) {
  throw new Error('Já existe configuração PostgreSQL. Nenhum arquivo foi alterado.');
}
const password = randomBytes(32).toString('hex');
writeFileSync(postgresFile, `POSTGRES_USER=cardiosense\nPOSTGRES_DB=cardiosense\nPOSTGRES_PASSWORD=${password}\n`, { flag: 'wx', mode: 0o600 });
const url = `postgresql://cardiosense:${password}@127.0.0.1:55432/cardiosense`;
writeFileSync(backendFile, `${current.trimEnd()}\nDATABASE_URL=${url}\n`, { mode: 0o600 });
console.log('Credencial dedicada criada localmente. Não compartilhe os arquivos .env.');
