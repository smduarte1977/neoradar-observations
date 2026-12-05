// Configurar campos e colunas (perfil Administrador). Sem alterar código:
// - criar campos (texto curto/longo, número, data, seleção única/múltipla, sim/não, usuário, arquivo/foto);
// - nome, tipo, categoria, opções de lista, obrigatoriedade por etapa e por tipo de observação, leitura/edição por perfil;
// - onde aparece (abertura, tratativa, tabela, filtros, exportação) e ordem das colunas independente do formulário;
// - rascunho → prévia → publicação; renomear ou desativar preserva os dados (campos publicados não podem ser apagados).
// Também: listas (empresas, unidades, locais, tipos, classes de risco e listas dos campos) e matriz de risco/protocolo.
import { h, clear, t, toast, modal, confirm } from '../ui.js';
import { rpc, state, loadConfig, loadOptions, loadSettings, loadPeople } from '../db.js';
import { axisLabel } from '../matriz.js';
import { fieldsOf, newField, configErrors, moveField, FIELD_TYPES, CATEGORIES, PLACES, STAGES, ROLES, LOCKED_OPEN, formFields, tableColumns } from '../obs-rules.js';
import { fieldLabel, actionError, TYPE_LABEL, CATEGORY_LABEL, PLACE_LABEL, STAGE_LABEL, ROLE_LABEL, optionsOf, optLabel, PRODUCT } from '../obs-ui.js';
import { renderField, photoPicker } from '../campos.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

export async function render(el, _p, query) {
  await Promise.all([loadConfig(true), loadOptions(true), loadSettings(true)]);
  const tab = query.get('aba') || 'campos';
  const tabs = h('div', { class: 'abas' }, [['campos', t('Fields and columns')], ['listas', t('Lists')], ['pessoas', t('People and departments')], ['risco', t('Risk matrix and protocol')]]
    .map(([k, l]) => h('a', { class: `aba ${k === tab ? 'ativa' : ''}`, href: `#/config?aba=${k}` }, l)));
  const body = h('div');
  clear(el, h('header', { class: 'pag-topo' }, h('div', {}, h('p', { class: 'label' }, `${PRODUCT()} · ${state.unit.name}`), h('h1', {}, t('Configure fields and columns')))), tabs, body);
  if (tab === 'listas') return lists(body, query);
  if (tab === 'pessoas') return peopleTab(body);
  if (tab === 'risco') return risk(body);
  return fields(body);
}

