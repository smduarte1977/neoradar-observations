// Detalhe do cartão: dados, fotos da observação, classificação, ações (responsável, prazo, situação, evidências),
// verificação/encerramento, reabertura e linha do tempo com autor e data. Botões conforme o perfil (o banco confere tudo).
import { h, clear, t, fmt, toast, modal, errorMsg, todayISO } from '../ui.js';
import { sb, q, rpc, state, role, myEmail, myDepartment, isQsms, signedUrl, loadSettings, isAdmin } from '../db.js';
import { allowed, formFields, canReadField, canEditField, riskFromMatrix, photoPath, uuid, ACCEPTED_MIME, MAX_BYTES } from '../obs-rules.js';
import { assignedText, fieldLabel, fieldText, statusBadge, riskBadge, typeBadge, actionBadge, optLabel, optionsOf, actionError, STATUS_LABEL, ACTION_LABEL, personName } from '../obs-ui.js';
import { renderField } from '../campos.js';
import { deleteCards } from '../apagar.js';
import { riskMatrixGuide, matrixLabel, axisLabel, levelLabel } from '../matriz.js';
import { shrinkImage } from '../outbox.js';
import { cardPdf } from '../cartao-pdf.js';
import { shareCard } from '../compartilhar.js';

export async function render(el, params, query) {
  const id = params[0];
  const from = query.get('de') || 'meus';
  const back = h('a', { class: 'btn btn-peq voltar', href: `#/${from}` }, `← ${t('Back to the list')}`);
  let card;
  try { card = await rpc('obs_card_get', { p_card: id }); } catch (e) { return clear(el, back, h('div', { class: 'aviso aviso-perigo' }, actionError(e))); }
  const [actions, events, files] = await Promise.all([
    q(sb.from('obs_actions').select('*').eq('card_id', id).order('seq')),
    q(sb.from('obs_events').select('*').eq('card_id', id).order('at').order('id')),
    q(sb.from('obs_attachments').select('*').eq('card_id', id).order('created_at')),
    loadSettings(),
  ]);
  const config = state.config.config;
  const r = role();
  const me = myEmail();
  const can = allowed(card, r, me, actions, myDepartment());
  const today = todayISO();
  const reload = () => render(el, params, query);
  const run = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); await reload(); } catch (e) { toast(actionError(e), 'erro'); throw e; } };

  // ------------------------------------------------ ações do topo
  const bar = h('div', { class: 'barra-acoes' },
    can.analyse ? h('button', { class: 'btn', onclick: () => run(() => rpc('obs_start_analysis', { p_card: id, p_comment: null }), t('Card under analysis.')) }, t('Start analysis')) : null,
    can.classify ? h('button', { class: 'btn', onclick: () => classifyModal(card, run) }, t('Classify risk')) : null,
    can.direct ? h('button', { class: 'btn', onclick: () => directModal(card, run) }, t('Direct')) : null,
    can.addAction ? h('button', { class: 'btn', onclick: () => actionModal(card, null, run) }, `+ ${t('Assign action')}`) : null,
    can.actionTaken ? h('button', { class: 'btn', onclick: () => textModal(t('Action taken'), t('What was done?'), card.action_taken, (v) => run(() => rpc('obs_set_action_taken', { p_card: id, p_text: v }), t('Saved.')), true) }, t('Record action taken')) : null,
    can.edit ? h('button', { class: 'btn', onclick: () => editModal(card, run) }, t('Edit')) : null,
    can.close ? h('button', { class: 'btn btn-ok', onclick: () => closeModal(card, actions, run) }, t('Verify and close')) : null,
    !can.close && isQsms() && card.status !== 'encerrado' && actions.some((a) => a.status === 'pendente' || a.status === 'em_andamento')
      ? h('span', { class: 'muted small' }, t('Close after all actions are completed.')) : null,
    can.reopen ? h('button', { class: 'btn', onclick: () => textModal(t('Reopen card'), t('Reason for reopening'), '', (v) => run(() => rpc('obs_reopen', { p_card: id, p_reason: v }), t('Card reopened.')), true) }, t('Reopen')) : null,
    h('button', { class: 'btn', onclick: () => textModal(t('Comment'), t('Comment'), '', (v) => run(() => rpc('obs_add_comment', { p_card: id, p_comment: v }), t('Saved.')), true) }, t('Comment')),
    h('button', { class: 'btn', onclick: () => cardPdf({ card, actions, events, files, config, role: r }) }, 'PDF'),
    h('button', { class: 'btn', onclick: () => shareCard(card) }, `🔗 ${t('Access link')}`),
    isAdmin() ? h('button', { class: 'btn btn-perigo', onclick: () => deleteCards([card], () => { location.hash = `#/${query.get('de') || 'unidade'}`; }) }, t('Delete card')) : null);

  // ------------------------------------------------ dados (campos da tratativa que o perfil lê)
  const info = (label, value, cls) => h('div', { class: `info ${cls || ''}` }, h('span', { class: 'label' }, label), h('div', {}, value === '' || value == null ? '—' : value));
  const shown = formFields(config, 'treatment').filter((f) => canReadField(f, r) && !['photos', 'description'].includes(f.key));
  const long = (f) => ['textarea'].includes(f.type) || ['risk_text', 'immediate_action', 'suggestion', 'action_taken'].includes(f.key);
  const dataCard = h('section', { class: 'cartao' },
    h('h3', { class: 'sub-h' }, fieldLabel({ builtin: true, key: 'description' })),
    h('p', { class: 'texto-livre' }, card.description),
    h('div', { class: 'infos' },
      shown.filter((f) => !long(f)).map((f) => info(fieldLabel(f), f.key === 'risk_class' ? riskBadge(card.risk_class) : f.key === 'observation_type' ? typeBadge(card.observation_type) : fieldText(f, card))),
      card.filled_by_email && card.filled_by_email !== card.observer_email ? info(t('Filled in by'), card.filled_by_name || card.filled_by_email) : null,
      info(t('Opened on'), fmt.dateTime(card.created_at)),
      card.assigned_department || card.assigned_email ? info(t('Directed to'), assignedText(card), 'info-direcionado') : null,
      card.risk_classified_at ? info(t('Card evaluator'), `${personName(card.risk_classified_by)} · ${fmt.dateTime(card.risk_classified_at)}`) : null,
      card.risk_probability ? info(`${axisLabel('probability')} × ${axisLabel('severity')}`, `${matrixLabel('probability', card.risk_probability)} × ${matrixLabel('severity', card.risk_severity)}`) : null,
      card.closed_at ? info(t('Closed by'), `${card.closed_by_name || card.closed_by} · ${fmt.dateTime(card.closed_at)}`) : null),
    card.risk_probability && card.risk_severity ? riskMatrixGuide({ open: false, example: false, highlight: { p: card.risk_probability, s: card.risk_severity } }) : null,
    shown.filter(long).map((f) => h('div', { class: 'bloco-texto' }, h('h3', { class: 'sub-h' }, fieldLabel(f)),
      h('p', { class: 'texto-livre' }, fieldText(f, card) || '—'),
      f.key === 'action_taken' && card.action_taken_at ? h('small', { class: 'muted' }, `${card.action_taken_by_name || card.action_taken_by} · ${fmt.dateTime(card.action_taken_at)}`) : null)));

  // ------------------------------------------------ fotos da observação (separadas das evidências)
  const obsPhotos = files.filter((f) => f.kind === 'observation');
  const photosCard = h('section', { class: 'cartao' },
    h('div', { class: 'cartao-topo' }, h('h3', { class: 'sub-h' }, t('Observation photos')),
      can.addPhoto ? uploadButton(card, 'observation', null, reload) : null),
    gallery(obsPhotos, t('No photos.')));

  // ------------------------------------------------ ações
  const actionsCard = h('section', { class: 'cartao' },
    h('div', { class: 'cartao-topo' }, h('h3', { class: 'sub-h' }, t('Actions')),
      can.addAction ? h('button', { class: 'btn btn-peq', onclick: () => actionModal(card, null, run) }, `+ ${t('Assign action')}`) : null),
    actions.length ? actions.map((a) => {
      const overdue = (a.status === 'pendente' || a.status === 'em_andamento') && a.due_date < today;
      const mine = a.responsible_email === me;
      const evid = files.filter((f) => f.kind === 'evidence' && f.action_id === a.id);
      const editable = card.status !== 'encerrado' && a.status !== 'cancelada' && (mine || can.manageActions);
      return h('div', { class: `acao ${overdue ? 'acao-vencida' : ''}` },
        h('div', { class: 'acao-topo' },
          h('b', {}, `#${a.seq}`), actionBadge(a.status, overdue),
          h('span', {}, `${t('Responsible')}: ${a.responsible_name || a.responsible_email}`),
          a.department ? h('span', { class: 'selo' }, optLabel('department', a.department)) : null,
          h('span', { class: 'data' }, `${t('Deadline')}: ${fmt.date(a.due_date)}`)),
        h('p', { class: 'texto-livre' }, a.description),
        a.execution_text ? h('div', { class: 'acao-exec' }, h('span', { class: 'label' }, t('Execution')), h('p', { class: 'texto-livre' }, a.execution_text),
          a.executed_at ? h('small', { class: 'muted' }, `${a.executed_by_name || a.executed_by} · ${fmt.dateTime(a.executed_at)}`) : null) : null,
        h('div', { class: 'evidencias' }, h('span', { class: 'label' }, t('Completion evidence')), gallery(evid, t('No evidence yet.'))),
        editable ? h('div', { class: 'acoes' },
          h('button', { class: 'btn btn-peq btn-primario', onclick: () => executeModal(card, a, run) }, t('Record execution')),
          uploadButton(card, 'evidence', a.id, reload, t('Attach evidence')),
          can.manageActions ? h('button', { class: 'btn btn-peq', onclick: () => actionModal(card, a, run) }, t('Change')) : null,
          can.manageActions ? h('button', { class: 'btn btn-peq', onclick: () => textModal(t('Cancel action'), t('Reason'), '', (v) => run(() => rpc('obs_update_action', { p_action: a.id, p: { status: 'cancelada', comment: v } }), t('Action cancelled.')), true) }, t('Cancel action')) : null) : null);
    }) : h('p', { class: 'muted' }, card.status === 'encerrado' ? t('Closed without corrective actions.') : t('No actions assigned yet.')));

  // ------------------------------------------------ linha do tempo
  const timeline = h('section', { class: 'cartao' }, h('h3', { class: 'sub-h' }, t('Timeline')),
    h('ol', { class: 'linha-tempo' }, events.map((e) => h('li', {},
      h('div', { class: 'lt-topo' }, h('b', {}, eventText(e, config)), h('span', { class: 'muted' }, `${e.actor_name || e.actor || ''} · ${fmt.dateTime(e.at)}`)),
      e.comment && !String(e.comment).startsWith('observer:') ? h('p', { class: 'texto-livre lt-com' }, e.comment) : null))));

  clear(el,
    h('div', { class: 'detalhe-topo' }, back),
    h('header', { class: 'pag-topo cartao-cab' },
      h('div', {}, h('p', { class: 'label' }, `${t('Observation card')} · ${state.unit.name}`),
        h('h1', { class: 'protocolo' }, card.protocol),
        h('div', { class: 'selos' }, statusBadge(card.status), typeBadge(card.observation_type), riskBadge(card.risk_class)))),
    fluxo(card.status),
    bar, dataCard, photosCard, actionsCard, timeline);
}

