// Rascunho e envio seguro da abertura do cartão.
// - O preenchimento (inclusive as fotos) fica guardado no aparelho (IndexedDB) enquanto a pessoa digita.
// - Cada abertura tem um client_id: o banco devolve o mesmo cartão se o envio for repetido (sem duplicar).
// - Cada foto tem um id próprio e um caminho fixo no armazenamento: a nova tentativa envia só o que faltou.
// - Se a conexão cair no meio, o envio fica na fila; "Tentar de novo" conclui o mesmo envio.
import { photoPath } from './obs-rules.js';

const DB = 'neoradar-obs-card';
const STORES = ['drafts', 'outbox'];
let dbp = null;
let memory = { drafts: new Map(), outbox: new Map() }; // sem IndexedDB (navegação privada): guarda só na memória

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const db = await open();
  if (!db) return fn(null, memory[store]);
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s, null)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  });
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function saveDraft(key, draft) {
  return tx('drafts', 'readwrite', (s, mem) => (s ? s.put(draft, key) : mem.set(key, draft))).catch(() => {});
}
export async function loadDraft(key) {
  try { return await tx('drafts', 'readonly', (s, mem) => (s ? req2p(s.get(key)) : mem.get(key))); } catch { return null; }
}
export async function clearDraft(key) {
  return tx('drafts', 'readwrite', (s, mem) => (s ? s.delete(key) : mem.delete(key))).catch(() => {});
}
export async function putOutbox(item) {
  return tx('outbox', 'readwrite', (s, mem) => (s ? s.put(item, item.client_id) : mem.set(item.client_id, item)));
}
export async function removeOutbox(id) {
  return tx('outbox', 'readwrite', (s, mem) => (s ? s.delete(id) : mem.delete(id))).catch(() => {});
}
export async function listOutbox(unitId) {
  try {
    const all = await tx('outbox', 'readonly', (s, mem) => (s ? req2p(s.getAll()) : [...mem.values()]));
    return (all || []).filter((x) => !unitId || x.unit_id === unitId);
  } catch { return []; }
}

const isNetwork = (e) => /Failed to fetch|NetworkError|Load failed|network|timeout|fetch/i.test(e?.message || String(e));
const alreadyThere = (e) => e?.statusCode === '409' || e?.status === 409 || /already exists|Duplicate/i.test(e?.message || '');

// Envia (ou conclui) uma abertura. item = { client_id, unit_id, payload, photos: [{id, name, mime, bytes, blob, status}] , card_id?, protocol? }
// onProgress({ stage, photo }) para a tela mostrar o andamento. Devolve { ok, card_id, protocol, failed: [ids], error }
export async function submit(sb, item, onProgress = () => {}) {
  await putOutbox(item).catch(() => {});
  try {
    if (!item.card_id) {
      onProgress({ stage: 'card' });
      const { data, error } = await sb.rpc('obs_create_card', { p_unit: item.unit_id, p_client_id: item.client_id, p: item.payload });
      if (error) throw error;
      item.card_id = data.id; item.protocol = data.protocol;
      await putOutbox(item).catch(() => {});
    }
  } catch (e) {
    return { ok: false, stage: 'card', network: isNetwork(e), error: e };
  }
  const failed = [];
  for (const ph of item.photos || []) {
    if (ph.status === 'uploaded') continue;
    onProgress({ stage: 'photo', photo: ph.id });
    try {
      const path = photoPath(item.unit_id, item.card_id, ph.id, ph.mime, ph.name);
      const up = await sb.storage.from('obs-fotos').upload(path, ph.blob, { contentType: ph.mime, upsert: false });
      if (up.error && !alreadyThere(up.error)) throw up.error;
      const { error } = await sb.rpc('obs_add_attachment', { p_card: item.card_id, p_kind: ph.kind || 'observation', p_action: null,
        p_field: ph.field || null, p_path: path, p_file_name: ph.name || `${ph.id}`, p_mime: ph.mime, p_bytes: ph.bytes });
      if (error) throw error;
      ph.status = 'uploaded'; ph.error = null;
    } catch (e) {
      ph.status = 'error'; ph.error = e?.message || String(e);
      failed.push(ph.id);
    }
    await putOutbox(item).catch(() => {});
    onProgress({ stage: 'photo-done', photo: ph.id, ok: ph.status === 'uploaded' });
  }
  if (failed.length) return { ok: false, stage: 'photos', card_id: item.card_id, protocol: item.protocol, failed };
  await removeOutbox(item.client_id);
  return { ok: true, card_id: item.card_id, protocol: item.protocol };
}

// Reduz fotos grandes do celular antes de enviar (JPEG ~1600 px). PDF e formatos que o navegador não abre vão como estão.
export async function shrinkImage(file, max = 1600, quality = 0.82) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600 * 1024 || typeof createImageBitmap !== 'function') return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}
