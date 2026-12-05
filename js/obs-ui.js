// Peças de tela do OBS Card: nomes, selos, rótulos de listas e campos, filtros no endereço e mensagens de erro.
import { h, t, fmt } from './ui.js';
import { lang } from './i18n.js';
import { state } from './db.js';

export const PRODUCT = () => t('Observation Cards');

export const STATUS_LABEL = () => ({
  aberto: t('Open'), em_analise: t('Under analysis'), em_tratativa: t('Being treated'),
  aguardando_verificacao: t('Awaiting verification'), encerrado: t('Closed'),
});
export const ACTION_LABEL = () => ({ pendente: t('Pending'), em_andamento: t('In progress'), concluida: t('Done'), cancelada: t('Cancelled') });
export const ROLE_LABEL = () => ({ observer: t('Observer'), qsms: 'QSMS', admin: t('Administrator') });
export const CATEGORY_LABEL = () => ({ identificacao: t('Identification'), observacao: t('Observation'), risco: t('Risk'), tratativa: t('Treatment'), evidencias: t('Evidence') });
export const TYPE_LABEL = () => ({
  text: t('Short text'), textarea: t('Long text'), number: t('Number'), date: t('Date'), select: t('Single choice'),
  multiselect: t('Multiple choice'), boolean: t('Yes/No'), user: t('User'), file: t('File or photo'),
});
export const PLACE_LABEL = () => ({ open: t('Opening'), treatment: t('Treatment'), table: t('Table'), filters: t('Filters'), export: t('Export') });
export const STAGE_LABEL = () => ({ open: t('Opening'), treatment: t('Treatment'), close: t('Closing') });

export function statusBadge(status) {
  return h('span', { class: `selo selo-obs-${status}` }, STATUS_LABEL()[status] || status);
}
export function actionBadge(status, overdue = false) {
  return h('span', { class: `selo selo-acao-${overdue ? 'vencida' : status}` }, overdue ? t('Overdue') : (ACTION_LABEL()[status] || status));
}

// Rótulo de um item de lista no idioma da tela (cai no nome principal)
export function optLabel(list, code) {
  if (code === null || code === undefined || code === '') return '';
  if (list === 'risk_class' && code === 'pendente') return t('Pending evaluation');
  if (list === 'risk_class' && code === 'nao_se_aplica') return t('Not applicable');
  const o = (state.options || []).find((x) => x.list_key === list && x.code === code);
  if (!o) return code;
  return o.label_i18n?.[lang()] || o.label;
}
export const optionsOf = (list, { all = false } = {}) => (state.options || []).filter((o) => o.list_key === list && (all || o.active));
export const optColor = (list, code) => (state.options || []).find((x) => x.list_key === list && x.code === code)?.meta?.color || null;

export function riskBadge(code) {
  const c = code === 'pendente' ? 'pendente' : code === 'nao_se_aplica' ? 'na' : (optColor('risk_class', code) || 'neutro');
  return h('span', { class: `selo selo-risco-${c}` }, optLabel('risk_class', code));
}
export function typeBadge(code) {
  const c = optColor('observation_type', code) || 'neutro';
  return h('span', { class: `selo selo-tipo-${c}` }, optLabel('observation_type', code));
}

// Nome do campo no idioma da tela (nomes dos 12 campos internos vêm traduzidos; os criados usam label_i18n)
const BUILTIN = () => ({
  protocol: t('Protocol'), status: t('Status'), observed_on: t('Observation date'), observer_name: t('Name of the person who observed'),
  company: t('Company'), location: t('Observed location'), observation_type: t('Type of observation'), description: t('Description of the observation'),
  risk_text: t('Observed risk'), immediate_action: t('Immediate action'), suggestion: t('Suggestion to avoid or mitigate the risk'),
  action_taken: t('Action taken'), risk_class: t('Risk classification'), photos: t('Photos'), responsible: t('Responsible'),
  department: t('Directed to'), risk_severity: t('Severity'), risk_probability: t('Frequency'), evaluator: t('Card evaluator'),
});
export function fieldLabel(f) {
  if (!f) return '';
  if (f.label_i18n?.[lang()]) return f.label_i18n[lang()];
  if (f.builtin) {
    const b = BUILTIN()[f.key];
    // nome do campo interno renomeado pelo administrador: mostra o novo nome
    const DEFAULT_PT = { protocol: 'Protocolo', status: 'Status', observed_on: 'Data da observação', observer_name: 'Nome da pessoa que observou', company: 'Empresa', location: 'Local observado', observation_type: 'Tipo de observação', description: 'Descrição da observação', risk_text: 'Risco observado', immediate_action: 'Ação imediata', suggestion: 'Sugestão para evitar ou mitigar o risco', action_taken: 'Ação tomada', risk_class: 'Classificação do risco', photos: 'Fotografias', responsible: 'Responsável', department: 'Direcionado para' };
    if (f.label && DEFAULT_PT[f.key] && f.label !== DEFAULT_PT[f.key]) return f.label;
    return b || f.label;
  }
  return f.label;
}