// Etapas do fluxo, com a atual destacada
function fluxo(status) {
  const S = STATUS_LABEL();
  const order = ['aberto', 'em_analise', 'em_tratativa', 'aguardando_verificacao', 'encerrado'];
  const i = order.indexOf(status);
  return h('ol', { class: 'fluxo' }, order.map((s, n) => h('li', { class: n < i ? 'feito' : n === i ? 'atual' : '' }, S[s])));
}


function eventText(e, config) {
  const S = STATUS_LABEL(); const A = ACTION_LABEL();
  const fl = (k) => { if (!k) return ''; const key = k.replace(/^custom\./, ''); const f = config.fields.find((x) => x.key === key); return f ? fieldLabel(f) : key; };
  switch (e.kind) {
    case 'created': return e.comment?.startsWith('observer:') ? t('Card opened on behalf of {name}', { name: e.comment.slice(9) }) : t('Card opened');
    case 'status': return `${t('Status')}: ${S[e.old_value] || e.old_value || '—'} → ${S[e.new_value] || e.new_value}`;
    case 'classified': return `${t('Risk classification')}: ${optLabel('risk_class', e.old_value)} → ${optLabel('risk_class', e.new_value)}`;
    case 'edited': return `${t('Changed')} ${fl(e.field)}: ${e.old_value ?? '—'} → ${e.new_value ?? '—'}`;
    case 'action_added': return `${t('Action assigned')}: ${e.new_value}`;
    case 'action_updated': return `${t('Action')} ${String(e.field || '').replace('action.', '#')}: ${A[e.old_value] || e.old_value} → ${A[e.new_value] || e.new_value}`;
    case 'action_taken': return t('Action taken recorded');
    case 'directed': return `${t('Directed to')}: ${directedText(e.new_value) || t('nobody (direction removed)')}`;
    case 'reopened': return `${t('Reopened')}: ${S[e.new_value] || e.new_value}`;
    case 'comment': return t('Comment');
    case 'attachment:observation': return `${t('Observation photo')}: ${e.new_value}`;
    case 'attachment:evidence': return `${t('Completion evidence')}: ${e.new_value}`;
    case 'attachment:field': return `${t('File')}: ${e.new_value}`;
    default: return e.kind;
  }
}

