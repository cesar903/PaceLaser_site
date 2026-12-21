const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { networkInterfaces } = require('node:os');

const password = process.env.OPERATOR_PASSWORD;
if (!password || password.length < 12 || password === 'troque-esta-senha') {
  throw new Error('Defina OPERATOR_PASSWORD com pelo menos 12 caracteres no arquivo .env.');
}
const port = Number(process.env.PORT || 3000);
const publicPort = Number(process.env.PUBLIC_PORT || 3001);
const { validate, demoPixKey, medalText } = require('./order-validation.cjs');
const cloudSite = process.env.CLOUD_SITE_URL ? new URL(process.env.CLOUD_SITE_URL) : null;
const cloudToken = process.env.CLOUD_API_TOKEN;
if (cloudSite && (cloudSite.protocol !== 'https:' || cloudSite.username || cloudSite.password || !cloudToken || cloudToken.length < 32)) {
  throw new Error('Use uma URL HTTPS e um CLOUD_API_TOKEN de pelo menos 32 caracteres.');
}
let cloudActionPending = false;
const pixKey = process.env.PIX_KEY?.trim() || demoPixKey;
const folder = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(folder, { recursive: true });
const database = path.join(folder, 'fila.json');
let queue = fs.existsSync(database) ? JSON.parse(fs.readFileSync(database, 'utf8')) : [];
const page = fs.readFileSync(path.join(__dirname, 'index.html'));
const brandAssets = new Map([
  ['/assets/pacelaser-dark.webp', 'pacelaser-dark.webp'],
  ['/assets/pacelaser-light.webp', 'pacelaser-light.webp']
]);

function save(next) {
  fs.writeFileSync(database + '.tmp', JSON.stringify(next), { flush: true });
  fs.renameSync(database + '.tmp', database);
  queue = next;
}



function writeEngraving(text) {
  const target = path.join(folder, 'medalha-atual.txt');
  // UTF-16 LE com BOM preserva acentos em leitores de texto do Windows.
  fs.writeFileSync(target + '.tmp', '\uFEFF' + (text ? text + '\r\n' : ''), 'utf16le');
  fs.renameSync(target + '.tmp', target);
}



function prepare(entry) {
  writeEngraving(medalText(entry));
}

function resetResult() {
  try {
    writeEngraving('');
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: true, warning: 'Fila apagada, mas o TXT do EZCAD ainda contém a gravação anterior.' };
  }
}

async function readJson(req) {
  req.setEncoding('utf8');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) throw new Error('Solicitação grande demais.');
  }
  try { return JSON.parse(body); }
  catch { throw new Error('Dados inválidos.'); }
}

