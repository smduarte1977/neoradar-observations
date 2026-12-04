// Servidor de teste das telas (não vai para produção):
// - serve o site e troca o endereço do Supabase em js/config.js por este servidor;
// - imita o mínimo do Supabase que o site usa: /rest/v1 (tabelas e funções, executadas no Postgres local com o
//   e-mail do usuário no JWT, como o PostgREST faz) e /storage/v1 (arquivos na memória, com a mesma regra
//   obs_storage_ok do banco). Não confere assinatura de JWT: é só para teste local.
// Uso: PGHOST=... PGPORT=... PGDATABASE=obs_teste NODE_PATH=<pasta com pg> node tests/e2e/server.mjs 8787
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Pool } = require('pg');
const pool = new Pool({ user: process.env.PGUSER || 'postgres' });
const PORT = Number(process.argv[2] || 8787);
const ROOT = new URL('../../', import.meta.url).pathname;
const files = new Map(); // caminho no bucket -> { type, body }
export const stats = { rpc: {} };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function claims(req) {
  const tok = (req.headers.authorization || '').replace(/^Bearer /, '');
  try { return JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString()); } catch { return {}; }
}
async function asUser(req, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const cl = claims(req);
    if (cl.email) { await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(cl)]); }
    else await c.query('set local role anon');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', ...headers });
  res.end(body === undefined ? '' : (Buffer.isBuffer(body) ? body : JSON.stringify(body)));
};
const pgErr = (res, e) => send(res, e.code === '42501' ? 403 : 400, { message: e.message, code: e.code, details: null, hint: null });
const readBody = (req) => new Promise((r) => { const ch = []; req.on('data', (d) => ch.push(d)); req.on('end', () => r(Buffer.concat(ch))); });
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`bad ident ${s}`); return `"${s}"`; };

// select=col, col, alias:table(cols)
function parseSelect(sel) {
  const cols = []; const embeds = [];
  let depth = 0; let cur = '';
  for (const ch of `${sel},`) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { if (cur.trim()) cols.push(cur.trim()); cur = ''; } else cur += ch;
  }
  const plain = [];
  for (const c of cols) {
    const m = c.match(/^(?:(\w+):)?(\w+)\((.*)\)$/);
    if (m) embeds.push({ alias: m[1] || m[2], table: m[2], cols: m[3] });
    else plain.push(c === '*' ? '*' : ident(c));
  }
  return { plain, embeds };
}

async function rest(req, res, url) {
  const name = url.pathname.replace('/rest/v1/', '');
  if (name.startsWith('rpc/')) {
    const fn = name.slice(4);
    stats.rpc[fn] = (stats.rpc[fn] || 0) + 1;
    const args = JSON.parse((await readBody(req)).toString() || '{}');
    try {
      const out = await asUser(req, async (c) => {
        const meta = (await c.query(`select p.proretset, t.typname, p.prorettype = 'pg_catalog.record'::regtype or t.typtype = 'c' as is_table
          from pg_proc p join pg_type t on t.oid = p.prorettype where p.proname = $1 and p.pronamespace = 'public'::regnamespace limit 1`, [fn])).rows[0];
        if (!meta) throw Object.assign(new Error(`function ${fn} not found`), { code: 'PGRST202' });
        const keys = Object.keys(args);
        const call = `public.${ident(fn)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')})`;
        const vals = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
        if (meta.is_table) return (await c.query(`select * from ${call}`, vals)).rows;
        const rows = (await c.query(`select ${call} as r`, vals)).rows;
        if (meta.proretset) return rows.map((r) => r.r);
        return meta.typname === 'void' ? null : rows[0].r;
      });
      return send(res, 200, out);
    } catch (e) { return pgErr(res, e); }
  }
  // tabela
  const table = ident(name);
  const { plain, embeds } = parseSelect(url.searchParams.get('select') || '*');
  const where = []; const vals = []; let order = [];
  for (const [k, v] of url.searchParams) {
    if (k === 'select' || k === 'limit' || k === 'offset') continue;
    if (k === 'order') { order = v.split(',').map((o) => { const [col, dir] = o.split('.'); return `${ident(col)} ${dir === 'desc' ? 'desc' : 'asc'}`; }); continue; }
    const m = v.match(/^(eq|neq|in|is|gte|lte|gt|lt)\.(.*)$/);
    if (!m) continue;
    if (m[1] === 'in') { const list = m[2].replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); vals.push(list); where.push(`${ident(k)} = any($${vals.length})`); }
    else if (m[1] === 'is') where.push(`${ident(k)} is ${m[2] === 'null' ? 'null' : m[2] === 'true' ? 'true' : 'false'}`);
    else { vals.push(m[2]); where.push(`${ident(k)} ${{ eq: '=', neq: '<>', gte: '>=', lte: '<=', gt: '>', lt: '<' }[m[1]]} $${vals.length}`); }
  }
  const lim = url.searchParams.get('limit');
  const sql = `select ${plain.length ? plain.join(', ') : '*'}${embeds.length ? ', unit_id' : ''} from public.${table}${where.length ? ` where ${where.join(' and ')}` : ''}${order.length ? ` order by ${order.join(', ')}` : ''}${lim ? ` limit ${Number(lim)}` : ''}`;
  try {
    const rows = await asUser(req, async (c) => {
      const r = (await c.query(sql, vals)).rows;
      for (const e of embeds) for (const row of r) {
        row[e.alias] = (await c.query(`select ${e.cols.split(',').map((x) => ident(x.trim())).join(', ')} from public.${ident(e.table)} where id = $1`, [row.unit_id])).rows[0] || null;
      }
      return r;
    });
    const single = (req.headers.accept || '').includes('vnd.pgrst.object');
    if (single) { if (rows.length > 1) return send(res, 406, { message: 'multiple rows' }); return send(res, rows.length ? 200 : 406, rows[0] || { message: 'no rows', code: 'PGRST116' }); }
    return send(res, 200, rows);
  } catch (e) { return pgErr(res, e); }
}