function directedText(v) {
  if (!v) return '';
  const [dep, ...rest] = v.split(' · ');
  const opt = optionsOf('department', { all: true }).find((o) => o.code === dep);
  return opt ? [optLabel('department', dep), ...rest].join(' · ') : v;
}

// Miniaturas com link temporário (bucket privado). Clique abre no meio da tela.
function gallery(list, empty) {
  if (!list.length) return h('p', { class: 'muted' }, empty);
  const grid = h('div', { class: 'fotos-grade' });
  for (const f of list) {
    const fig = h('figure', { class: 'foto' }, h('div', { class: 'foto-arquivo' }, '…'), h('figcaption', { class: 'muted small' }, `${f.uploaded_by_name || ''} · ${fmt.dateTime(f.created_at)}`));
    grid.append(fig);
    signedUrl(f.path).then((url) => {
      const isImg = /^image\/(jpeg|png|webp|gif)$/.test(f.mime);
      fig.firstChild.replaceWith(isImg
        ? h('img', { src: url, alt: f.file_name, loading: 'lazy', onclick: () => modal(f.file_name, h('img', { src: url, alt: f.file_name, class: 'foto-grande' }), { width: '960px' }) })
        : h('a', { class: 'foto-arquivo', href: url, target: '_blank', rel: 'noopener' }, f.mime === 'application/pdf' ? 'PDF' : t('Open')));
    }).catch(() => { fig.firstChild.textContent = t('No permission'); });
  }
  return grid;
}

