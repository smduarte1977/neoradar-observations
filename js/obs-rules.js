// Regras do OBS Card sem tela (testadas em tests/obs-rules.test.mjs, rodam no navegador e no Node).
// Nada aqui fala com o banco: validação da abertura, configuração de campos, filtros, indicadores e matriz de risco.

export const STATUSES = ['aberto', 'em_analise', 'em_tratativa', 'aguardando_verificacao', 'encerrado'];
export const ACTION_STATUSES = ['pendente', 'em_andamento', 'concluida', 'cancelada'];
export const ROLES = ['observer', 'qsms', 'admin'];
export const RISK_SPECIAL = ['pendente', 'nao_se_aplica'];
export const FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'multiselect', 'boolean', 'user', 'file'];
export const CATEGORIES = ['identificacao', 'observacao', 'risco', 'tratativa', 'evidencias'];
export const PLACES = ['open', 'treatment', 'table', 'filters', 'export'];
export const STAGES = ['open', 'treatment', 'close'];
// Campos da abertura sempre obrigatórios e de ordem fixa (empresa é opcional)
export const LOCKED_OPEN = ['observed_on', 'observer_name', 'location', 'observation_type', 'description'];

// ---------------------------------------------------------------- datas
export function todayLocal(tz = 'America/Sao_Paulo', now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: tz });
}
const iso = (d) => String(d || '').slice(0, 10);

// ---------------------------------------------------------------- configuração
export const fieldsOf = (config) => (Array.isArray(config?.fields) ? config.fields : []);
export const activeFields = (config) => fieldsOf(config).filter((f) => f.active !== false);
export const formFields = (config, place = 'open') =>
  activeFields(config).filter((f) => f.show?.[place] && !f.system).sort((a, b) => (a.form_order ?? 99) - (b.form_order ?? 99));
export const tableColumns = (config) =>
  activeFields(config).filter((f) => f.show?.table).sort((a, b) => (a.table_order ?? 99) - (b.table_order ?? 99));
export const filterFields = (config) => activeFields(config).filter((f) => f.show?.filters);
export const exportFields = (config) =>
  activeFields(config).filter((f) => f.show?.export).sort((a, b) => (a.table_order ?? 99) - (b.table_order ?? 99));

// Perfil pode ler / editar um campo (lista vazia = todos)
export const canReadField = (f, role) => !f.perms?.read?.length || f.perms.read.includes(role);
export const canEditField = (f, role) => !f.perms?.edit?.length || f.perms.edit.includes(role);

// Obrigatório nesta etapa para este tipo de observação
export function isRequired(f, stage, type) {
  if (f.active === false) return false;
  if (stage === 'open' && LOCKED_OPEN.includes(f.key)) return true;
  const st = f.required?.stages || [];
  if (!st.includes(stage)) return false;
  const types = f.required?.types || [];
  return !types.length || types.includes(type);
}

// Chave técnica a partir do nome ("Turno de trabalho" → turno_de_trabalho), única na configuração
export function slugKey(label, taken = []) {
  let base = String(label || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36);
  if (!/^[a-z]/.test(base)) base = `campo_${base}`.replace(/_+$/, '');
  if (base.length < 2) base = 'campo';
  let k = base; let n = 2;
  while (taken.includes(k)) k = `${base}_${n++}`;
  return k;
}

export function newField(label, type, config, extra = {}) {
  const fields = fieldsOf(config);
  const maxForm = Math.max(12, ...fields.map((f) => f.form_order ?? 0));
  const maxTable = Math.max(0, ...fields.map((f) => f.table_order ?? 0));
  const key = slugKey(label, fields.map((f) => f.key));
  return {
    key, label: String(label).trim(), type, category: 'observacao', active: true, builtin: false,
    options_list: ['select', 'multiselect'].includes(type) ? `field:${key}` : undefined,
    required: { stages: [], types: [] }, perms: { read: [], edit: [] },
    show: { open: true, treatment: true, table: false, filters: false, export: true },
    form_order: maxForm + 1, table_order: maxTable + 1, ...extra,
  };
}

