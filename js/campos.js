// Monta os campos do formulário a partir da configuração (os 12 internos e os criados pelo administrador).
// Usado na abertura, na prévia da configuração e na edição durante a tratativa.
import { h, t, todayISO } from './ui.js';
import { state } from './db.js';
import { fieldLabel, optionsOf, optLabel } from './obs-ui.js';
import { isRequired, ACCEPTED_MIME, MAX_BYTES, uuid } from './obs-rules.js';
import { lang } from './i18n.js';

const optLabelOf = (o) => o.label_i18n?.[lang()] || o.label;
const helpOf = (f) => f.help_i18n?.[lang()] || f.help;

// draft: objeto que recebe os valores; ctx: { stage, onChange(), photos: { render(f) }, readOnly }
export function renderField(f, draft, ctx = {}) {
  const req = isRequired(f, ctx.stage || 'open', draft.observation_type);
  const id = `c_${f.key}`;
  const changed = () => ctx.onChange?.();
  const label = h('label', { for: id }, fieldLabel(f), req ? h('span', { class: 'obrig' }, ' *') : null);
  const wrap = (input, help, cls = '') => h('div', { class: `campo ${cls}`, 'data-campo': f.key }, label, input, help ? h('small', {}, help) : null,
    h('small', { class: 'campo-erro', role: 'alert' }));
  const set = (k, v) => { draft[k] = v; changed(); };
  const setCustom = (v) => { draft.custom = { ...(draft.custom || {}), [f.key]: v }; changed(); };
  const select = (list, value, onSel, { empty = true, filter } = {}) => {
    const opts = optionsOf(list).filter((o) => !filter || filter(o));
    // valor antigo de uma opção desativada continua aparecendo
    const extra = value && !opts.some((o) => o.code === value) ? [{ code: value, label: optLabel(list, value) }] : [];
    const s = h('select', { id, onchange: (e) => onSel(e.target.value || null) },
      empty ? h('option', { value: '' }, t('Choose…')) : null,
      [...opts, ...extra].map((o) => h('option', { value: o.code, selected: o.code === value }, optLabelOf(o))));
    return s;
  };

  switch (f.builtin ? f.key : null) {
    case 'observed_on': {
      if (!draft.observed_on) draft.observed_on = todayISO();
      return wrap(h('input', { id, type: 'date', value: draft.observed_on, max: todayISO(1), onchange: (e) => set('observed_on', e.target.value) }),
        t('Today is suggested; change it if the observation was on another day.'), 'meia');
    }
    case 'observer_name': {
      draft.observer_mode = draft.observer_mode || 'me';
      const people = (state.people || []).filter((p) => p.email !== (state.user?.email || '').toLowerCase());
      const other = h('div', { class: 'observador-outro', hidden: draft.observer_mode !== 'other' },
        h('select', { 'aria-label': t('Person from the list'), onchange: (e) => {
          const p = people.find((x) => x.email === e.target.value);
          draft.observer_email = p?.email || null; draft.observer_name = p?.name || draft.observer_name; nameIn.value = draft.observer_name || ''; changed();
        } }, h('option', { value: '' }, t('Person from the list (optional)')), people.map((p) => h('option', { value: p.email, selected: p.email === draft.observer_email }, p.name))));
      const nameIn = h('input', { type: 'text', maxlength: 200, placeholder: t('Name of the person who observed'), value: draft.observer_name || '',
        oninput: (e) => { draft.observer_name = e.target.value; if (draft.observer_email && people.find((p) => p.email === draft.observer_email)?.name !== e.target.value) draft.observer_email = null; changed(); } });
      other.append(nameIn, h('small', {}, t('You will also be recorded as the person who filled in the card.')));
      const radio = (v, text) => h('label', { class: 'campo-check' }, h('input', { type: 'radio', name: `${id}_modo`, value: v, checked: draft.observer_mode === v,
        onchange: () => { draft.observer_mode = v; other.hidden = v !== 'other'; changed(); } }), h('span', {}, text));
      return wrap(h('div', { id, class: 'observador' }, radio('me', `${t('Me')}: ${state.me?.name || ''}`), radio('other', t('Another person')), other), null);
    }
    case 'company': {
      if (!draft.company) {
        const mine = optionsOf('company').find((o) => o.code === state.me?.company || o.label === state.me?.company);
        draft.company = mine?.code || (optionsOf('company').length === 1 ? optionsOf('company')[0].code : null);
      }
      return wrap(select('company', draft.company, (v) => set('company', v)), null, 'meia');
    }
    case 'location': {
      if (!draft.location_unit && optionsOf('location_unit').length) draft.location_unit = optionsOf('location_unit')[0].code;
      const locSel = h('span');
      const paintLoc = () => locSel.replaceChildren(select('location', draft.location, (v) => set('location', v),
        { filter: (o) => !o.meta?.unit || o.meta.unit === draft.location_unit }));
      const unitSel = select('location_unit', draft.location_unit, (v) => { draft.location_unit = v; draft.location = null; paintLoc(); changed(); }, { empty: false });
      unitSel.id = `${id}_unidade`; unitSel.setAttribute('aria-label', t('Unit'));
      paintLoc();
      return wrap(h('div', { class: 'local-duplo' }, unitSel, locSel), t('Choose the unit and the specific location.'));
    }
    case 'observation_type':
      return wrap(select('observation_type', draft.observation_type, (v) => { set('observation_type', v); ctx.onTypeChange?.(); }), null, 'meia');
    case 'description':
      return wrap(textarea(id, draft.description, (v) => set('description', v), t('What did you observe?'), 5), null);
    case 'risk_text':
      return wrap(textarea(id, draft.risk_text, (v) => set('risk_text', v), t('What could happen, and who or what could be affected?')), null);
    case 'immediate_action': {
      const ta = textarea(id, draft.immediate_action, (v) => set('immediate_action', v), t('What was done on the spot?'));
      ta.disabled = !!draft.no_immediate_action;
      const ck = h('label', { class: 'campo-check' }, h('input', { type: 'checkbox', checked: !!draft.no_immediate_action,
        onchange: (e) => { draft.no_immediate_action = e.target.checked; ta.disabled = e.target.checked; changed(); } }), h('span', {}, t('No immediate action was taken')));
      return wrap(h('div', {}, ta, ck), null);
    }
    case 'suggestion':
      return wrap(textarea(id, draft.suggestion, (v) => set('suggestion', v), t('What do you propose to avoid or mitigate the risk?')), null);
    case 'action_taken':
      return wrap(textarea(id, draft.action_taken, (v) => set('action_taken', v)), t('Recorded later by the person in charge, with author and date.'));
    case 'risk_class': {
      const s = h('select', { id, onchange: (e) => set('risk_class', e.target.value) },
        ['pendente', ...optionsOf('risk_class').map((o) => o.code), 'nao_se_aplica'].map((c) => h('option', { value: c, selected: c === (draft.risk_class || 'pendente') }, optLabel('risk_class', c))));
      return wrap(s, null, 'meia');
    }
    case 'photos':
      return wrap(ctx.photos ? ctx.photos.render(f) : h('div', { class: 'muted' }, t('Photos are added after the card is saved.')),
        t('Take photos with the phone or attach several images from the gallery.'));
    default: break;
  }

  // Campos criados pelo administrador
  const v = draft.custom?.[f.key];
  switch (f.type) {
    case 'text': return wrap(h('input', { id, type: 'text', maxlength: 500, value: v ?? '', oninput: (e) => setCustom(e.target.value || null) }), helpOf(f), 'meia');
    case 'textarea': return wrap(textarea(id, v, (x) => setCustom(x || null)), helpOf(f));
    case 'number': return wrap(h('input', { id, type: 'number', step: 'any', value: v ?? '', oninput: (e) => setCustom(e.target.value === '' ? null : Number(e.target.value)) }), helpOf(f), 'meia');
    case 'date': return wrap(h('input', { id, type: 'date', value: v ?? '', onchange: (e) => setCustom(e.target.value || null) }), helpOf(f), 'meia');
    case 'select': {
      // opções com meta.types só aparecem para esses tipos de observação (ex.: Reconhecimento só em observação positiva)
      const forType = (o) => !o.meta?.types?.length || !draft.observation_type || o.meta.types.includes(draft.observation_type);
      if (v && optionsOf(f.options_list).some((o) => o.code === v && !forType(o))) { draft.custom = { ...(draft.custom || {}), [f.key]: null }; return renderField(f, draft, ctx); }
      return wrap(select(f.options_list, v, (x) => setCustom(x), { filter: forType }), helpOf(f), 'meia');
    }
    case 'multiselect': {
      const cur = new Set(Array.isArray(v) ? v : []);
      return wrap(h('div', { id, class: 'multi' }, optionsOf(f.options_list).map((o) => h('label', { class: 'campo-check' },
        h('input', { type: 'checkbox', checked: cur.has(o.code), onchange: (e) => { e.target.checked ? cur.add(o.code) : cur.delete(o.code); setCustom([...cur]); } }),
        h('span', {}, optLabelOf(o))))), helpOf(f));
    }
    case 'boolean': {
      const r = (val, text) => h('label', { class: 'campo-check' }, h('input', { type: 'radio', name: id, checked: v === val, onchange: () => setCustom(val) }), h('span', {}, text));
      return wrap(h('div', { id, class: 'sim-nao' }, r(true, t('Yes')), r(false, t('No'))), helpOf(f), 'meia');
    }
    case 'user':
      return wrap(h('select', { id, onchange: (e) => setCustom(e.target.value || null) }, h('option', { value: '' }, t('Choose…')),
        (state.people || []).map((p) => h('option', { value: p.email, selected: p.email === v }, p.name))), helpOf(f), 'meia');
    case 'file':
      return wrap(ctx.photos ? ctx.photos.render(f) : h('div', { class: 'muted' }, t('Files are added after the card is saved.')), helpOf(f));
    default:
      return wrap(h('input', { id, type: 'text', value: v ?? '', oninput: (e) => setCustom(e.target.value || null) }), helpOf(f));
  }
}