// ================================================================ campos e colunas
function fields(el) {
  const published = state.config.config;
  let cfg = clone(state.draft?.config || published);
  let dirty = false;
  const R = ROLE_LABEL(); const P = PLACE_LABEL(); const S = STAGE_LABEL(); const C = CATEGORY_LABEL(); const TY = TYPE_LABEL();
  const status = h('div', { class: 'aviso aviso-info' });
  const formList = h('div');
  const colList = h('div');

  const paintStatus = () => clear(status,
    h('span', {}, state.draft ? t('Draft version {v} not published yet. People still see version {p}.', { v: state.draft.version, p: state.config.version })
      : t('Published version {v}. Changes go to a draft first.', { v: state.config.version }), dirty ? h('b', {}, ` · ${t('unsaved changes')}`) : null));

  const change = (next) => { cfg = next; dirty = true; paint(); };
  const upd = (key, patch) => change({ ...cfg, fields: fieldsOf(cfg).map((f) => (f.key === key ? { ...f, ...patch } : f)) });

  function row(f) {
    const locked = LOCKED_OPEN.includes(f.key);
    const publishedField = fieldsOf(published).some((x) => x.key === f.key);
    return h('div', { class: `campo-cfg ${f.active === false ? 'inativo' : ''}` },
      h('div', { class: 'campo-cfg-ordem' },
        h('button', { class: 'btn-icone', type: 'button', 'aria-label': t('Move up'), disabled: locked, onclick: () => change(moveField(cfg, f.key, -1, 'form_order', (x) => !x.system)) }, '▲'),
        h('button', { class: 'btn-icone', type: 'button', 'aria-label': t('Move down'), disabled: locked, onclick: () => change(moveField(cfg, f.key, 1, 'form_order', (x) => !x.system)) }, '▼')),
      h('div', { class: 'campo-cfg-nome' },
        h('b', {}, fieldLabel(f)), h('small', { class: 'muted' }, ` ${f.key}`),
        h('div', { class: 'selos' },
          h('span', { class: 'selo' }, f.builtin ? t('Built-in') : (TY[f.type] || f.type)),
          h('span', { class: 'selo' }, C[f.category] || f.category || '—'),
          f.active === false ? h('span', { class: 'selo selo-perigo' }, t('Inactive')) : null,
          locked ? h('span', { class: 'selo selo-info' }, t('Required at opening (fixed)')) : null,
          ...(f.required?.stages || []).filter(() => !locked).map((s) => h('span', { class: 'selo selo-alerta' }, `${t('Required')}: ${S[s]}${f.required?.types?.length ? ` (${f.required.types.map((x) => optLabel('observation_type', x)).join(', ')})` : ''}`)),
          f.perms?.read?.length ? h('span', { class: 'selo' }, `${t('Read')}: ${f.perms.read.map((x) => R[x]).join(', ')}`) : null,
          f.perms?.edit?.length ? h('span', { class: 'selo' }, `${t('Edit')}: ${f.perms.edit.map((x) => R[x]).join(', ')}`) : null),
        h('div', { class: 'lugares' }, PLACES.map((p) => h('label', { class: 'campo-check' },
          h('input', { type: 'checkbox', checked: !!f.show?.[p], disabled: (locked && p === 'open') || (f.system && ['open', 'treatment'].includes(p)),
            onchange: (e) => upd(f.key, { show: { ...f.show, [p]: e.target.checked } }) }), h('span', {}, P[p]))))),
      h('div', { class: 'campo-cfg-acoes' },
        h('button', { class: 'btn btn-peq', type: 'button', onclick: () => editField(f) }, t('Edit')),
        !locked && !f.system ? h('button', { class: 'btn btn-peq', type: 'button', onclick: () => upd(f.key, { active: f.active === false }) }, f.active === false ? t('Activate') : t('Deactivate')) : null,
        !f.builtin && !publishedField ? h('button', { class: 'btn btn-peq btn-perigo', type: 'button', onclick: () => change({ ...cfg, fields: fieldsOf(cfg).filter((x) => x.key !== f.key) }) }, t('Delete')) : null));
  }

  function paint() {
    paintStatus();
    const list = fieldsOf(cfg).filter((f) => !f.system).sort((a, b) => (a.form_order ?? 99) - (b.form_order ?? 99));
    clear(formList, list.map(row));
    const cols = fieldsOf(cfg).filter((f) => f.show?.table && f.active !== false).sort((a, b) => (a.table_order ?? 99) - (b.table_order ?? 99));
    clear(colList, cols.length ? h('ol', { class: 'colunas-ordem' }, cols.map((f) => h('li', {},
      h('span', {}, fieldLabel(f)),
      h('span', {},
        h('button', { class: 'btn-icone', type: 'button', 'aria-label': t('Move left'), onclick: () => change(moveField(cfg, f.key, -1, 'table_order', (x) => x.show?.table && x.active !== false)) }, '▲'),
        h('button', { class: 'btn-icone', type: 'button', 'aria-label': t('Move right'), onclick: () => change(moveField(cfg, f.key, 1, 'table_order', (x) => x.show?.table && x.active !== false)) }, '▼'))))) : h('p', { class: 'muted' }, t('No columns.')));
  }

  function editField(f) {
    const locked = LOCKED_OPEN.includes(f.key);
    const isPub = fieldsOf(published).some((x) => x.key === f.key);
    const name = h('input', { type: 'text', value: f.label || '', maxlength: 120 });
    const i18n = ['en', 'es', 'no'].map((l) => [l, h('input', { type: 'text', value: f.label_i18n?.[l] || '', placeholder: l.toUpperCase() })]);
    const type = h('select', { disabled: f.builtin || isPub }, FIELD_TYPES.map((x) => h('option', { value: x, selected: x === f.type }, TY[x])));
    const cat = h('select', {}, CATEGORIES.map((x) => h('option', { value: x, selected: x === f.category }, C[x])));
    const help = h('input', { type: 'text', value: f.help || '', maxlength: 200 });
    const chk = (vals, list, label, dis) => h('div', { class: 'checks' }, list.map(([v, l]) => h('label', { class: 'campo-check' },
      h('input', { type: 'checkbox', value: v, checked: vals.includes(v), disabled: dis }), h('span', {}, l))), label ? h('small', { class: 'muted' }, label) : null);
    const stages = chk(f.required?.stages || [], STAGES.map((s) => [s, S[s]]), locked ? t('Fields 1 to 6 are always required at opening.') : null, false);
    const types = chk(f.required?.types || [], optionsOf('observation_type').map((o) => [o.code, optLabel('observation_type', o.code)]), t('None checked = required for every type.'));
    const read = chk(f.perms?.read || [], ROLES.map((x) => [x, R[x]]), t('None checked = every profile reads it.'));
    const edit = chk(f.perms?.edit || [], ROLES.map((x) => [x, R[x]]), t('None checked = QSMS, and the author while the card is Open.'));
    const vals = (box) => [...box.querySelectorAll('input:checked')].map((i) => i.value);
    const campo = (label, input) => h('div', { class: 'campo' }, h('label', {}, label), input);
    let m;
    const save = h('button', { class: 'btn btn-primario', type: 'button', onclick: () => {
      if (!name.value.trim()) return toast(t('Fill in the name.'), 'erro');
      const label_i18n = Object.fromEntries(i18n.filter(([, i]) => i.value.trim()).map(([l, i]) => [l, i.value.trim()]));
      const tp = type.value;
      upd(f.key, { label: name.value.trim(), label_i18n, category: cat.value, help: help.value.trim() || undefined,
        type: f.builtin || isPub ? f.type : tp,
        options_list: ['select', 'multiselect'].includes(tp) && !f.builtin ? (f.options_list || `field:${f.key}`) : f.options_list,
        required: { stages: vals(stages), types: vals(types) }, perms: { read: vals(read), edit: vals(edit) } });
      m.close();
    } }, t('Apply to draft'));
    m = modal(`${t('Field')}: ${fieldLabel(f)}`, h('div', { class: 'form' }, h('div', { class: 'form-grade' },
      campo(t('Name'), name), campo(t('Name in other languages (optional)'), h('div', { class: 'linha-3' }, i18n.map(([, i]) => i))),
      h('div', { class: 'campo meia' }, h('label', {}, t('Data type')), type, isPub && !f.builtin ? h('small', {}, t('The type of a published field does not change.')) : null),
      h('div', { class: 'campo meia' }, h('label', {}, t('Category')), cat),
      campo(t('Help text'), help),
      campo(t('Required in the stages'), stages), campo(t('Required only for these types'), types),
      campo(t('Who can read'), read), campo(t('Who can edit'), edit),
      ['select', 'multiselect'].includes(f.type) && !f.builtin ? h('p', { class: 'campo muted' }, t('The options of this list are edited in the Lists tab.'),
        ' ', h('a', { href: `#/config?aba=listas&lista=${encodeURIComponent(f.options_list || `field:${f.key}`)}` }, t('Open list'))) : null),
      h('div', { class: 'acoes' }, save)), { width: '760px' });
  }

  const addField = () => {
    const name = h('input', { type: 'text', maxlength: 120, placeholder: t('E.g.: Work shift') });
    const type = h('select', {}, FIELD_TYPES.map((x) => h('option', { value: x }, TY[x])));
    const cat = h('select', {}, CATEGORIES.map((x) => h('option', { value: x }, C[x])));
    let m;
    m = modal(t('New field'), h('div', { class: 'form' }, h('div', { class: 'form-grade' },
      h('div', { class: 'campo' }, h('label', {}, t('Name')), name),
      h('div', { class: 'campo meia' }, h('label', {}, t('Data type')), type),
      h('div', { class: 'campo meia' }, h('label', {}, t('Category')), cat)),
      h('div', { class: 'acoes' }, h('button', { class: 'btn btn-primario', type: 'button', onclick: () => {
        if (!name.value.trim()) return toast(t('Fill in the name.'), 'erro');
        const f = newField(name.value, type.value, cfg, { category: cat.value });
        change({ ...cfg, fields: [...fieldsOf(cfg), f] });
        m.close();
        editField(f);
      } }, t('Add field')))));
  };

  const saveDraft = async () => {
    const errs = configErrors(cfg, published);
    if (errs.length) return toast(t('Check the configuration: {list}', { list: errs.map((e) => `${e.code}${e.key ? ` (${e.key})` : ''}`).join(', ') }), 'erro');
    try {
      await rpc('obs_config_save_draft', { p_unit: state.unit.id, p_config: cfg });
      await loadConfig(true); dirty = false; paint(); toast(t('Draft saved.'));
      return true;
    } catch (e) { toast(actionError(e), 'erro'); return false; }
  };

  const preview = () => {
    const d = { photos: [], custom: {} };
    const grid = h('div', { class: 'form-grade' });
    const pf = (f) => photoPicker(d.photos, { kind: f.key === 'photos' ? 'observation' : 'field', field: f.key === 'photos' ? null : f.key });
    const paintP = () => grid.replaceChildren(...formFields(cfg, 'open').filter((f) => f.key !== 'action_taken').map((f) => renderField(f, d, { stage: 'open', onTypeChange: paintP, photos: { render: pf } })));
    paintP();
    const cols = tableColumns(cfg).map(fieldLabel);
    modal(t('Preview (not published)'), h('div', {},
      h('div', { class: 'aviso aviso-alerta' }, t('Preview of the opening form with this configuration. Nothing is saved.')),
      h('div', { class: 'form' }, grid),
      h('h3', { class: 'sub-h' }, t('Table columns')), h('p', {}, cols.join(' · '))), { width: '820px' });
  };

  el.append(status,
    h('div', { class: 'pag-acoes barra-acoes' },
      h('button', { class: 'btn', type: 'button', onclick: addField }, `+ ${t('New field')}`),
      h('button', { class: 'btn', type: 'button', onclick: preview }, t('Preview')),
      h('button', { class: 'btn', type: 'button', onclick: saveDraft }, t('Save draft')),
      h('button', { class: 'btn btn-primario', type: 'button', onclick: async () => {
        if (dirty && !(await saveDraft())) return;
        if (!state.draft) return toast(t('There is no draft to publish.'), 'erro');
        if (!(await confirm(t('Publish version {v}? Everyone will see the new form and columns right away.', { v: state.draft.version })))) return;
        try { const v = await rpc('obs_config_publish', { p_unit: state.unit.id }); await loadConfig(true); dirty = false; cfg = clone(state.config.config); paint(); toast(t('Version {v} published.', { v })); }
        catch (e) { toast(actionError(e), 'erro'); }
      } }, t('Publish')),
      state.draft ? h('button', { class: 'btn btn-perigo', type: 'button', onclick: async () => {
        if (!(await confirm(t('Discard the draft and return to the published version?'), { danger: true }))) return;
        try { await rpc('obs_config_discard_draft', { p_unit: state.unit.id }); await loadConfig(true); cfg = clone(published); dirty = false; paint(); }
        catch (e) { toast(actionError(e), 'erro'); }
      } }, t('Discard draft')) : null),
    h('div', { class: 'grade-config' },
      h('section', { class: 'cartao' }, h('h3', { class: 'sub-h' }, t('Form fields (order of the opening and treatment)')), formList),
      h('section', { class: 'cartao' }, h('h3', { class: 'sub-h' }, t('Order of the table columns')),
        h('p', { class: 'muted small' }, t('Independent of the form order. Check “Table” on a field to show it as a column.')), colList)));
  paint();
}

