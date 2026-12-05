// node --test tests/  (sem dependências)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formFields, tableColumns, missingOnOpen, openPayload, isRequired, slugKey, newField, configErrors, moveField,
  applyFilters, summarize, overdueActions, daysLate, riskFromMatrix, allowed, photoPath, canReadField, LOCKED_OPEN, uuid } from '../js/obs-rules.js';

// Configuração inicial igual à da migração (extraída do SQL para não divergir)
function seedConfig() {
  const sql = readFileSync(new URL('../supabase/migrations/20261204100100_obs_card_seed.sql', import.meta.url), 'utf8');
  const fields = [];
  for (const m of sql.matchAll(/jsonb_build_object\('key','(\w+)',(.*?)\)(?:,\n|\n\))/g)) {
    const s = m[0];
    const get = (k) => (s.match(new RegExp(`'${k}','([^']*)'`)) || [])[1];
    const bool = (k) => new RegExp(`'${k}',true`).test(s);
    const show = {};
    for (const p of ['open', 'treatment', 'table', 'filters', 'export']) show[p] = new RegExp(`'${p}',true`).test(s);
    const stages = (s.match(/'stages','(\[[^\]]*\])'/) || [])[1];
    fields.push({ key: m[1], label: get('label'), type: get('type'), category: get('category'), builtin: bool('builtin'), system: bool('system'),
      active: true, options_list: get('options_list'), show, form_order: Number((s.match(/'form_order',(\d+)/) || [])[1]),
      table_order: Number((s.match(/'table_order',(\d+)/) || [])[1]), required: { stages: JSON.parse(stages || '[]'), types: [] }, perms: {} });
  }
  return { fields };
}
const CFG = seedConfig();

test('configuração inicial: 12 campos da abertura na ordem fixa, descrição logo após o tipo', () => {
  const keys = formFields(CFG, 'open').map((f) => f.key);
  assert.deepEqual(keys, ['observed_on', 'observer_name', 'company', 'location', 'observation_type', 'description', 'risk_text', 'immediate_action', 'suggestion', 'photos']);
  const all = CFG.fields.filter((f) => !f.system).sort((a, b) => a.form_order - b.form_order).map((f) => f.key);
  assert.deepEqual(all, ['observed_on', 'observer_name', 'company', 'location', 'observation_type', 'description', 'risk_text', 'immediate_action', 'suggestion', 'action_taken', 'risk_class', 'photos']);
  assert.equal(all.indexOf('description'), all.indexOf('observation_type') + 1);
});

test('colunas da tabela seguem table_order, independente do formulário', () => {
  const cols = tableColumns(CFG).map((f) => f.key);
  assert.equal(cols[0], 'protocol'); assert.equal(cols[1], 'status');
  const moved = moveField(CFG, 'risk_class', -1, 'table_order', (x) => x.show?.table);
  const cols2 = tableColumns(moved).map((f) => f.key);
  assert.ok(cols2.indexOf('risk_class') < cols.indexOf('risk_class'));
  assert.deepEqual(formFields(moved, 'open').map((f) => f.key), formFields(CFG, 'open').map((f) => f.key), 'ordem do formulário não muda');
});

test('campos 1 a 6 obrigatórios na abertura e travados na ordem', () => {
  const d = { observed_on: '2026-12-04', observer_name: 'Ana', company: 'sayan', location_unit: 'bordo', location: 'conves', observation_type: 'boa_pratica', description: '' };
  assert.deepEqual(missingOnOpen(d, CFG), ['description']);
  assert.deepEqual(missingOnOpen({ ...d, description: 'x' }, CFG), []);
  assert.deepEqual(missingOnOpen({ ...d, location: null, description: 'x' }, CFG), ['location']);
  assert.deepEqual(missingOnOpen({ ...d, observer_name: '', observer_mode: 'me', description: 'x' }, CFG), [], '"Eu" usa o nome do login');
  assert.deepEqual(missingOnOpen({ ...d, observer_name: '', observer_mode: 'other', description: 'x' }, CFG), ['observer_name']);
  for (const k of LOCKED_OPEN) assert.ok(isRequired(CFG.fields.find((f) => f.key === k), 'open', 'x'));
  assert.ok(!LOCKED_OPEN.includes('company'), 'empresa não é obrigatória');
  const tried = moveField(CFG, 'description', -1, 'form_order', (x) => !x.system);
  assert.deepEqual(formFields(tried, 'open').map((f) => f.key), formFields(CFG, 'open').map((f) => f.key));
});

