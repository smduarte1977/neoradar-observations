// Reusable screen components (no framework). Adapted from NeoRadar - POB Control.
import { iconeEl, semIcones } from './icones.js';
import { t, lang, locale, setLang, themeMode, toggleTheme, LANGS, FLAGS, LANG_LABEL, LANG_TITLE, SUN, MOON, AUTO } from './i18n.js';
import { state } from './db.js';
import { SYSTEM_NAME } from './config.js';

export { t, iconeEl };

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const f of kids.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
}
export function clear(el, ...kids) {
  el.replaceChildren();
  append(el, kids);
  return el;
}

// ---------------------------------------------------------------- formatting
const tz = 'America/Sao_Paulo';
export const fmt = {
  date(d) {
    if (!d) return '';
    const [a, m, dd] = String(d).slice(0, 10).split('-');
    return lang() === 'no' ? `${dd}.${m}.${a}` : `${dd}/${m}/${a}`;
  },
  dateTime(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleString(locale(), { timeZone: tz, dateStyle: 'short', timeStyle: 'short' });
  },
  time(v) { return v ? String(v).slice(0, 5) : ''; },
  num(n, dec = null) {
    if (n === null || n === undefined || n === '') return '';
    const o = dec === null ? { maximumFractionDigits: 3 } : { minimumFractionDigits: dec, maximumFractionDigits: dec };
    return Number(n).toLocaleString(locale(), o);
  },
};
// Report numbers always like the Fuel Record PDF: 1,359 / 7.3 / 0.24
export const numEn = (n, max = 3) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: max }));

export function todayISO(addDays = 0) {
  return new Date(Date.now() + addDays * 86400000).toLocaleDateString('en-CA', { timeZone: tz });
}
export function addDaysISO(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// minutes between hh:mm, 23:59 counts as 24:00
export function minutesBetween(a, b) {
  const m = (x) => { const [hh, mm] = String(x).slice(0, 5).split(':').map(Number); return hh * 60 + mm; };
  let e = m(b);
  if (String(b).slice(0, 5) === '23:59') e = 1440;
  return Math.max(0, e - m(a));
}
export const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// ---------------------------------------------------------------- messages
export function errorMsg(e) {
  const m = e?.message || String(e);
  if (/EMAIL_NOT_AUTHORIZED|Database error saving new user|Signups not allowed/i.test(m)) return t('This e-mail is not on the access list. Ask the administrator to add it.');
  if (e?.code === '23505') return t('This record already exists.');
  if (e?.code === '23503') return t('Not possible: other records depend on this item.');
  if (/period_engines/.test(m)) return t('The number of generators online must match the engines with consumption.');
  if (/period_time_order/.test(m)) return t('END must be after START.');
  if (/correction_needs_remark/.test(m)) return t('A correction needs a remark explaining the reason.');
  if (e?.code === '42501' || /row-level security/i.test(m)) return t('Your profile does not have permission for this action.');
  if (/Token has expired or is invalid|otp_expired|invalid.*otp/i.test(m)) return t('The code is wrong or has expired. Request a new code.');
  if (/rate limit|security purposes|only request this after/i.test(m)) return t('Too many requests. Wait a minute and try again.');
  if (/Failed to fetch/i.test(m)) return t('No connection to the server. Check the internet.');
  return m;
}
export function toast(msg, type = 'ok') {
  let area = document.getElementById('toasts');
  if (!area) document.body.append((area = h('div', { id: 'toasts', 'aria-live': 'polite' })));
  const el = h('div', { class: `toast toast-${type}` }, msg);
  area.append(el);
  setTimeout(() => el.remove(), type === 'erro' ? 7000 : 3500);
}

// ---------------------------------------------------------------- language and theme bar
export function langBar() {
  const theme = h('button', { type: 'button', class: 'themebtn' });
  // Shows the current mode; a click goes to the next one (Dark -> Light -> Auto)
  const paint = () => {
    const m = themeMode();
    const icon = { dark: MOON, light: SUN, auto: AUTO }[m];
    const label = { dark: t('Dark'), light: t('Light'), auto: t('Automatic') }[m];
    const next = { dark: t('Light'), light: t('Automatic'), auto: t('Dark') }[m];
    theme.innerHTML = `${icon}<span>${label}</span>`;
    theme.title = `${t('Theme')}: ${label} · ${t('Click for')} ${next}`;
    theme.setAttribute('aria-label', theme.title);
  };
  theme.addEventListener('click', () => { toggleTheme(); paint(); });
  paint();
  return h('div', { class: 'lang', role: 'group', 'aria-label': 'Language / Språk / Idioma' },
    theme,
    LANGS.map((l) => h('button', {
      type: 'button', 'data-lang': l, title: LANG_TITLE[l], 'aria-pressed': String(l === lang()),
      html: `${FLAGS[l]}<span>${LANG_LABEL[l]}</span>`, onclick: () => setLang(l),
    })));
}

// ---------------------------------------------------------------- modal
export function modal(title, body, { width = '560px', onClose } = {}) {
  const bg = h('div', { class: 'modal-fundo' });
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', style: `max-width:${width}` },
    h('div', { class: 'modal-topo' }, h('h2', {}, title),
      h('button', { class: 'btn-icone', 'aria-label': t('Close'), onclick: () => close() }, '✕')),
    h('div', { class: 'modal-corpo' }, body));
  bg.append(box);
  const key = (e) => { if (e.key === 'Escape') close(); };
  function close() { document.removeEventListener('keydown', key); bg.remove(); onClose?.(); }
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  document.addEventListener('keydown', key);
  document.body.append(bg);
  box.querySelector('input:not([type=hidden]), select, textarea')?.focus();
  return { close, box };
}
export function confirm(message, { okText, danger = false } = {}) {
  return new Promise((resolve) => {
    let ans = false;
    const m = modal(t('Confirm'), [
      h('p', { class: 'confirmar-texto' }, message),
      h('div', { class: 'acoes' },
        h('button', { class: 'btn', onclick: () => m.close() }, t('Cancel')),
        h('button', { class: danger ? 'btn btn-perigo' : 'btn btn-primario', onclick: () => { ans = true; m.close(); } }, okText || t('Confirm'))),
    ], { width: '440px', onClose: () => resolve(ans) });
  });
}