// Envio direto de fotos/evidências para um cartão já existente (com aviso de falha por arquivo)
function uploadButton(card, kind, actionId, reload, label) {
  const input = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true, onchange: async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    let ok = 0; const fails = [];
    for (const f0 of files) {
      try {
        if (!ACCEPTED_MIME.test(f0.type)) throw new Error('OBS_FILE_TYPE');
        const f = await shrinkImage(f0);
        if (f.size > MAX_BYTES) throw new Error(t('File larger than 15 MB: {name}', { name: f0.name }));
        const path = photoPath(card.unit_id, card.id, uuid(), f.type, f.name);
        const up = await sb.storage.from('obs-fotos').upload(path, f, { contentType: f.type, upsert: false });
        if (up.error) throw up.error;
        await rpc('obs_add_attachment', { p_card: card.id, p_kind: kind, p_action: actionId, p_field: null, p_path: path, p_file_name: f.name, p_mime: f.type, p_bytes: f.size });
        ok++;
      } catch (ex) { fails.push(`${f0.name}: ${actionError(ex)}`); }
    }
    if (ok) toast(t('{n} file(s) sent.', { n: ok }));
    if (fails.length) toast(`${t('Failed to send')}: ${fails.join(' · ')}`, 'erro');
    reload();
  } });
  return h('span', {}, input,
    h('button', { class: 'btn btn-peq', type: 'button', onclick: () => { input.removeAttribute('capture'); input.click(); } }, label || t('Add photos')),
    h('button', { class: 'btn btn-peq', type: 'button', 'aria-label': t('Take photo'), onclick: () => { input.setAttribute('capture', 'environment'); input.click(); } }, '📷'));
}

