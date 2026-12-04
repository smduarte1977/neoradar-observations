import { createClient } from '../lib/@supabase/supabase-js@2.49.4/index.esm.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// Sessão própria (chave separada dos outros sistemas que usam o mesmo projeto no mesmo domínio).
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { storageKey: 'nr-obs-card-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export async function q(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
export async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data;
}

// unit: { id, code, name }, role: observer | qsms | admin (obs_members, gravado pelo controle central de acessos)
export const state = { user: null, access: null, units: [], unit: null, role: null, options: null, config: null, people: null, settings: null };
export const role = () => state.role;
export const isQsms = () => ['qsms', 'admin'].includes(state.role);
export const isAdmin = () => state.role === 'admin';
export const myEmail = () => (state.user?.email || '').toLowerCase();
export const myDepartment = () => state.me?.department || null;
export const myName = () => state.me?.name || state.access?.name || state.user?.email || '';

export function resetUnitCache() { state.options = null; state.config = null; state.people = null; state.settings = null; }

// Listas configuráveis da unidade (inclui inativas: os cartões antigos continuam com o nome certo)
export async function loadOptions(force = false) {
  if (state.options && !force) return state.options;
  state.options = await q(sb.from('obs_options').select('id, list_key, code, label, label_i18n, sort, active, meta').eq('unit_id', state.unit.id).order('sort').order('label'));
  return state.options;
}
export async function loadConfig(force = false) {
  if (state.config && !force) return state.config;
  const rows = await q(sb.from('obs_field_configs').select('version, status, config, published_at, published_by, created_at, created_by').eq('unit_id', state.unit.id).in('status', ['published', 'draft']));
  state.config = rows.find((r) => r.status === 'published') || { version: 0, config: { fields: [] } };
  state.draft = rows.find((r) => r.status === 'draft') || null;
  return state.config;
}
export async function loadPeople(force = false) {
  if (state.people && !force) return state.people;
  state.people = await rpc('obs_people', { p_unit: state.unit.id });
  return state.people;
}
export async function loadSettings(force = false) {
  if (state.settings && !force) return state.settings;
  state.settings = (await q(sb.from('obs_settings').select('protocol_prefix, risk_mode, risk_matrix').eq('unit_id', state.unit.id).maybeSingle()))
    || { protocol_prefix: 'OBS', risk_mode: 'categories', risk_matrix: {} };
  return state.settings;
}
export async function loadBase(force = false) {
  await Promise.all([loadOptions(force), loadConfig(force), loadPeople(force), loadSettings(force)]);
}

export const loadCards = (scope) => rpc('obs_cards_query', { p_unit: state.unit.id, p_scope: scope });
export const loadActions = (scope) => rpc('obs_actions_query', { p_unit: state.unit.id, p_scope: scope });

// Link temporário (10 min) para ver uma foto do bucket privado
export async function signedUrl(path, seconds = 600) {
  const { data, error } = await sb.storage.from('obs-fotos').createSignedUrl(path, seconds);
  if (error) throw error;
  return data.signedUrl;
}