// ---------------------------------------------------------------- form
// fields: [{name, label, type, options:[{value,label}], required, help, half, step, min}]
export function form(fields, values = {}, { onSubmit, submitText, onCancel } = {}) {
  const err = h('div', { class: 'form-erro', role: 'alert' });
  const f = h('form', { class: 'form', novalidate: true });
  const grid = h('div', { class: 'form-grade' });
  for (const c of fields) {
    const id = `f_${c.name}`;
    const v = values[c.name];
    let input;
    if (c.type === 'select') {
      input = h('select', { id, name: c.name },
        c.required && v != null ? null : h('option', { value: '' }, '—'),
        (c.options || []).map((o) => h('option', { value: o.value, selected: String(o.value) === String(v ?? '') }, o.label)));
    } else if (c.type === 'textarea') {
      input = h('textarea', { id, name: c.name, rows: 3 }); input.value = v ?? '';
    } else if (c.type === 'checkbox') {
      input = h('input', { id, name: c.name, type: 'checkbox', checked: v ?? false });
    } else {
      input = h('input', { id, name: c.name, type: c.type || 'text', step: c.step, min: c.min, autocomplete: c.autocomplete || 'off', inputmode: c.inputmode, placeholder: c.placeholder });
      input.value = v ?? '';
    }
    grid.append(c.type === 'checkbox'
      ? h('label', { class: `campo campo-check ${c.half ? 'meia' : ''}`, for: id }, input, h('span', {}, c.label))
      : h('div', { class: `campo ${c.half ? 'meia' : ''}` },
          h('label', { for: id }, c.label, c.required ? h('span', { class: 'obrig' }, ' *') : null), input,
          c.help ? h('small', {}, c.help) : null));
  }
  const read = () => {
    const d = {};
    for (const c of fields) {
      const el = f.elements[c.name];
      if (c.type === 'checkbox') d[c.name] = el.checked;
      else if (c.type === 'number') d[c.name] = el.value === '' ? null : Number(el.value);
      else d[c.name] = el.value.trim() === '' ? null : el.value.trim();
    }
    return d;
  };
  const btn = h('button', { class: 'btn btn-primario', type: 'submit' }, submitText || t('Save'));
  f.append(grid, err, h('div', { class: 'acoes' }, onCancel ? h('button', { class: 'btn', type: 'button', onclick: onCancel }, t('Cancel')) : null, btn));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const d = read();
    for (const c of fields) {
      if (c.required && (d[c.name] === null || d[c.name] === '')) { err.textContent = t('Fill in "{field}".', { field: c.label }); f.elements[c.name]?.focus(); return; }
    }
    btn.disabled = true;
    try { await onSubmit?.(d); } catch (ex) { err.textContent = errorMsg(ex); } finally { btn.disabled = false; }
  });
  return f;
}
export function formModal(title, fields, values, onSave, opts = {}) {
  let m;
  const f = form(fields, values, { submitText: opts.submitText, onCancel: () => m.close(), onSubmit: async (d) => { await onSave(d); m.close(); } });
  m = modal(title, [opts.before || null, f], { width: opts.width || '640px' });
  return m;
}