// Erros de uma configuração antes de salvar/publicar (mesmas regras do banco, para avisar antes)
export function configErrors(config, published) {
  const errs = [];
  const fields = fieldsOf(config);
  const keys = fields.map((f) => f.key);
  if (new Set(keys).size !== keys.length) errs.push({ code: 'duplicate_key' });
  for (const f of fields) {
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(f.key || '')) errs.push({ code: 'key_invalid', key: f.key });
    if (!String(f.label || '').trim()) errs.push({ code: 'label_missing', key: f.key });
    if (!f.builtin && !FIELD_TYPES.includes(f.type)) errs.push({ code: 'type_invalid', key: f.key });
    if (LOCKED_OPEN.includes(f.key) && (f.active === false || !f.show?.open)) errs.push({ code: 'locked', key: f.key });
  }
  for (const p of fieldsOf(published)) {
    const now = fields.find((f) => f.key === p.key);
    if (!now) errs.push({ code: 'removed', key: p.key });
    else if ((now.type || '') !== (p.type || '')) errs.push({ code: 'type_changed', key: p.key });
  }
  return errs;
}

// Move um campo para cima/baixo numa ordem (form_order ou table_order), renumerando de 1 em 1
export function moveField(config, key, dir, orderKey = 'form_order', subset = null) {
  const fields = fieldsOf(config).map((f) => ({ ...f }));
  const list = (subset ? fields.filter(subset) : fields).sort((a, b) => (a[orderKey] ?? 99) - (b[orderKey] ?? 99));
  const i = list.findIndex((f) => f.key === key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return { ...config, fields };
  // campos travados (1 a 6) não saem do lugar no formulário
  if (orderKey === 'form_order' && (LOCKED_OPEN.includes(list[i].key) || LOCKED_OPEN.includes(list[j].key))) return { ...config, fields };
  [list[i], list[j]] = [list[j], list[i]];
  const base = orderKey === 'form_order' ? Math.min(...list.map((f) => f[orderKey] ?? 0)) : 1;
  list.forEach((f, n) => { f[orderKey] = base + n; });
  return { ...config, fields };
}

// ---------------------------------------------------------------- abertura
// Valida o rascunho da abertura. Devolve a lista de chaves que faltam (vazia = pode enviar).
export function missingOnOpen(draft, config) {
  const missing = [];
  const type = draft.observation_type;
  for (const f of formFields(config, 'open')) {
    if (!isRequired(f, 'open', type)) continue;
    if (!hasValue(f, draft)) missing.push(f.key);
  }
  return missing;
}
export function hasValue(f, draft) {
  if (f.key === 'photos') return (draft.photos || []).length > 0;
  if (f.key === 'observer_name' && draft.observer_mode !== 'other') return true; // "Eu": o nome vem do login
  if (f.key === 'immediate_action') return !!draft.no_immediate_action || !!String(draft.immediate_action || '').trim();
  if (f.key === 'location') return !!draft.location && !!draft.location_unit;
  if (f.key === 'risk_class') return !!draft.risk_class && draft.risk_class !== 'pendente';
  if (f.builtin) return !!String(draft[f.key] ?? '').trim();
  const v = draft.custom?.[f.key];
  if (Array.isArray(v)) return v.length > 0;
  if (f.type === 'boolean') return v === true || v === false;
  return v !== undefined && v !== null && String(v).trim() !== '';
}

// Corpo enviado ao banco (obs_create_card). Fotos vão depois, pelo armazenamento.
export function openPayload(draft, me) {
  const other = draft.observer_mode === 'other';
  return {
    observed_on: draft.observed_on,
    observer_email: other ? (draft.observer_email || null) : me.email,
    observer_name: other ? (String(draft.observer_name || '').trim() || null) : me.name,
    company: draft.company, location_unit: draft.location_unit, location: draft.location,
    observation_type: draft.observation_type, description: String(draft.description || '').trim(),
    risk_text: draft.risk_text || null, immediate_action: draft.no_immediate_action ? null : (draft.immediate_action || null),
    no_immediate_action: !!draft.no_immediate_action, suggestion: draft.suggestion || null,
    custom: draft.custom || {},
  };
}

// Identificador do envio (repetir o envio com o mesmo id não duplica o cartão)
export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16); globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