// Valor de um campo como texto (tabela, exportação, PDF)
export function fieldText(f, card) {
  const k = f.key;
  if (k === 'protocol') return card.protocol;
  if (k === 'status') return STATUS_LABEL()[card.status] || card.status;
  if (k === 'observed_on') return fmt.date(card.observed_on);
  if (k === 'observer_name') return card.observer_name || '';
  if (k === 'company') return optLabel('company', card.company);
  if (k === 'location') return [optLabel('location_unit', card.location_unit), optLabel('location', card.location)].filter(Boolean).join(' · ');
  if (k === 'observation_type') return optLabel('observation_type', card.observation_type);
  if (k === 'risk_class') return optLabel('risk_class', card.risk_class);
  if (k === 'immediate_action') return card.no_immediate_action ? t('No immediate action was taken') : (card.immediate_action || '');
  if (k === 'photos') return card.photos ? String(card.photos) : '';
  if (k === 'responsible') return (card.responsibles || []).map(personName).join(', ');
  if (k === 'department') return assignedText(card);
  if (k === 'risk_severity') return matrixLevelLabel('severity', card.risk_severity);
  if (k === 'risk_probability') return matrixLevelLabel('probability', card.risk_probability);
  if (k === 'evaluator') return card.risk_classified_by ? personName(card.risk_classified_by) : '';
  if (f.builtin) return card[k] ?? '';
  const v = card.custom?.[k];
  if (v === undefined || v === null || v === '') return '';
  if (f.type === 'boolean') return v ? t('Yes') : t('No');
  if (f.type === 'date') return fmt.date(v);
  if (f.type === 'select') return optLabel(f.options_list, v);
  if (f.type === 'multiselect') return (Array.isArray(v) ? v : [v]).map((x) => optLabel(f.options_list, x)).join(', ');
  if (f.type === 'user') return personName(v);
  if (f.type === 'file') return Array.isArray(v) ? `${v.length}` : String(v);
  return String(v);
}
// "Máquinas (Chefe de Máquinas) · Chico" — departamento e pessoa para quem o cartão foi direcionado
export const assignedText = (card) => [card.assigned_department ? optLabel('department', card.assigned_department) : '', card.assigned_name || ''].filter(Boolean).join(' · ');
// Nome de um nível da matriz de risco (frequência/severidade) no idioma da tela
export function matrixLevelLabel(axis, code) {
  if (!code) return '';
  const lv = (state.settings?.risk_matrix?.[axis] || []).find((x) => x.code === code);
  return lv ? (lv.label_i18n?.[lang()] || lv.label || code) : code;
}
export const personName = (email) => (state.people || []).find((p) => p.email === email)?.name || email || '';

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const [route, ...params] = path.split('/').filter(Boolean);
  return { route, params, query: new URLSearchParams(query) };
}

export const FILTER_KEYS = { q: 'q', from: 'de', to: 'ate', company: 'empresa', location: 'local', type: 'tipo', risk: 'risco', responsible: 'resp', department: 'depto', status: 'status' };
export function readFilters(query) {
  const f = { custom: {} };
  for (const [k, p] of Object.entries(FILTER_KEYS)) { const v = query.get(p); if (v) f[k] = v; }
  for (const [k, v] of query.entries()) if (k.startsWith('c.') && v) f.custom[k.slice(2)] = v;
  return f;
}
export function filtersQuery(f, extra = {}) {
  const p = new URLSearchParams();
  for (const [k, n] of Object.entries(FILTER_KEYS)) if (f[k]) p.set(n, f[k]);
  for (const [k, v] of Object.entries(f.custom || {})) if (v) p.set(`c.${k}`, v);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

// Erros das funções do banco em texto para a pessoa
export function actionError(e) {
  const m = e?.message || String(e || '');
  const field = (m.match(/OBS_(?:REQUIRED|OPTION_INVALID|FIELD_INVALID):(\w+)/) || [])[1];
  const fl = () => { const f = (state.config?.config?.fields || []).find((x) => x.key === field); return f ? fieldLabel(f) : field; };
  if (/OBS_FORBIDDEN/.test(m)) return t('Your profile does not have permission for this action.');
  if (/OBS_NOT_FOUND/.test(m)) return t('Card not found.');
  if (/OBS_REQUIRED/.test(m)) return t('Fill in "{field}".', { field: fl() });
  if (/OBS_OPTION_INVALID/.test(m)) return t('Choose a valid option in "{field}".', { field: fl() });
  if (/OBS_DATE_INVALID/.test(m)) return t('Invalid date.');
  if (/OBS_CLOSED/.test(m)) return t('The card is closed. Reopen it to change.');
  if (/OBS_ACTIONS_OPEN/.test(m)) return t('There are actions not yet completed.');
  if (/OBS_CLOSE_JUSTIFY/.test(m)) return t('Write why the card can be closed without a corrective action.');
  if (/OBS_REOPEN_REASON/.test(m)) return t('Write the reason for reopening.');
  if (/OBS_RESPONSIBLE_INVALID/.test(m)) return t('Choose a responsible person from the list.');
  if (/OBS_STATUS_INVALID/.test(m)) return t('This status change is not allowed.');
  if (/OBS_FILE_TYPE/.test(m)) return t('File type not accepted. Use JPG, PNG, WEBP, HEIC or PDF.');
  if (/OBS_CONFIG_FIELD_REMOVED/.test(m)) return t('A published field cannot be deleted. Deactivate it instead.');
  if (/OBS_CONFIG_TYPE_CHANGED/.test(m)) return t('The data type of a published field cannot change.');
  if (/OBS_CONFIG/.test(m)) return t('Check the field configuration: {m}', { m: m.replace(/^.*OBS_CONFIG_/, '') });
  if (/OBS_CLIENT_ID_CONFLICT/.test(m)) return t('This submission belongs to another user. Start a new card.');
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return t('No connection to the server. Check the internet.');
  return m;
}