// ---------------------------------------------------------------- table
// cols: [{label, value: (row) => text|node, cls, csv}]
export function table(cols, rows, { empty, onClick } = {}) {
  if (!rows?.length) return h('div', { class: 'vazio' }, empty || t('No records.'));
  return h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela' },
    h('thead', {}, h('tr', {}, cols.map((c) => h('th', { class: c.cls }, c.label)))),
    h('tbody', {}, rows.map((r) => h('tr', {
      class: [onClick ? 'clicavel' : '', r._cls || ''].join(' ').trim() || null,
      onclick: onClick ? (e) => { if (!e.target.closest('button, a, input, select')) onClick(r); } : null,
    }, cols.map((c) => h('td', { class: c.cls, 'data-rotulo': typeof c.label === 'string' ? c.label : null }, c.value(r))))))));
}

export const badge = (text, type = 'neutro') => h('span', { class: `selo selo-${type}` }, text);
export const loading = (text) => h('div', { class: 'carregando' }, h('span', { class: 'spinner' }), text || t('Loading…'));
export function pageHeader(title, sub, ...actions) {
  return h('header', { class: 'pag-topo' },
    h('div', {}, h('h1', {}, title), sub ? h('p', { class: 'sub' }, sub) : null),
    h('div', { class: 'pag-acoes' }, actions));
}

// ---------------------------------------------------------------- export (PDF / Excel / CSV)
export const cellText = (c, r) => {
  const v = c.csv ? c.csv(r) : c.value(r);
  return v === null || v === undefined ? '' : semIcones(v instanceof Node ? v.textContent : String(v));
};
export function downloadCsv(name, cols, rows) {
  const esc = (s) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const body = [cols.map((c) => esc(c.label)).join(';')].concat(rows.map((r) => cols.map((c) => esc(cellText(c, r))).join(';'))).join('\r\n');
  saveBlob(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);
}
export function saveBlob(blob, filename) {
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
// sheets: [{ name, cols, rows, numeric: Set(labels) }]
export async function downloadExcel(name, sheets) {
  const XLSX = await import('../lib/xlsx@0.20.3/index.esm.js');
  const book = XLSX.utils.book_new();
  for (const s of sheets) {
    const data = [s.cols.map((c) => c.label), ...s.rows.map((r) => s.cols.map((c) => (c.xls ? c.xls(r) : cellText(c, r))))];
    const sh = XLSX.utils.aoa_to_sheet(data);
    sh['!cols'] = s.cols.map((c, i) => ({ wch: Math.min(45, Math.max(9, ...data.map((r) => String(r[i] ?? '').length))) }));
    XLSX.utils.book_append_sheet(book, sh, s.name.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  }
  XLSX.writeFile(book, `${name}.xlsx`);
}
export function exportChoice({ name, title, pdf, excel, csv }) {
  let m;
  const opt = (icon, label, desc, action) => h('button', {
    class: 'btn-modal', type: 'button',
    onclick: async () => { m.close(); try { await action(); } catch (e) { toast(errorMsg(e), 'erro'); } },
  }, h('span', { class: 'ico-modal' }, icon), label, h('small', { class: 'muted' }, desc));
  m = modal(`${t('Export')} — ${title}`, h('div', { class: 'grade-modais' },
    pdf ? opt('🖶', 'PDF', t('To print or send'), pdf) : null,
    excel ? opt(iconeEl('relatorio'), 'Excel', t('Spreadsheet .xlsx'), excel) : null,
    csv ? opt(iconeEl('baixar'), 'CSV', t('Text separated by ;'), csv) : null), { width: '560px' });
}

// Footer of printed documents: who generated it and when
// "Name · e-mail" (name only when it is not the e-mail itself)
export function whoText(name, email) {
  const n = String(name || '').trim(); const e = String(email || '').trim();
  if (!n) return e;
  if (!e || !e.includes('@') || n.toLowerCase() === e.toLowerCase()) return n;
  return `${n} · ${e}`;
}
// Footer of every printed report: who issued it (name + e-mail of the signed-in account) and when
export function generatedBy({ english = false } = {}) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const email = state.user?.email || state.access?.email || '';
  const who = whoText(state.access?.name, email) || '—';
  const label = english ? 'Report issued by' : t('Report issued by');
  const d = new Date();
  const when = english ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : fmt.dateTime(d);
  return `${SYSTEM_NAME} · ${esc(label)}: <b>${esc(who)}</b> · ${esc(when)}`;
}

// Print without pop-up: hidden frame receives the document and opens the print dialog
export function printFrame() {
  document.querySelectorAll('iframe.quadro-impressao').forEach((f) => f.remove());
  const fr = document.createElement('iframe');
  fr.className = 'quadro-impressao';
  fr.setAttribute('aria-hidden', 'true');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.append(fr);
  const screenTitle = document.title;
  fr.contentWindow.addEventListener('beforeprint', () => { document.title = fr.contentDocument?.title || screenTitle; });
  fr.contentWindow.addEventListener('afterprint', () => { document.title = screenTitle; setTimeout(() => fr.remove(), 500); });
  return fr.contentWindow;
}