// ================================================================ pessoas e departamentos
// O perfil (observador, QSMS, administrador) vem do login central; aqui só o departamento de cada pessoa,
// usado para direcionar cartões e ações (ex.: Máquinas → Chefe de Máquinas e equipe).
async function peopleTab(el) {
  const box = h('div');
  const paint = async () => {
    await loadPeople(true);
    const deps = optionsOf('department');
    clear(box, h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela tabela-pessoas' },
      h('thead', {}, h('tr', {}, [t('Name'), t('Profile'), t('Department')].map((x) => h('th', {}, x)))),
      h('tbody', {}, (state.people || []).map((p) => h('tr', {},
        h('td', { 'data-rotulo': t('Name') }, p.name),
        h('td', { 'data-rotulo': t('Profile') }, ROLE_LABEL()[p.role] || p.role),
        h('td', { 'data-rotulo': t('Department') }, h('select', { 'aria-label': `${t('Department')}: ${p.name}`, onchange: async (e) => {
          try { await rpc('obs_member_set_department', { p_unit: state.unit.id, p_email: p.email, p_department: e.target.value || null }); toast(t('Saved.')); await paint(); }
          catch (ex) { toast(actionError(ex), 'erro'); }
        } }, h('option', { value: '' }, t('No department')), deps.map((o) => h('option', { value: o.code, selected: o.code === p.department }, optLabel('department', o.code)))))))))));
  };
  el.append(h('p', { class: 'muted small' }, t('The profile comes from the central access control. The department is used to direct cards and actions; the departments are edited in the Lists tab.')), box);
  await paint();
}