// Nome do arquivo no armazenamento: <unidade>/<cartão>/<id da foto>.<ext> (o mesmo id na nova tentativa)
export function photoPath(unitId, cardId, photoId, mime, name = '') {
  const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf' })[mime]
    || (String(name).split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
  return `${unitId}/${cardId}/${photoId}.${ext}`;
}
export const ACCEPTED_MIME = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;
export const MAX_BYTES = 15 * 1024 * 1024;

// ---------------------------------------------------------------- consulta
// f = { q, from, to, company, location, type, risk, responsible, department, status, custom: {key: value} }
export function applyFilters(cards, f = {}) {
  const q = String(f.q || '').trim().toLowerCase();
  return cards.filter((c) => {
    if (q && !(String(c.protocol || '').toLowerCase().includes(q) || String(c.description || '').toLowerCase().includes(q))) return false;
    if (f.from && iso(c.observed_on) < f.from) return false;
    if (f.to && iso(c.observed_on) > f.to) return false;
    if (f.company && c.company !== f.company) return false;
    if (f.location && c.location !== f.location) return false;
    if (f.type && c.observation_type !== f.type) return false;
    if (f.risk && c.risk_class !== f.risk) return false;
    if (f.status && c.status !== f.status) return false;
    if (f.responsible && !(c.responsibles || []).includes(f.responsible)) return false;
    if (f.department && !(c.departments || []).includes(f.department)) return false;
    for (const [k, v] of Object.entries(f.custom || {})) {
      if (v === '' || v === null || v === undefined) continue;
      const cv = c.custom?.[k];
      if (Array.isArray(cv) ? !cv.includes(v) : String(cv ?? '') !== String(v)) return false;
    }
    return true;
  });
}

// Indicadores: cartões e ações contados separadamente
export function summarize(cards, actions, today) {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const byType = {}; const byRisk = {}; const byCompany = {}; const byLocation = {}; const byMonth = {};
  for (const c of cards) {
    byStatus[c.status] = (byStatus[c.status] || 0) + 1;
    byType[c.observation_type] = (byType[c.observation_type] || 0) + 1;
    byRisk[c.risk_class] = (byRisk[c.risk_class] || 0) + 1;
    byCompany[c.company] = (byCompany[c.company] || 0) + 1;
    byLocation[c.location] = (byLocation[c.location] || 0) + 1;
    const m = iso(c.observed_on).slice(0, 7);
    byMonth[m] = (byMonth[m] || 0) + 1;
  }
  const live = actions.filter((a) => a.status !== 'cancelada');
  const open = live.filter((a) => a.status === 'pendente' || a.status === 'em_andamento');
  const overdue = open.filter((a) => iso(a.due_date) < today);
  const done = live.filter((a) => a.status === 'concluida');
  const onTime = done.filter((a) => a.executed_at && iso(a.executed_at) <= iso(a.due_date));
  return {
    cards: { total: cards.length, open: cards.length - (byStatus.encerrado || 0), closed: byStatus.encerrado || 0,
      pendingRisk: cards.filter((c) => c.risk_class === 'pendente').length, byStatus, byType, byRisk, byCompany, byLocation, byMonth },
    actions: { total: live.length, open: open.length, overdue: overdue.length, done: done.length,
      onTimePct: done.length ? Math.round((onTime.length / done.length) * 1000) / 10 : null },
  };
}
export const overdueActions = (actions, today) => actions
  .filter((a) => (a.status === 'pendente' || a.status === 'em_andamento') && iso(a.due_date) < today)
  .sort((a, b) => iso(a.due_date).localeCompare(iso(b.due_date)));
export const daysLate = (due, today) => Math.round((Date.parse(`${iso(today)}T12:00:00Z`) - Date.parse(`${iso(due)}T12:00:00Z`)) / 86400000);

// ---------------------------------------------------------------- risco
// matrix = { probability: [{code,label}], severity: [{code,label}], cells: { "p|s": "risk_code" } }
export function riskFromMatrix(matrix, p, s) {
  if (!p || !s) return null;
  return matrix?.cells?.[`${p}|${s}`] || null;
}

// O que o perfil pode fazer com o cartão (a decisão final é do banco; aqui só mostra/esconde botões)
// Quem recebeu o cartão direcionado: a pessoa, ou (sem pessoa) quem é do departamento
export function isAssignee(card, me, myDept) {
  return card.assigned_email ? card.assigned_email === me : !!(card.assigned_department && myDept && card.assigned_department === myDept);
}
export function allowed(card, role, me, actions = [], myDept = null) {
  const qsms = role === 'qsms' || role === 'admin';
  const assignee = isAssignee(card, me, myDept);
  const owner = card.filled_by_email === me || card.observer_email === me;
  const closed = card.status === 'encerrado';
  const myActions = actions.filter((a) => a.responsible_email === me);
  const openActions = actions.filter((a) => a.status === 'pendente' || a.status === 'em_andamento').length;
  return {
    edit: !closed && (qsms || (owner && card.status === 'aberto')),
    analyse: qsms && card.status === 'aberto',
    classify: qsms && !closed,
    addAction: (qsms || assignee) && !closed,
    manageActions: (qsms || assignee) && !closed,
    direct: qsms && !closed,
    actionTaken: !closed && (qsms || assignee || myActions.length > 0),
    addPhoto: !closed && (qsms || owner),
    close: qsms && !closed && openActions === 0,
    reopen: qsms && closed,
    comment: true,
  };
}
