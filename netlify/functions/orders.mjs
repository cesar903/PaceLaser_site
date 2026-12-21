import { timingSafeEqual } from 'node:crypto';
import validation from '../../order-validation.cjs';

const { validate, demoPixKey } = validation;
const table = '/rest/v1/pacelaser_orders';
const columns = 'id,name,bib,time,distance,status';

function json(status, data) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function authorized(request) {
  const token = process.env.CLOUD_API_TOKEN;
  if (!token || token.length < 32) return false;
  const expected = Buffer.from('Bearer ' + token);
  const actual = Buffer.from(request.headers.get('authorization') || '');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function database(query, method = 'GET', body) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key?.startsWith('sb_secret_')) throw new Error('Supabase não configurado.');
  const response = await fetch(new URL(table + query, url), {
    method,
    headers: {
      apikey: key,
      'Content-Type': 'application/json',
      Prefer: method === 'PATCH' ? 'return=representation' : 'return=minimal'
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(7500)
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = new Error('A fila está indisponível.');
    error.code = data?.code;
    throw error;
  }
  return data;
}

async function readInput(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Dados inválidos.');
  const decoder = new TextDecoder();
  let length = 0;
  let text = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 4096) {
      await reader.cancel();
      throw new Error('Solicitação grande demais.');
    }
    text += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(text + decoder.decode()); }
  catch { throw new Error('Dados inválidos.'); }
}

export default async function orders(request) {
  const pathname = new URL(request.url).pathname.replace(/\/$/, '');
  const route = pathname.replace(/^\/\.netlify\/functions\/orders/, '');
  const isPublic = route === '/public-orders' || route === '/api/pedidos';
  const operatorRoute = route.replace(/^\/api\/operador\//, '/operator/');
  if (!isPublic && !['/operator/fila', '/operator/pedidos', '/operator/acao'].includes(operatorRoute)) {
    return json(404, { error: 'Página não encontrada.' });
  }
  if (!isPublic && !authorized(request)) return json(401, { error: 'Acesso de operador negado.' });

  let body;
  if (request.method === 'POST') {
    try { body = await readInput(request); }
    catch (error) { return json(400, { error: error.message }); }
  }

  let duplicateMessage = 'Este número de peito já está cadastrado.';
  try {
    if (request.method === 'POST' && (isPublic || operatorRoute === '/operator/pedidos')) {
      let fields;
      try { fields = validate(body); }
      catch (error) { return json(400, { error: error.message }); }
      await database('', 'POST', fields);
      const key = process.env.PIX_KEY?.trim() || demoPixKey;
      return json(201, isPublic ? { ok: true, pix: { key, demo: key === demoPixKey } } : { ok: true });
    }
    if (request.method === 'GET' && operatorRoute === '/operator/fila') {
      const queue = [];
      for (let offset = 0; ; offset += 200) {
        const rows = await database('?select=' + columns + '&order=created_at.asc,id.asc&limit=200&offset=' + offset);
        queue.push(...rows);
        if (rows.length < 200) break;
      }
      return json(200, queue);
    }
    if (request.method === 'POST' && operatorRoute === '/operator/acao') {
      const { id, action, data, confirmed } = body || {};
      if (action === 'reset') {
        if (confirmed !== true) return json(400, { error: 'Confirme que deseja apagar toda a fila.' });
        await database('?id=not.is.null', 'DELETE');
        return json(200, { ok: true });
      }
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id || '')) {
        return json(400, { error: 'Pedido inválido.' });
      }
      let patch;
      let statusFilter;
      switch (action) {
        case 'prepare':
          duplicateMessage = 'Já há uma medalha na bancada.';
          patch = { status: 'ready' };
          statusFilter = 'in.(waiting,ready)';
          break;
        case 'edit':
          try { patch = validate(data); }
          catch (error) { return json(400, { error: error.message }); }
          statusFilter = 'in.(waiting,ready)';
          break;
        case 'finish':
        case 'release':
          patch = { status: action === 'finish' ? 'done' : 'waiting' };
          statusFilter = 'eq.ready';
          break;
        default:
          return json(400, { error: 'Ação inválida.' });
      }
      const distanceFilter = action === 'prepare' ? '&distance=not.is.null' : '';
      const [entry] = await database('?id=eq.' + id + '&status=' + statusFilter + distanceFilter + '&select=' + columns, 'PATCH', patch);
      return entry ? json(200, { entry }) : json(409, { error: 'O pedido mudou de status. Confira a fila.' });
    }
    return json(405, { error: 'Método não permitido.' });
  } catch (error) {
    if (error.code === '23505') return json(409, { error: duplicateMessage });
    console.error('PaceLaser: falha no Supabase', error.code || error.name);
    return json(503, { error: 'A fila está indisponível. Tente novamente.' });
  }
}