// ------------------------------------------------ janelas
function formBox(fields, onSave, saveText) {
  const err = h('div', { class: 'form-erro', role: 'alert' });
  const btn = h('button', { class: 'btn btn-primario', type: 'submit' }, saveText || t('Save'));
  const f = h('form', { class: 'form', novalidate: true }, h('div', { class: 'form-grade' }, fields), err, h('div', { class: 'acoes' }, btn));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true;
    try { await onSave(); } catch (ex) { err.textContent = actionError(ex) || errorMsg(ex); } finally { btn.disabled = false; }
  });
  return f;
}
const campo = (label, input, help, half) => h('div', { class: `campo ${half ? 'meia' : ''}` }, h('label', {}, label), input, help ? h('small', {}, help) : null);

function textModal(title, label, value, onSave, required) {
  const ta = h('textarea', { rows: 4, maxlength: 8000 }); ta.value = value || '';
  let m;
  const f = formBox([campo(label, ta)], async () => {
    if (required && !ta.value.trim()) throw new Error(t('Fill in "{field}".', { field: label }));
    await onSave(ta.value.trim()); m.close();
  });
  m = modal(title, f);
}

function classifyModal(card, run) {
  const s = state.settings || {};
  const matrix = s.risk_mode === 'matrix' ? (s.risk_matrix || {}) : null;
  const codes = ['pendente', ...optionsOf('risk_class').map((o) => o.code), 'nao_se_aplica'];
  const cls = h('select', {}, codes.map((c) => h('option', { value: c, selected: c === card.risk_class }, optLabel('risk_class', c))));
  const lvOpt = (x, cur) => h('option', { value: x.code, selected: x.code === cur }, `${levelLabel(x)}${x.score != null ? ` (${x.score})` : ''}`);
  const p = matrix ? h('select', { id: 'cls_freq' }, h('option', { value: '' }, '—'), (matrix.probability || []).map((x) => lvOpt(x, card.risk_probability))) : null;
  const sv = matrix ? h('select', { id: 'cls_sev' }, h('option', { value: '' }, '—'), (matrix.severity || []).map((x) => lvOpt(x, card.risk_severity))) : null;
  const guide = matrix ? riskMatrixGuide({ open: true, example: false, highlight: { p: card.risk_probability, s: card.risk_severity },
    onPick: (pc, sc) => { p.value = pc; sv.value = sc; sync(); } }) : null;
  const sync = () => { const c = riskFromMatrix(matrix, p.value, sv.value); if (c) cls.value = c; guide?.mark(p.value, sv.value); };
  p?.addEventListener('change', sync); sv?.addEventListener('change', sync);
  const com = h('textarea', { rows: 3 });
  let m;
  const f = formBox([
    guide ? h('p', { class: 'muted' }, t('Choose the frequency and the severity, or click a cell of the matrix.')) : null, guide,
    matrix ? campo(axisLabel('probability'), p, null, true) : null, matrix ? campo(axisLabel('severity'), sv, null, true) : null,
    campo(t('Risk classification'), cls, matrix ? t('Calculated by the matrix; it can be adjusted.') : t('“Pending evaluation” and “Not applicable” are accepted when appropriate.')),
    campo(t('Comment'), com)], async () => {
    await run(() => rpc('obs_classify', { p_card: card.id, p_class: cls.value, p_probability: p?.value || null, p_severity: sv?.value || null, p_comment: com.value || null }), t('Classification saved.'));
    m.close();
  });
  m = modal(t('Classify risk'), f, matrix ? { width: '760px' } : undefined);
}