async function storage(req, res, url) {
  const p = decodeURIComponent(url.pathname.replace('/storage/v1/', ''));
  let m = p.match(/^object\/sign\/obs-fotos\/(.+)$/);
  if (m && req.method === 'POST') {
    const ok = await asUser(req, async (c) => (await c.query('select public.obs_storage_ok($1) as ok', [m[1]])).rows[0].ok).catch(() => false);
    if (!ok || !files.has(m[1])) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    return send(res, 200, { signedURL: `/object/sign/obs-fotos/${m[1]}?token=teste` });
  }
  if (m && req.method === 'GET') { const f = files.get(m[1]); return f ? send(res, 200, f.body, { 'Content-Type': f.type }) : send(res, 404, {}); }
  m = p.match(/^object\/obs-fotos\/(.+)$/);
  if (m && req.method === 'POST') {
    const body = await readBody(req);
    const ok = await asUser(req, async (c) => (await c.query('select public.obs_storage_ok($1) as ok', [m[1]])).rows[0].ok).catch(() => false);
    if (!ok) return send(res, 403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
    if (files.has(m[1])) return send(res, 409, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
    let type = req.headers['content-type']; let data = body;
    if (/^multipart\/form-data/.test(type || '')) { // o supabase-js envia Blob como formulário (campo "" com o arquivo)
      const fd = await new Request('http://x/', { method: 'POST', headers: { 'content-type': type }, body }).formData();
      const file = [...fd.values()].find((v) => typeof v !== 'string');
      type = file?.type || 'application/octet-stream'; data = Buffer.from(await file.arrayBuffer());
    }
    files.set(m[1], { type, body: data });
    return send(res, 200, { Key: `obs-fotos/${m[1]}` });
  }
  return send(res, 404, { message: 'storage route not mocked' });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return send(res, 204);
  try {
    if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url);
    if (url.pathname.startsWith('/storage/v1/')) return await storage(req, res, url);
    if (url.pathname.startsWith('/auth/v1/')) return send(res, 200, {});
    if (url.pathname.startsWith('/functions/v1/')) return send(res, 200, { ok: false, erro: 'indisponivel' });
    if (url.pathname === '/__files') return send(res, 200, [...files.keys()]);
    if (url.pathname === '/__stats') return send(res, 200, stats);
    if (url.pathname.startsWith('/modulos/')) return send(res, 200, '', { 'Content-Type': 'text/javascript' });
    let fp = normalize(join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!fp.startsWith(ROOT)) return send(res, 403, {});
    let body = await readFile(fp);
    if (url.pathname === '/js/config.js') body = Buffer.from(body.toString().replace(/https:\/\/byydaxfehuboecchimqb\.supabase\.co/g, `http://localhost:${PORT}`));
    res.writeHead(200, { 'Content-Type': TYPES[extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) { send(res, 404, { message: String(e.message || e) }); }
}).listen(PORT, () => console.log(`teste em http://localhost:${PORT}`));
