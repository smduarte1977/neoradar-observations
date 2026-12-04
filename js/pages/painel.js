// Painel de indicadores. Cartões e ações são contados separadamente. QSMS/Admin veem a unidade; os demais, os próprios.
import { h, clear, t, fmt, todayISO } from '../ui.js';
import { state, isQsms, loadCards, loadActions } from '../db.js';
import { summarize, overdueActions, daysLate, applyFilters } from '../obs-rules.js';
import { PRODUCT, STATUS_LABEL, optLabel, readFilters, filtersQuery } from '../obs-ui.js';

export async function render(el, _p, query) {
  const scope = isQsms() ? 'unit' : 'mine';
  const [cards0, actions0] = await Promise.all([loadCards(scope), loadActions(scope)]);
  const f = readFilters(query);
  const today = todayISO();
  const cards = applyFilters(cards0, { from: f.from, to: f.to });
  const ids = new Set(cards.map((c) => c.id));
  const actions = actions0.filter((a) => ids.has(a.card_id));
  const s = summarize(cards, actions, today);
  const go = (nf) => { location.hash = `#/painel${filtersQuery(nf)}`; };
  const link = (extra) => `#/${scope === 'unit' ? 'unidade' : 'meus'}${filtersQuery({ from: f.from, to: f.to, ...extra })}`;

  const kpi = (label, n, cls, sub, href) => h(href ? 'a' : 'div', { class: `kpi ${cls || ''}`, href }, h('span', {}, label), h('b', {}, n ?? '—'), sub ? h('small', {}, sub) : null);
  const bars = (title, obj, list, keyFilter) => {
    const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...entries.map((e) => e[1]));
    return h('section', { class: 'cartao' }, h('h3', { class: 'sub-h' }, title),
      entries.length ? entries.map(([k, n]) => h('a', { class: 'barra-linha', href: keyFilter ? link({ [keyFilter]: k }) : null },
        h('span', {}, list === 'status' ? STATUS_LABEL()[k] : optLabel(list, k)),
        h('div', { class: 'barra' }, h('i', { style: `width:${Math.round((n / max) * 100)}%` })), h('b', {}, n))) : h('p', { class: 'muted' }, t('No data.')));
  };
  const months = Object.entries(s.cards.byMonth).sort().slice(-12);
  const maxM = Math.max(1, ...months.map((m) => m[1]));
  const od = overdueActions(actions, today).slice(0, 8);

  clear(el,
    h('header', { class: 'pag-topo' }, h('div', {}, h('p', { class: 'label' }, `${PRODUCT()} · ${state.unit.name}`), h('h1', {}, t('Indicators')),
      h('p', { class: 'sub' }, scope === 'unit' ? t('All cards of the unit') : t('Your cards and the actions assigned to you')))),
    h('div', { class: 'filtros' },
      h('label', { class: 'filtro' }, h('span', {}, t('From')), h('input', { type: 'date', value: f.from || '', onchange: (e) => go({ ...f, from: e.target.value || undefined }) })),
      h('label', { class: 'filtro' }, h('span', {}, t('To')), h('input', { type: 'date', value: f.to || '', onchange: (e) => go({ ...f, to: e.target.value || undefined }) }))),
    h('h2', { class: 'secao-titulo' }, t('Cards')),
    h('div', { class: 'kpis' },
      kpi(t('Cards'), s.cards.total, '', null, link({})),
      kpi(t('Not closed'), s.cards.open, 'alerta', null, null),
      kpi(t('Closed'), s.cards.closed, 'ok', null, link({ status: 'encerrado' })),
      kpi(t('Pending evaluation'), s.cards.pendingRisk, s.cards.pendingRisk ? 'perigo' : '', t('risk not classified'), link({ risk: 'pendente' }))),
    h('h2', { class: 'secao-titulo' }, t('Actions')),
    h('div', { class: 'kpis' },
      kpi(t('Actions'), s.actions.total),
      kpi(t('Open actions'), s.actions.open, 'alerta'),
      kpi(t('Overdue actions'), s.actions.overdue, s.actions.overdue ? 'perigo' : 'ok', null, '#/acoes'),
      kpi(t('Completed on time'), s.actions.onTimePct === null ? '—' : `${String(s.actions.onTimePct).replace('.', ',')}%`, '', t('{n} completed', { n: s.actions.done }))),
    h('div', { class: 'grade-painel' },
      h('section', { class: 'cartao' }, h('h3', { class: 'sub-h' }, t('Cards per month')),
        months.length ? h('div', { class: 'meses' }, months.map(([m, n]) => h('div', { class: 'mes' }, h('em', {}, n),
          h('b', { style: `height:${Math.round((n / maxM) * 100)}%` }), h('span', {}, `${m.slice(5)}/${m.slice(2, 4)}`)))) : h('p', { class: 'muted' }, t('No data.'))),
      bars(t('By status'), s.cards.byStatus, 'status', 'status'),
      bars(t('By type of observation'), s.cards.byType, 'observation_type', 'type'),
      bars(t('By risk classification'), s.cards.byRisk, 'risk_class', 'risk'),
      bars(t('By company'), s.cards.byCompany, 'company', 'company'),
      bars(t('By location'), s.cards.byLocation, 'location', 'location')),
    h('section', { class: 'cartao' }, h('div', { class: 'cartao-topo' }, h('h3', { class: 'sub-h' }, t('Overdue actions')), h('a', { class: 'btn btn-peq', href: '#/acoes' }, t('See all'))),
      od.length ? od.map((a) => h('a', { class: 'linha-acao', href: `#/cartao/${a.card_id}?de=painel` }, h('b', {}, a.protocol), h('span', {}, a.description),
        h('span', {}, a.responsible_name || a.responsible_email), h('span', { class: 'selo selo-acao-vencida' }, t('{n} day(s) late', { n: daysLate(a.due_date, today) })))) : h('p', { class: 'muted' }, t('No overdue actions.'))));
  void fmt;
}