function reply(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function forwardCloud(req, res, route) {
  const actionRoute = route === '/api/operador/acao';
  if (actionRoute && cloudActionPending) {
    return reply(res, 409, { error: 'Aguarde a operação atual do EZCAD.' });
  }
  const input = req.method === 'POST' ? await readJson(req) : undefined;
  if (actionRoute && cloudActionPending) {
    return reply(res, 409, { error: 'Aguarde a operação atual do EZCAD.' });
  }
  if (actionRoute) cloudActionPending = true;
  try {
    let upstream;
    let result;
    try {
      upstream = await fetch(new URL(route, cloudSite), {
        method: req.method,
        headers: {
          'Content-Type': 'application/json',
          ...(route.startsWith('/api/operador/') && { Authorization: 'Bearer ' + cloudToken })
        },
        body: input === undefined ? undefined : JSON.stringify(input),
        signal: AbortSignal.timeout(10000)
      });
      result = await upstream.json();
    } catch {
      return reply(res, 503, { error: 'Sem conexão com a fila online.' });
    }
    if (upstream.ok && actionRoute && input?.action === 'reset') {
      return reply(res, 200, resetResult());
    }
    if (upstream.ok && actionRoute && result.entry?.status === 'ready') {
      try { prepare(result.entry); }
      catch (error) {
        console.error(error);
        return reply(res, 500, { error: 'Pedido na bancada online. Confira a pasta de dados e use Reenviar ao EZCAD.' });
      }
    }
    if (upstream.ok && route === '/api/operador/fila') {
      return reply(res, 200, result.map(entry => ({ ...entry, engraving: medalText(entry) })));
    }
    return reply(res, upstream.status, result);
  } finally {
    if (actionRoute) cloudActionPending = false;
  }
}

async function handleRequest(req, res) {
  const route = req.url.split('?')[0].replace(/\/$/, '') || '/';
  try {
    if (req.method === 'GET' && brandAssets.has(route)) {
      const asset = fs.readFileSync(path.join(__dirname, 'assets', brandAssets.get(route)));
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=3600' });
      return res.end(asset);
    }
    if (req.method === 'GET' && ['/', '/operador'].includes(route)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(page);
    }
    if (route.startsWith('/api/operador/') && req.headers.authorization !== 'Bearer ' + password) {
      return reply(res, 401, { error: 'Senha de operador incorreta.' });
    }
    const cloudRoute = (req.method === 'GET' && route === '/api/operador/fila') ||
      (req.method === 'POST' && ['/api/pedidos', '/api/operador/pedidos', '/api/operador/acao'].includes(route));
    if (cloudSite && cloudRoute) return await forwardCloud(req, res, route);
    if (req.method === 'GET' && route === '/api/operador/fila') {
      return reply(res, 200, queue.map(entry => ({ ...entry, engraving: medalText(entry) })));
    }
    if (req.method === 'POST' && ['/api/pedidos', '/api/operador/pedidos'].includes(route)) {
      const data = validate(await readJson(req));
      if (queue.some(entry => entry.bib === data.bib)) {
        return reply(res, 409, { error: 'Este número de peito já está cadastrado.' });
      }
      const entry = { ...data, id: randomUUID(), status: 'waiting' };
      save([...queue, entry]);
      return reply(res, 201, route === '/api/pedidos'
        ? { ok: true, pix: { key: pixKey, demo: pixKey === demoPixKey } }
        : { ok: true });
    }
    if (req.method === 'POST' && route === '/api/operador/acao') {
      const { id, action, data, confirmed } = await readJson(req);
      if (action === 'reset') {
        if (confirmed !== true) return reply(res, 400, { error: 'Confirme que deseja apagar toda a fila.' });
        save([]);
        return reply(res, 200, resetResult());
      }
      const entry = queue.find(item => item.id === id);
      if (!entry) return reply(res, 404, { error: 'Pedido não encontrado.' });
      const active = queue.find(item => item.status === 'ready');
      let updated;
      if (action === 'prepare' && entry.status !== 'done' && (!active || active.id === id)) {
        if (!entry.distance) return reply(res, 409, { error: 'Informe a distância antes de preparar a medalha.' });
        prepare(entry);
        updated = { ...entry, status: 'ready' };
      } else if ((action === 'finish' || action === 'release') && entry.status === 'ready') {
        updated = { ...entry, status: action === 'finish' ? 'done' : 'waiting' };
      } else if (action === 'edit' && entry.status !== 'done') {
        const fields = validate(data);
        if (queue.some(item => item.id !== id && item.bib === fields.bib)) {
          return reply(res, 409, { error: 'Este número de peito já está cadastrado.' });
        }
        updated = { ...entry, ...fields };
        if (updated.status === 'ready') prepare(updated);
      } else {
        return reply(res, 409, { error: 'Conclua ou libere a medalha atual antes de preparar outra.' });
      }
      save(queue.map(item => item.id === id ? updated : item));
      return reply(res, 200, { text: medalText(updated) });
    }
    return reply(res, 404, { error: 'Página não encontrada.' });
  } catch (error) {
    if (error.code) {
      console.error(error);
      return reply(res, 500, { error: 'Falha ao salvar. Confira a pasta de dados.' });
    }
    return reply(res, 400, { error: error.message });
  }
}

const server = http.createServer(handleRequest);
if (!cloudSite && publicPort !== 0) {
  const publicServer = http.createServer((req, res) => {
    const route = req.url.split('?')[0];
    if ((req.method === 'GET' && (route === '/' || brandAssets.has(route))) || (req.method === 'POST' && route === '/api/pedidos')) {
      return handleRequest(req, res);
    }
    return reply(res, 404, { error: 'Página não encontrada.' });
  });
  publicServer.listen(publicPort, '127.0.0.1', () => {
    console.log('Formulário para o túnel: http://127.0.0.1:' + publicPort);
  });
}

server.listen(port, cloudSite ? '127.0.0.1' : (process.env.HOST || '0.0.0.0'), () => {
  console.log('Operador: http://localhost:' + port + '/operador');
  if (cloudSite) {
    console.log('Formulário online (Netlify): ' + cloudSite.origin + '/');
    return;
  }
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses) {
      if (address.family === 'IPv4' && !address.internal) {
        console.log('Formulário na rede local: http://' + address.address + ':' + port);
      }
    }
  }
});
