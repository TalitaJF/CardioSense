// Regras de acesso: o computador servidor sempre acessa; outros aparelhos (celular) só com
// NETWORK_ACCESS=true, por HTTPS, a partir de um endereço de rede privada e com login.
export const REDE = process.env.NETWORK_ACCESS === 'true';

const HOST_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
// Endereços de rede privada (Wi-Fi de casa, roteador do celular) e nomes .local.
const HOST_REDE = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.local)(?::\d+)?$/i;

export function ehLoopback(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
}

export function viaHttps(req) {
  return Boolean(req.socket.encrypted);
}

// Host aceito: local no próprio computador; na rede, só endereço privado por HTTPS (contra DNS rebinding).
export function hostAceito(req) {
  const host = req.headers.host || '';
  if (ehLoopback(req) && HOST_LOCAL.test(host)) return true;
  return REDE && viaHttps(req) && (HOST_REDE.test(host) || HOST_LOCAL.test(host));
}

// Pedidos que alteram dados: host aceito e Origin igual à da página (contra CSRF).
export function origemConfiavel(req) {
  const host = req.headers.host || '';
  const esquema = viaHttps(req) ? 'https' : 'http';
  return hostAceito(req) && req.headers.origin === `${esquema}://${host}`;
}