function textarea(id, value, onInput, placeholder, rows = 3) {
  const ta = h('textarea', { id, rows, placeholder, maxlength: 8000 });
  ta.value = value || '';
  ta.addEventListener('input', () => onInput(ta.value));
  return ta;
}

// Seletor de fotos: câmera do celular ou várias imagens da galeria, com prévia e situação do envio de cada uma.
// list: array de { id, name, mime, bytes, blob, status: 'pending'|'uploaded'|'error', error, kind, field }
export function photoPicker(list, { kind = 'observation', field = null, onChange, prepare } = {}) {
  const box = h('div', { class: 'fotos' });
  const grid = h('div', { class: 'fotos-grade' });
  const err = h('small', { class: 'campo-erro', role: 'alert' });
  const add = async (files) => {
    err.textContent = '';
    for (const file0 of files) {
      if (!ACCEPTED_MIME.test(file0.type)) { err.textContent = t('File type not accepted. Use JPG, PNG, WEBP, HEIC or PDF.'); continue; }
      const file = prepare ? await prepare(file0) : file0;
      if (file.size > MAX_BYTES) { err.textContent = t('File larger than 15 MB: {name}', { name: file0.name }); continue; }
      list.push({ id: uuid(), name: file.name || `foto-${list.length + 1}.jpg`, mime: file.type, bytes: file.size, blob: file, status: 'pending', kind, field });
    }
    paint(); onChange?.();
  };
  const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: (e) => { add([...e.target.files]); e.target.value = ''; } });
  const gal = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true, onchange: (e) => { add([...e.target.files]); e.target.value = ''; } });
  const urls = new Map();
  function paint() {
    grid.replaceChildren(...list.filter((p) => p.kind === kind && (p.field || null) === field).map((p) => {
      if (!urls.has(p.id) && p.blob && /^image\/(jpeg|png|webp|gif)$/.test(p.mime)) urls.set(p.id, URL.createObjectURL(p.blob));
      const st = p.status === 'uploaded' ? h('span', { class: 'foto-st ok' }, t('Sent'))
        : p.status === 'error' ? h('span', { class: 'foto-st erro', title: p.error || '' }, t('Failed to send'))
        : h('span', { class: 'foto-st' }, t('Not sent yet'));
      return h('figure', { class: `foto foto-${p.status}` },
        urls.get(p.id) ? h('img', { src: urls.get(p.id), alt: p.name }) : h('div', { class: 'foto-arquivo' }, p.mime === 'application/pdf' ? 'PDF' : 'IMG'),
        h('figcaption', {}, st, p.status !== 'uploaded' ? h('button', { type: 'button', class: 'btn-icone', 'aria-label': t('Remove'), onclick: () => {
          const i = list.indexOf(p); if (i >= 0) list.splice(i, 1); paint(); onChange?.();
        } }, '✕') : null));
    }));
  }
  box.append(h('div', { class: 'fotos-botoes' },
    h('button', { type: 'button', class: 'btn', onclick: () => cam.click() }, `📷 ${t('Take photo')}`),
    h('button', { type: 'button', class: 'btn', onclick: () => gal.click() }, t('Attach from gallery'))), cam, gal, grid, err);
  paint();
  box.repaint = paint;
  return box;
}