// Pessoas filtradas pelo departamento escolhido (sem departamento: todas)
function peopleSelect(depSel, selected, emptyText) {
  const sel = h('select', {});
  const fill = () => {
    const dep = depSel?.value || '';
    const list = (state.people || []).filter((p) => !dep || p.department === dep || p.email === selected);
    sel.replaceChildren(h('option', { value: '' }, emptyText), ...list.map((p) => h('option', { value: p.email, selected: p.email === selected },
      `${p.name}${p.department ? ` · ${optLabel('department', p.department)}` : ''}`)));
  };
  depSel?.addEventListener('change', fill); fill();
  return sel;
}
const departmentSelect = (value, emptyText) => h('select', {}, h('option', { value: '' }, emptyText),
  optionsOf('department').map((o) => h('option', { value: o.code, selected: o.code === value }, optLabel('department', o.code))));

function actionModal(card, a, run) {
  const desc = h('textarea', { rows: 3, maxlength: 4000 }); desc.value = a?.description || '';
  const dep = departmentSelect(a?.department || (a ? '' : card.assigned_department || ''), t('No department'));
  const resp = peopleSelect(dep, a?.responsible_email || (a ? '' : card.assigned_email || ''), t('Choose…'));
  const due = h('input', { type: 'date', value: a?.due_date || todayISO(7) });
  let m;
  const f = formBox([campo(t('Action'), desc), campo(t('Department'), dep, t('Filters the people of the department.'), true), campo(t('Responsible'), resp, null, true), campo(t('Deadline'), due, null, true)], async () => {
    if (!desc.value.trim() || !resp.value || !due.value) throw new Error(t('Fill in the action, the responsible person and the deadline.'));
    if (a) await run(() => rpc('obs_update_action', { p_action: a.id, p: { description: desc.value, responsible_email: resp.value, due_date: due.value } }), t('Action updated.'));
    else await run(() => rpc('obs_add_action', { p_card: card.id, p_description: desc.value, p_responsible: resp.value, p_due: due.value, p_department: dep.value || null }), t('Action assigned.'));
    m.close();
  });
  m = modal(a ? t('Change action #{n}', { n: a.seq }) : t('Assign action'), f);
}

// Direcionar o cartão ao departamento e/ou à pessoa responsável (ex.: Imediato, Chefe de Máquinas, Coordenador)
function directModal(card, run) {
  const dep = departmentSelect(card.assigned_department || '', t('No department'));
  const resp = peopleSelect(dep, card.assigned_email || '', t('Whole department (no specific person)'));
  const com = h('textarea', { rows: 3 });
  let m;
  const f = formBox([
    h('p', { class: 'muted campo' }, t('Whoever receives the card sees it, assigns actions to the team and records the action taken.')),
    campo(t('Department'), dep, null, true), campo(t('Responsible person'), resp, null, true), campo(t('Comment'), com)], async () => {
    await run(() => rpc('obs_direct', { p_card: card.id, p_department: dep.value || null, p_responsible: resp.value || null, p_comment: com.value || null }),
      dep.value || resp.value ? t('Card directed.') : t('Direction removed.'));
    m.close();
  }, t('Direct'));
  m = modal(t('Direct card'), f);
}