test('campo criado: obrigatório por etapa e por tipo de observação', () => {
  const f = newField('Turno de trabalho', 'select', CFG, { required: { stages: ['open'], types: ['condicao_insegura'] } });
  assert.equal(f.key, 'turno_de_trabalho'); assert.equal(f.options_list, 'field:turno_de_trabalho');
  const cfg = { fields: [...CFG.fields, f] };
  const d = { observed_on: '2026-12-04', observer_name: 'Ana', company: 'c', location_unit: 'u', location: 'l', description: 'x', custom: {} };
  assert.deepEqual(missingOnOpen({ ...d, observation_type: 'condicao_insegura' }, cfg), ['turno_de_trabalho']);
  assert.deepEqual(missingOnOpen({ ...d, observation_type: 'boa_pratica' }, cfg), []);
  assert.deepEqual(missingOnOpen({ ...d, observation_type: 'condicao_insegura', custom: { turno_de_trabalho: 'dia' } }, cfg), []);
  assert.equal(slugKey('Ação 1', ['acao_1']), 'acao_1_2');
  assert.equal(slugKey('123'), 'campo_123');
});

test('erros de configuração: campo publicado não some nem muda de tipo; 1 a 6 não desativam', () => {
  const f = newField('Turno', 'text', CFG);
  const pub = { fields: [...CFG.fields, f] };
  assert.deepEqual(configErrors(pub, pub), []);
  assert.ok(configErrors({ fields: CFG.fields }, pub).some((e) => e.code === 'removed' && e.key === 'turno'));
  assert.ok(configErrors({ fields: [...CFG.fields, { ...f, type: 'number' }] }, pub).some((e) => e.code === 'type_changed'));
  assert.ok(configErrors({ fields: CFG.fields.map((x) => (x.key === 'location' ? { ...x, active: false } : x)) }, CFG).some((e) => e.code === 'locked'));
  assert.ok(!configErrors({ fields: CFG.fields.map((x) => (x.key === 'company' ? { ...x, active: false } : x)) }, CFG).some((e) => e.code === 'locked'), 'empresa é opcional');
  assert.deepEqual(configErrors({ fields: [...CFG.fields, f, { ...f, key: 'turno_2' }].map((x) => (x.key === 'turno' ? { ...x, active: false, label: 'Turno antigo' } : x)) }, pub), [], 'renomear/desativar é permitido');
});

test('permissão de leitura do campo', () => {
  assert.ok(canReadField({ perms: {} }, 'observer'));
  assert.ok(!canReadField({ perms: { read: ['qsms', 'admin'] } }, 'observer'));
  assert.ok(canReadField({ perms: { read: ['qsms', 'admin'] } }, 'admin'));
});

test('payload de abertura: em nome de outra pessoa guarda o nome informado', () => {
  const me = { email: 'eu@x.com', name: 'Eu' };
  assert.equal(openPayload({ observer_mode: 'me', description: ' a ' }, me).observer_email, 'eu@x.com');
  const p = openPayload({ observer_mode: 'other', observer_name: 'João', no_immediate_action: true, immediate_action: 'x', description: 'd' }, me);
  assert.equal(p.observer_name, 'João'); assert.equal(p.observer_email, null); assert.equal(p.immediate_action, null); assert.equal(p.no_immediate_action, true);
});

test('caminho da foto é fixo por id (nova tentativa não duplica)', () => {
  const id = uuid();
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(photoPath('u', 'c', 'p1', 'image/jpeg'), 'u/c/p1.jpg');
  assert.equal(photoPath('u', 'c', 'p1', 'image/jpeg'), photoPath('u', 'c', 'p1', 'image/jpeg'));
  assert.equal(photoPath('u', 'c', 'p2', 'application/pdf'), 'u/c/p2.pdf');
});

