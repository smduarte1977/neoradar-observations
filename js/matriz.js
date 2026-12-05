// Matriz de risco de referência (frequência × severidade): tabela colorida 5 × 5 com o nível de cada célula, a faixa
// e um exemplo. Aparece no alto do novo cartão, na classificação do QSMS e na página do cartão, para quem ainda não tem
// prática na classificação. Usa a matriz configurada na unidade (obs_settings.risk_matrix).
import { h, t } from './ui.js';
import { lang } from './i18n.js';
import { state } from './db.js';
import { optLabel, optColor } from './obs-ui.js';

// Nome de um nível da matriz ou de um eixo no idioma da tela
export const levelLabel = (lv) => (lv ? lv.label_i18n?.[lang()] || lv.label || lv.code : '');
export function matrixLevel(axis, code, matrix = state.settings?.risk_matrix) {
  return (matrix?.[axis] || []).find((x) => x.code === code) || null;
}
export const matrixLabel = (axis, code, matrix) => levelLabel(matrixLevel(axis, code, matrix)) || code || '';
export function axisLabel(axis, matrix = state.settings?.risk_matrix) {
  return matrix?.axis_labels?.[axis]?.[lang()] || (axis === 'probability' ? t('Frequency') : t('Severity'));
}
export const hasMatrix = (s = state.settings) =>
  s?.risk_mode === 'matrix' && (s.risk_matrix?.probability || []).length > 0 && (s.risk_matrix?.severity || []).length > 0;

// Explicação curta de cada nível padrão (só quando a matriz usa os códigos padrão p1..p5 / s1..s5)
const HINTS = () => ({
  p1: t('Only in exceptional circumstances.'), p2: t('Could happen, but is not expected.'), p3: t('Could happen sometimes.'),
  p4: t('Will probably happen.'), p5: t('Expected to happen; happens often.'),
  s1: t('No injury, damage or impact.'), s2: t('First aid or minor damage.'), s3: t('Medical treatment, restricted work or moderate damage.'),
  s4: t('Lost-time injury, major damage or environmental impact.'), s5: t('Fatality, permanent disability or major accident.'),
});

// Cor da célula: pelo código da classe (faixas padrão) ou pela cor da opção
function cellTone(code) {
  if (['sem_risco', 'baixo', 'medio', 'alto', 'critico'].includes(code)) return code;
  return optColor('risk_class', code) || 'neutro';
}

// opts: { open, highlight: { p, s }, onPick(p, s), example, storeKey }
export function riskMatrixGuide(opts = {}) {
  const matrix = state.settings?.risk_matrix;
  if (!hasMatrix()) return null;
  const P = matrix.probability; const S = [...matrix.severity].reverse(); // severidade mais alta no topo
  const hints = HINTS();
  const hi = opts.highlight || {};
  const cells = new Map();
  const score = (p, s) => (p.score ?? P.indexOf(p) + 1) * (s.score ?? matrix.severity.indexOf(s) + 1);

  const table = h('table', { class: 'matriz-tabela' },
    h('caption', { class: 'sr-only' }, `${axisLabel('probability')} × ${axisLabel('severity')}`),
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col', class: 'matriz-canto' }, h('span', {}, `${axisLabel('severity')} ↓`), h('span', {}, `${axisLabel('probability')} →`)),
      P.map((p) => h('th', { scope: 'col', title: hints[p.code] || '' }, h('b', {}, levelLabel(p)), h('small', {}, String(p.score ?? '')))))),
    h('tbody', {}, S.map((s) => h('tr', {},
      h('th', { scope: 'row', title: hints[s.code] || '' }, h('b', {}, levelLabel(s)), h('small', {}, String(s.score ?? ''))),
      P.map((p) => {
        const cls = matrix.cells?.[`${p.code}|${s.code}`] || '';
        const n = score(p, s);
        const name = optLabel('risk_class', cls).replace(/\s*\(.*\)\s*$/, '');
        const attrs = { class: `matriz-celula mx-${cellTone(cls)}${hi.p === p.code && hi.s === s.code ? ' marcada' : ''}`,
          title: `${levelLabel(p)} × ${levelLabel(s)} = ${n} → ${optLabel('risk_class', cls)}` };
        const inner = [h('b', {}, cls === 'sem_risco' ? '—' : String(n)), h('small', {}, name)];
        const td = opts.onPick
          ? h('td', {}, h('button', { type: 'button', ...attrs, 'aria-label': attrs.title, onclick: () => { opts.onPick(p.code, s.code); mark(p.code, s.code); } }, inner))
          : h('td', attrs, inner);
        cells.set(`${p.code}|${s.code}`, opts.onPick ? td.firstChild : td);
        return td;
      })))));
  function mark(p, s) { for (const [k, el] of cells) el.classList.toggle('marcada', k === `${p}|${s}`); }

  // Faixas: uma por classe usada na matriz, na ordem da lista
  const used = new Set(Object.values(matrix.cells || {}));
  const bands = (state.options || []).filter((o) => o.list_key === 'risk_class' && used.has(o.code)).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const legend = h('ul', { class: 'matriz-faixas' }, bands.map((o) => h('li', {}, h('span', { class: `matriz-amostra mx-${cellTone(o.code)}` }), optLabel('risk_class', o.code))));

  const defs = (axis, list) => (list.some((x) => hints[x.code]) ? h('div', { class: 'matriz-def' }, h('b', {}, axisLabel(axis)),
    h('dl', {}, list.map((x) => hints[x.code] ? [h('dt', {}, `${levelLabel(x)} (${x.score ?? ''})`), h('dd', {}, hints[x.code])] : null))) : null);

  const p3 = P[2] || P[0]; const s3 = matrix.severity[2] || matrix.severity[0];
  const exCls = matrix.cells?.[`${p3.code}|${s3.code}`];
  const example = opts.example !== false && exCls ? h('p', { class: 'matriz-exemplo' }, h('b', {}, `${t('Example')}: `),
    t('a wet floor without signs on a walkway. It could happen sometimes ({p}) and would cause an injury needing treatment ({s}): {n} → {cls}.',
      { p: levelLabel(p3), s: levelLabel(s3), n: score(p3, s3), cls: optLabel('risk_class', exCls) })) : null;

  const body = h('div', { class: 'matriz-corpo' },
    h('p', { class: 'muted' }, t('Risk level = frequency × severity. Find the row of the worst credible consequence and the column of how often it can happen; the cell gives the level and the class.')),
    h('div', { class: 'matriz-rolagem' }, table), legend, example,
    h('details', { class: 'matriz-mais' }, h('summary', {}, t('What each level means')), h('div', { class: 'matriz-defs' }, defs('probability', P), defs('severity', matrix.severity))));

  let open = opts.open !== false;
  if (opts.storeKey) { try { const v = localStorage.getItem(opts.storeKey); if (v !== null) open = v === '1'; } catch { /* sem armazenamento */ } }
  const box = h('details', { class: 'matriz-guia', open },
    h('summary', {}, h('span', { class: 'matriz-titulo' }, t('Risk matrix: how to classify')), h('small', { class: 'muted' }, ` · ${axisLabel('probability')} × ${axisLabel('severity')}`)),
    body);
  if (opts.storeKey) box.addEventListener('toggle', () => { try { localStorage.setItem(opts.storeKey, box.open ? '1' : '0'); } catch { /* sem armazenamento */ } });
  box.mark = mark;
  return box;
}