function executeModal(card, a, run) {
  const st = h('select', {}, ['em_andamento', 'concluida'].map((s) => h('option', { value: s, selected: s === (a.status === 'pendente' ? 'concluida' : a.status) }, ACTION_LABEL()[s])));
  const tx = h('textarea', { rows: 4, maxlength: 8000, placeholder: t('What was executed?') }); tx.value = a.execution_text || '';
  let m;
  const f = formBox([campo(t('Situation'), st, null, true), campo(t('Execution'), tx, t('Attach the completion evidence with “Attach evidence”.'))], async () => {
    if (st.value === 'concluida' && !tx.value.trim()) throw new Error(t('Describe what was executed.'));
    await run(() => rpc('obs_update_action', { p_action: a.id, p: { status: st.value, execution_text: tx.value || null } }), t('Execution recorded.'));
    m.close();
  });
  m = modal(t('Record execution of action #{n}', { n: a.seq }), f);
}

function closeModal(card, actions, run) {
  const live = actions.filter((x) => x.status !== 'cancelada');
  const good = !!optionsOf('observation_type', { all: true }).find((o) => o.code === card.observation_type)?.meta?.close_without_action;
  const needJust = !live.length && !good;
  const com = h('textarea', { rows: 3 });
  let m;
  const f = formBox([
    h('p', { class: 'muted campo' }, live.length ? t('All actions are completed. Confirm the verification of the result to close the card.')
      : good ? t('Good practice: it can be closed without a corrective action.') : t('No actions: write why the card can be closed without a corrective action.')),
    campo(needJust ? `${t('Justification')} *` : t('Verification comment'), com)], async () => {
    if (needJust && !com.value.trim()) throw new Error(t('Write why the card can be closed without a corrective action.'));
    await run(() => rpc('obs_close', { p_card: card.id, p_comment: com.value || null }), t('Card closed.'));
    m.close();
  }, t('Close card'));
  m = modal(t('Verify and close'), f);
}

function editModal(card, run) {
  const r = role();
  const fields = formFields(state.config.config, 'treatment')
    .filter((f) => !['photos', 'risk_class', 'action_taken', 'observer_name'].includes(f.key) && canReadField(f, r) && (f.builtin ? true : canEditField(f, r)));
  const draft = { ...card, custom: { ...(card.custom || {}) } };
  const grid = fields.map((f) => renderField(f, draft, { stage: 'treatment' }));
  let m;
  const f = formBox(grid, async () => {
    const p = {};
    for (const k of ['observed_on', 'company', 'location_unit', 'location', 'observation_type', 'description', 'risk_text', 'immediate_action', 'no_immediate_action', 'suggestion']) {
      if (fields.some((x) => x.key === k || (k === 'location_unit' && x.key === 'location') || (k === 'no_immediate_action' && x.key === 'immediate_action')) && draft[k] !== card[k]) p[k] = draft[k];
    }
    const custom = {};
    for (const x of fields.filter((y) => !y.builtin)) if (JSON.stringify(draft.custom[x.key] ?? null) !== JSON.stringify(card.custom?.[x.key] ?? null)) custom[x.key] = draft.custom[x.key] ?? null;
    if (Object.keys(custom).length) p.custom = custom;
    if (!Object.keys(p).length) { m.close(); return; }
    await run(() => rpc('obs_update_card', { p_card: card.id, p, p_comment: null }), t('Card updated.'));
    m.close();
  });
  m = modal(t('Edit card'), f, { width: '760px' });
}
