// Meus cartões (observei, preenchi ou tenho ação) e Cartões da unidade (QSMS e Administrador).
// Busca por protocolo ou descrição, filtros, colunas na ordem configurada e exportação em Excel com os filtros atuais.
import { h, clear, t, table, downloadExcel, toast, errorMsg, fmt, todayISO } from '../ui.js';
import { state, role, loadCards, loadActions, isQsms } from '../db.js';
import { applyFilters, tableColumns, exportFields, filterFields, canReadField } from '../obs-rules.js';
import { PRODUCT, fieldLabel, fieldText, statusBadge, riskBadge, typeBadge, optionsOf, optLabel, readFilters, filtersQuery,
  STATUS_LABEL, ACTION_LABEL, personName } from '../obs-ui.js';
import { lang } from '../i18n.js';

export async function render(el, _params, query, ctx) {
  const scope = ctx.scope === 'unit' && isQsms() ? 'unit' : 'mine';
  const [cards, actions] = await Promise.all([loadCards(scope), loadActions(scope)]);
  const config = state.config.config;
  const r = role();
  const f = readFilters(query);
  const back = `#/${scope === 'unit' ? 'unidade' : 'meus'}`;

  const cols = tableColumns(config).filter((c) => canReadField(c, r)).map((c) => ({
    label: fieldLabel(c), cls: ['protocol', 'observed_on'].includes(c.key) ? 'num' : null,
    value: (card) => {
      if (c.key === 'status') return statusBadge(card.status);
      if (c.key === 'risk_class') return riskBadge(card.risk_class);
      if (c.key === 'observation_type') return typeBadge(card.observation_type);
      if (c.key === 'protocol') return h('b', { class: 'protocolo-cel' }, card.protocol);
      if (c.key === 'description') return h('span', { class: 'texto-curto', title: card.description }, card.description);
      if (c.key === 'photos') return card.photos ? `📷 ${card.photos}` : '';
      if (c.key === 'responsible') return h('span', {}, fieldText(c, card), card.actions_overdue ? h('span', { class: 'selo selo-acao-vencida' }, t('Overdue')) : null);
      return fieldText(c, card);
    },
  }));

  // ------------------------------------------------ filtros
  const go = (nf) => { location.hash = `${back}${filtersQuery(nf)}`; };
  const sel = (key, label, opts) => h('label', { class: 'filtro' }, h('span', {}, label),
    h('select', { onchange: (e) => go({ ...f, [key]: e.target.value || undefined }) },
      h('option', { value: '' }, t('All')), opts.map(([v, l]) => h('option', { value: v, selected: f[key] === v }, l))));
  const listOpts = (list) => optionsOf(list, { all: true }).map((o) => [o.code, optLabel(list, o.code)]);
  const respOpts = [...new Set(cards.flatMap((c) => c.responsibles || []))].map((e) => [e, personName(e)]).sort((a, b) => a[1].localeCompare(b[1]));
  const customFilters = filterFields(config).filter((x) => !x.builtin && canReadField(x, r) && ['select', 'multiselect', 'boolean', 'user'].includes(x.type));
  const search = h('input', { type: 'search', value: f.q || '', placeholder: t('Protocol or description'), 'aria-label': t('Search') });
  let st;
  search.addEventListener('input', () => { clearTimeout(st); st = setTimeout(() => go({ ...f, q: search.value || undefined }), 400); });
  const dateIn = (key, label) => h('label', { class: 'filtro' }, h('span', {}, label), h('input', { type: 'date', value: f[key] || '', onchange: (e) => go({ ...f, [key]: e.target.value || undefined }) }));
  const shown = (key) => filterFields(config).some((x) => x.key === key && canReadField(x, r));
  const filters = h('div', { class: 'filtros filtros-obs' },
    h('label', { class: 'filtro filtro-busca' }, h('span', {}, t('Search')), search),
    dateIn('from', t('From')), dateIn('to', t('To')),
    shown('company') ? sel('company', fieldLabel({ builtin: true, key: 'company' }), listOpts('company')) : null,
    shown('location') ? sel('location', fieldLabel({ builtin: true, key: 'location' }), listOpts('location')) : null,
    shown('observation_type') ? sel('type', fieldLabel({ builtin: true, key: 'observation_type' }), listOpts('observation_type')) : null,
    shown('risk_class') ? sel('risk', fieldLabel({ builtin: true, key: 'risk_class' }), [['pendente', optLabel('risk_class', 'pendente')], ...listOpts('risk_class'), ['nao_se_aplica', optLabel('risk_class', 'nao_se_aplica')]]) : null,
    shown('responsible') ? sel('responsible', t('Responsible'), respOpts) : null,
    shown('department') ? sel('department', fieldLabel({ builtin: true, key: 'department' }), listOpts('department')) : null,
    shown('status') ? sel('status', t('Status'), Object.entries(STATUS_LABEL())) : null,
    customFilters.map((x) => h('label', { class: 'filtro' }, h('span', {}, fieldLabel(x)),
      h('select', { onchange: (e) => go({ ...f, custom: { ...f.custom, [x.key]: e.target.value || undefined } }) },
        h('option', { value: '' }, t('All')),
        (x.type === 'boolean' ? [['true', t('Yes')], ['false', t('No')]]
          : x.type === 'user' ? (state.people || []).map((p) => [p.email, p.name])
          : listOpts(x.options_list)).map(([v, l]) => h('option', { value: v, selected: String(f.custom?.[x.key] ?? '') === v }, l))))),
    Object.keys(f).some((k) => k !== 'custom' && f[k]) || Object.values(f.custom || {}).some(Boolean)
      ? h('button', { class: 'btn btn-peq limpar', type: 'button', onclick: () => go({}) }, t('Clear filters')) : null);

  // booleanos de campos criados chegam como true/false
  const fc = { ...f, custom: Object.fromEntries(Object.entries(f.custom || {}).map(([k, v]) => [k, v === 'true' ? true : v === 'false' ? false : v])) };
  const list = applyFilters(cards, fc).map((c) => ({ ...c, _cls: c.actions_overdue ? 'linha-vencida' : '' }));

  const exportXlsx = async () => {
    try {
      const ef = exportFields(config).filter((x) => canReadField(x, r) && x.key !== 'photos');
      const ecols = ef.map((x) => ({ label: fieldLabel(x), value: (c) => fieldText(x, c) }));
      ecols.push({ label: t('Actions'), value: (c) => c.actions_total }, { label: t('Open actions'), value: (c) => c.actions_open },
        { label: t('Overdue actions'), value: (c) => c.actions_overdue }, { label: t('Photos'), value: (c) => c.photos });
      const ids = new Set(list.map((c) => c.id));
      const acts = actions.filter((a) => ids.has(a.card_id));
      const today = todayISO();
      const acols = [
        { label: t('Protocol'), value: (a) => a.protocol }, { label: '#', value: (a) => a.seq },
        { label: t('Action'), value: (a) => a.description }, { label: t('Responsible'), value: (a) => a.responsible_name || a.responsible_email },
        { label: t('Department'), value: (a) => (a.department ? optLabel('department', a.department) : '') },
        { label: t('Deadline'), value: (a) => fmt.date(a.due_date) },
        { label: t('Situation'), value: (a) => ((a.status === 'pendente' || a.status === 'em_andamento') && a.due_date < today ? `${ACTION_LABEL()[a.status]} (${t('Overdue')})` : ACTION_LABEL()[a.status]) },
        { label: t('Execution'), value: (a) => a.execution_text || '' }, { label: t('Executed by'), value: (a) => a.executed_by_name || '' },
        { label: t('Executed on'), value: (a) => (a.executed_at ? fmt.dateTime(a.executed_at) : '') }];
      await downloadExcel(`obs-card-${state.unit.code}-${todayISO()}`, [
        { name: t('Cards'), cols: ecols, rows: list }, { name: t('Actions'), cols: acols, rows: acts }]);
    } catch (e) { toast(errorMsg(e), 'erro'); }
  };

  const title = scope === 'unit' ? t('Unit cards') : t('My cards');
  clear(el,
    h('header', { class: 'pag-topo' },
      h('div', {}, h('p', { class: 'label' }, `${PRODUCT()} · ${state.unit.name}`), h('h1', {}, title),
        h('p', { class: 'sub' }, t('{n} card(s) · {a} action(s)', { n: list.length, a: list.reduce((s, c) => s + Number(c.actions_total || 0), 0) }))),
      h('div', { class: 'pag-acoes' },
        h('button', { class: 'btn', type: 'button', onclick: exportXlsx, disabled: !list.length }, t('Export Excel')),
        h('a', { class: 'btn btn-primario', href: '#/novo' }, `+ ${t('New observation card')}`))),
    filters,
    table(cols, list, {
      empty: cards.length ? t('No cards with these filters.') : (scope === 'mine' ? t('You have no cards yet. Use “New observation card”.') : t('No cards in this unit yet.')),
      onClick: (c) => { location.hash = `#/cartao/${c.id}?de=${scope === 'unit' ? 'unidade' : 'meus'}`; },
    }));
  void lang;
}