// ================================================================ listas
function lists(el, query) {
  const cfg = state.draft?.config || state.config.config;
  const base = [['company', t('Companies')], ['location_unit', t('Units (observed location)')], ['location', t('Specific locations')],
    ['observation_type', t('Types of observation')], ['risk_class', t('Risk classes')], ['department', t('Departments')]];
  const custom = fieldsOf(cfg).filter((f) => !f.builtin && ['select', 'multiselect'].includes(f.type)).map((f) => [f.options_list || `field:${f.key}`, `${t('Field')}: ${fieldLabel(f)}`]);
  const all = [...base, ...custom];
  const cur = query.get('lista') || 'observation_type';
  const tableBox = h('div');
  const paint = async () => {
    await loadOptions(true);
    const opts = optionsOf(cur, { all: true });
    clear(tableBox, opts.length ? h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela' },
      h('thead', {}, h('tr', {}, [t('Name'), t('Code'), t('Order'), t('Situation'), ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, opts.map((o) => h('tr', { class: o.active ? '' : 'inativo' },
        h('td', { 'data-rotulo': t('Name') }, o.label, Object.keys(o.label_i18n || {}).length ? h('small', { class: 'muted' }, ` (${Object.entries(o.label_i18n).map(([l, v]) => `${l}: ${v}`).join(' · ')})`) : null,
          o.meta?.close_without_action ? h('span', { class: 'selo selo-ok' }, t('Closes without action')) : null,
          o.meta?.unit ? h('span', { class: 'selo' }, optLabel('location_unit', o.meta.unit)) : null),
        h('td', { 'data-rotulo': t('Code') }, h('code', {}, o.code)),
        h('td', { 'data-rotulo': t('Order'), class: 'num' }, o.sort),
        h('td', { 'data-rotulo': t('Situation') }, o.active ? t('Active') : t('Inactive')),
        h('td', { class: 'acoes-cel' }, h('button', { class: 'btn btn-peq', onclick: () => optModal(cur, o, paint) }, t('Edit')),
          h('button', { class: 'btn btn-peq', onclick: () => saveOpt(cur, { ...o, active: !o.active }, paint) }, o.active ? t('Deactivate') : t('Activate')))))))) : h('div', { class: 'vazio' }, t('No items in this list yet.')));
  };
  el.append(
    h('div', { class: 'filtros' }, h('label', { class: 'filtro' }, h('span', {}, t('List')),
      h('select', { onchange: (e) => { location.hash = `#/config?aba=listas&lista=${encodeURIComponent(e.target.value)}`; } },
        all.map(([k, l]) => h('option', { value: k, selected: k === cur }, l)))),
      h('button', { class: 'btn btn-primario', type: 'button', onclick: () => optModal(cur, null, paint) }, `+ ${t('New item')}`)),
    h('p', { class: 'muted small' }, t('Deactivating an item hides it from new cards; old cards keep the value and the history.')),
    tableBox);
  paint();
}
async function saveOpt(list, o, after) {
  try {
    await rpc('obs_option_save', { p_unit: state.unit.id, p_id: o.id || null, p_list: list, p_code: o.code || null, p_label: o.label,
      p_label_i18n: o.label_i18n || {}, p_sort: Number(o.sort) || 0, p_active: o.active !== false, p_meta: o.meta || {} });
    toast(t('Saved.')); await after();
  } catch (e) { toast(actionError(e), 'erro'); }
}
function optModal(list, o, after) {
  const name = h('input', { type: 'text', value: o?.label || '', maxlength: 200 });
  const code = h('input', { type: 'text', value: o?.code || '', maxlength: 80, disabled: !!o, placeholder: t('automatic') });
  const sort = h('input', { type: 'number', value: o?.sort ?? (optionsOf(list, { all: true }).length + 1) });
  const i18n = ['en', 'es', 'no'].map((l) => [l, h('input', { type: 'text', value: o?.label_i18n?.[l] || '', placeholder: l.toUpperCase() })]);
  const meta = { ...(o?.meta || {}) };
  const unitSel = list === 'location' ? h('select', { onchange: (e) => { meta.unit = e.target.value || undefined; } }, h('option', { value: '' }, t('Any unit')),
    optionsOf('location_unit', { all: true }).map((u) => h('option', { value: u.code, selected: u.code === meta.unit }, optLabel('location_unit', u.code)))) : null;
  const good = list === 'observation_type' ? h('label', { class: 'campo-check' }, h('input', { type: 'checkbox', checked: !!meta.close_without_action, onchange: (e) => { meta.close_without_action = e.target.checked || undefined; } }),
    h('span', {}, t('Can be closed without a corrective action (e.g. good practice)'))) : null;
  const color = ['observation_type', 'risk_class'].includes(list) ? h('select', { onchange: (e) => { meta.color = e.target.value || undefined; } },
    [['', t('No color')], ['signal', t('Green')], ['amber', t('Amber')], ['alert', t('Red')], ['radar', t('Blue')]].map(([v, l]) => h('option', { value: v, selected: (meta.color || '') === v }, l))) : null;
  const campo = (label, input, half) => h('div', { class: `campo ${half ? 'meia' : ''}` }, h('label', {}, label), input);
  let m;
  m = modal(o ? t('Edit item') : t('New item'), h('div', { class: 'form' }, h('div', { class: 'form-grade' },
    campo(t('Name'), name), campo(t('Name in other languages (optional)'), h('div', { class: 'linha-3' }, i18n.map(([, i]) => i))),
    campo(t('Code'), code, true), campo(t('Order'), sort, true),
    unitSel ? campo(t('Unit'), unitSel, true) : null, color ? campo(t('Color'), color, true) : null, good ? h('div', { class: 'campo' }, good) : null),
    h('div', { class: 'acoes' }, h('button', { class: 'btn btn-primario', type: 'button', onclick: async () => {
      if (!name.value.trim()) return toast(t('Fill in the name.'), 'erro');
      await saveOpt(list, { id: o?.id, code: code.value.trim(), label: name.value.trim(), sort: sort.value, active: o ? o.active : true,
        label_i18n: Object.fromEntries(i18n.filter(([, i]) => i.value.trim()).map(([l, i]) => [l, i.value.trim()])), meta }, after);
      m.close();
    } }, t('Save')))));
}