const CARDS = [
  { id: '1', protocol: 'OBS-2026-0001', description: 'Corrimão solto', observed_on: '2026-11-03', company: 'sayan', location: 'conves', observation_type: 'condicao_insegura', risk_class: 'alto', status: 'em_tratativa', responsibles: ['a@x'], custom: { turno: 'dia' } },
  { id: '2', protocol: 'OBS-2026-0002', description: 'Luvas na cozinha', observed_on: '2026-12-01', company: 'sayan', location: 'cozinha', observation_type: 'boa_pratica', risk_class: 'pendente', status: 'encerrado', responsibles: [], custom: { turno: 'noite' } },
  { id: '3', protocol: 'OBS-2026-0003', description: 'Cabo no chão', observed_on: '2026-12-02', company: 'outra', location: 'oficina', observation_type: 'condicao_insegura', risk_class: 'medio', status: 'aberto', responsibles: ['b@x'], custom: {} },
];
test('busca por protocolo ou descrição e filtros', () => {
  assert.deepEqual(applyFilters(CARDS, { q: '0002' }).map((c) => c.id), ['2']);
  assert.deepEqual(applyFilters(CARDS, { q: 'cabo' }).map((c) => c.id), ['3']);
  assert.deepEqual(applyFilters(CARDS, { from: '2026-12-01', to: '2026-12-01' }).map((c) => c.id), ['2']);
  assert.deepEqual(applyFilters(CARDS, { company: 'sayan', type: 'condicao_insegura' }).map((c) => c.id), ['1']);
  assert.deepEqual(applyFilters(CARDS, { risk: 'pendente' }).map((c) => c.id), ['2']);
  assert.deepEqual(applyFilters(CARDS, { responsible: 'b@x' }).map((c) => c.id), ['3']);
  assert.deepEqual(applyFilters(CARDS, { status: 'encerrado' }).map((c) => c.id), ['2']);
  assert.deepEqual(applyFilters(CARDS, { location: 'oficina' }).map((c) => c.id), ['3']);
  assert.deepEqual(applyFilters(CARDS, { custom: { turno: 'noite' } }).map((c) => c.id), ['2']);
  assert.deepEqual(applyFilters(CARDS.map((c) => (c.id === '3' ? { ...c, departments: ['maquinas'] } : c)), { department: 'maquinas' }).map((c) => c.id), ['3']);
});

test('indicadores contam cartões e ações separadamente; vencidas', () => {
  const actions = [
    { card_id: '1', status: 'pendente', due_date: '2026-12-01' },
    { card_id: '1', status: 'concluida', due_date: '2026-12-10', executed_at: '2026-12-05T10:00:00Z' },
    { card_id: '3', status: 'em_andamento', due_date: '2026-12-20' },
    { card_id: '3', status: 'cancelada', due_date: '2026-11-01' },
    { card_id: '3', status: 'concluida', due_date: '2026-11-01', executed_at: '2026-11-03T10:00:00Z' },
  ];
  const s = summarize(CARDS, actions, '2026-12-04');
  assert.equal(s.cards.total, 3); assert.equal(s.cards.closed, 1); assert.equal(s.cards.open, 2); assert.equal(s.cards.pendingRisk, 1);
  assert.equal(s.actions.total, 4); assert.equal(s.actions.open, 2); assert.equal(s.actions.overdue, 1); assert.equal(s.actions.done, 2);
  assert.equal(s.actions.onTimePct, 50);
  assert.equal(overdueActions(actions, '2026-12-04').length, 1);
  assert.equal(daysLate('2026-12-01', '2026-12-04'), 3);
});

test('matriz de risco e botões por perfil', () => {
  const m = { cells: { 'p3|s3': 'critico', 'p1|s1': 'baixo' } };
  assert.equal(riskFromMatrix(m, 'p3', 's3'), 'critico'); assert.equal(riskFromMatrix(m, 'p2', 's1'), null);
  const card = { status: 'aberto', filled_by_email: 'o@x', observer_email: 'o@x' };
  assert.ok(allowed(card, 'observer', 'o@x').edit);
  assert.ok(!allowed(card, 'observer', 'o@x').close);
  assert.ok(!allowed({ ...card, status: 'em_analise' }, 'observer', 'o@x').edit);
  assert.ok(allowed(card, 'qsms', 'q@x').analyse);
  const acts = [{ responsible_email: 'r@x', status: 'pendente' }];
  assert.ok(!allowed({ ...card, status: 'em_tratativa' }, 'qsms', 'q@x', acts).close, 'não encerra com ação aberta');
  assert.ok(allowed({ ...card, status: 'em_tratativa' }, 'observer', 'r@x', acts).actionTaken, 'responsável registra ação tomada');
  assert.ok(allowed({ ...card, status: 'encerrado' }, 'qsms', 'q@x').reopen);
  // direcionado ao departamento: quem é do departamento distribui ações; com pessoa definida, só ela
  const dir = { ...card, status: 'em_analise', assigned_department: 'maquinas' };
  assert.ok(allowed(dir, 'observer', 'm@x', [], 'maquinas').addAction);
  assert.ok(!allowed(dir, 'observer', 'm@x', [], 'conves').addAction);
  assert.ok(!allowed({ ...dir, assigned_email: 'chefe@x' }, 'observer', 'm@x', [], 'maquinas').addAction);
  assert.ok(allowed({ ...dir, assigned_email: 'chefe@x' }, 'observer', 'chefe@x', [], null).addAction);
  assert.ok(allowed(dir, 'qsms', 'q@x').direct && !allowed(dir, 'observer', 'o@x').direct);
});
