// Lista de ações vencidas (prazo passado e não concluídas). QSMS/Admin: da unidade; demais: as suas e as dos seus cartões.
import { h, clear, t, fmt, table, todayISO, downloadExcel } from '../ui.js';
import { state, isQsms, loadActions } from '../db.js';
import { overdueActions, daysLate } from '../obs-rules.js';
import { PRODUCT, ACTION_LABEL, optLabel } from '../obs-ui.js';

export async function render(el) {
  const scope = isQsms() ? 'unit' : 'mine';
  const today = todayISO();
  const list = overdueActions(await loadActions(scope), today);
  const cols = [
    { label: t('Protocol'), value: (a) => h('b', {}, a.protocol), csv: (a) => a.protocol },
    { label: '#', value: (a) => a.seq, cls: 'num' },
    { label: t('Action'), value: (a) => a.description },
    { label: t('Responsible'), value: (a) => a.responsible_name || a.responsible_email },
    { label: t('Deadline'), value: (a) => fmt.date(a.due_date), cls: 'num' },
    { label: t('Days late'), value: (a) => daysLate(a.due_date, today), cls: 'num' },
    { label: t('Situation'), value: (a) => ACTION_LABEL()[a.status] },
    { label: t('Type of observation'), value: (a) => optLabel('observation_type', a.observation_type) },
    { label: t('Observed location'), value: (a) => optLabel('location', a.location) },
  ];
  clear(el,
    h('header', { class: 'pag-topo' }, h('div', {}, h('p', { class: 'label' }, `${PRODUCT()} · ${state.unit.name}`), h('h1', {}, t('Overdue actions')),
      h('p', { class: 'sub' }, t('{n} action(s) past the deadline', { n: list.length }))),
      h('div', { class: 'pag-acoes' }, h('button', { class: 'btn', disabled: !list.length, onclick: () => downloadExcel(`obs-acoes-vencidas-${today}`, [{ name: t('Overdue actions'), cols, rows: list }]) }, t('Export Excel')))),
    table(cols, list, { empty: t('No overdue actions.'), onClick: (a) => { location.hash = `#/cartao/${a.card_id}?de=acoes`; } }));
}