// ================================================================ matriz de risco e protocolo
function risk(el) {
  const s = clone(state.settings);
  const m = s.risk_matrix && typeof s.risk_matrix === 'object' ? s.risk_matrix : {};
  m.probability = m.probability || [{ code: 'p1', label: t('Rare') }, { code: 'p2', label: t('Possible') }, { code: 'p3', label: t('Likely') }];
  m.severity = m.severity || [{ code: 's1', label: t('Minor') }, { code: 's2', label: t('Moderate') }, { code: 's3', label: t('Severe') }];
  m.cells = m.cells || {};
  const prefix = h('input', { type: 'text', value: s.protocol_prefix || 'OBS', maxlength: 8, pattern: '[A-Z0-9]{2,8}' });
  const mode = h('select', {}, [['categories', t('Categories (choose the class directly)')], ['matrix', t('Matrix (frequency × severity)')]].map(([v, l]) => h('option', { value: v, selected: s.risk_mode === v }, l)));
  const grid = h('div');
  const axisEditor = (axis, title) => h('div', { class: 'campo meia' }, h('label', {}, title),
    h('textarea', { rows: 4, oninput: (e) => {
      // mantém tradução e nota do nível que não mudou de nome
      const prev = m[axis] || [];
      m[axis] = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean).map((label, i) => {
        const old = prev.find((x) => x.label === label);
        return old ? { ...old, code: `${axis[0]}${i + 1}`, score: i + 1 } : { code: `${axis[0]}${i + 1}`, label, score: i + 1 };
      });
      paint();
    } }, m[axis].map((x) => x.label).join('\n')), h('small', {}, t('One level per line, from lowest to highest.')));
  const classes = optionsOf('risk_class');
  function paint() {
    clear(grid, h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela matriz' },
      h('thead', {}, h('tr', {}, h('th', {}, `${axisLabel('probability', m)} \\ ${axisLabel('severity', m)}`), m.severity.map((sv) => h('th', {}, sv.label)))),
      h('tbody', {}, m.probability.map((p) => h('tr', {}, h('th', {}, p.label), m.severity.map((sv) => h('td', {},
        h('select', { onchange: (e) => { m.cells[`${p.code}|${sv.code}`] = e.target.value || undefined; } }, h('option', { value: '' }, '—'),
          classes.map((c) => h('option', { value: c.code, selected: m.cells[`${p.code}|${sv.code}`] === c.code }, optLabel('risk_class', c.code))))))))))));
  }
  paint();
  el.append(h('section', { class: 'cartao' }, h('div', { class: 'form' }, h('div', { class: 'form-grade' },
    h('div', { class: 'campo meia' }, h('label', {}, t('Protocol prefix')), prefix, h('small', {}, t('Example: {p}-2026-0001', { p: prefix.value || 'OBS' }))),
    h('div', { class: 'campo meia' }, h('label', {}, t('How the QSMS classifies the risk')), mode),
    axisEditor('probability', t('Frequency levels')), axisEditor('severity', t('Severity levels'))),
    h('h3', { class: 'sub-h' }, t('Matrix result (risk class)')), grid,
    h('p', { class: 'muted small' }, t('The risk classes come from the Lists tab. “Pending evaluation” and “Not applicable” are always available.')),
    h('div', { class: 'acoes' }, h('button', { class: 'btn btn-primario', type: 'button', onclick: async () => {
      const px = prefix.value.trim().toUpperCase();
      if (!/^[A-Z0-9]{2,8}$/.test(px)) return toast(t('Prefix: 2 to 8 capital letters or digits.'), 'erro');
      try { await rpc('obs_settings_save', { p_unit: state.unit.id, p_prefix: px, p_risk_mode: mode.value, p_matrix: m }); await loadSettings(true); toast(t('Saved.')); }
      catch (e) { toast(actionError(e), 'erro'); }
    } }, t('Save'))))));
}
