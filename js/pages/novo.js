// Novo cartão de observação. Campos na ordem da configuração (1 a 12 fixos no início), rascunho guardado no aparelho,
// envio idempotente e fotos com situação de envio. Se a conexão cair, nada se perde e a nova tentativa conclui o mesmo envio.
import { h, clear, t, toast, confirm } from '../ui.js';
import { sb, state, myEmail, myName, isQsms } from '../db.js';
import { formFields, missingOnOpen, openPayload, uuid } from '../obs-rules.js';
import { fieldLabel, actionError, PRODUCT } from '../obs-ui.js';
import { renderField, photoPicker } from '../campos.js';
import { riskMatrixGuide, hasMatrix } from '../matriz.js';
import { saveDraft, loadDraft, clearDraft, submit, listOutbox, removeOutbox, shrinkImage } from '../outbox.js';

const draftKey = () => `novo:${state.unit.id}:${myEmail()}`;
const freshDraft = () => ({ client_id: uuid(), photos: [], custom: {}, started_at: new Date().toISOString() });

export async function render(el, _params, query, ctx = {}) {
  const pending = await listOutbox(state.unit.id);
  if (query.get('pendente') && pending.length) return renderPending(el, pending, ctx);

  let draft = (await loadDraft(draftKey())) || freshDraft();
  draft.photos = draft.photos || []; draft.custom = draft.custom || {};
  const config = state.config.config;
  const msg = h('div', { class: 'envio-msg', role: 'status', 'aria-live': 'polite' });
  let timer = null; let finished = false; // depois que o servidor recebeu o cartão, este rascunho não pode voltar a ser gravado
  const persist = () => {
    if (finished) return;
    if (msg.dataset.tipo === 'faltando') { msg.className = 'envio-msg'; msg.textContent = ''; delete msg.dataset.tipo; }
    clearTimeout(timer); timer = setTimeout(() => { if (!finished) saveDraft(draftKey(), draft); }, 300); };

  const grid = h('div', { class: 'form-grade' });
  const picker = (f) => photoPicker(draft.photos, { kind: f.key === 'photos' ? 'observation' : 'field', field: f.key === 'photos' ? null : f.key, onChange: persist, prepare: shrinkImage });
  const paint = () => {
    grid.replaceChildren(...formFields(config, 'open')
      .filter((f) => f.key !== 'risk_class' || isQsms())
      .filter((f) => f.key !== 'action_taken')
      .map((f) => renderField(f, draft, { stage: 'open', onChange: persist, onTypeChange: paint, photos: { render: picker } })));
  };
  paint();

  const sendBtn = h('button', { class: 'btn btn-primario btn-grande', type: 'submit' }, t('Send card'));
  const form = h('form', { class: 'form form-cartao', novalidate: true }, grid, msg,
    h('div', { class: 'acoes acoes-envio' },
      h('button', { class: 'btn', type: 'button', onclick: async () => {
        if (!await confirm(t('Discard what was filled in?'))) return;
        await clearDraft(draftKey()); location.hash = '#/meus';
      } }, t('Discard')),
      sendBtn));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    grid.querySelectorAll('.campo').forEach((c) => { c.classList.remove('com-erro'); c.querySelector('.campo-erro').textContent = ''; });
    const missing = missingOnOpen(draft, config);
    if (missing.length) {
      for (const k of missing) {
        const c = grid.querySelector(`[data-campo="${k}"]`);
        if (c) { c.classList.add('com-erro'); c.querySelector('.campo-erro').textContent = t('Required'); }
      }
      const first = grid.querySelector('.com-erro');
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      first?.querySelector('input, select, textarea')?.focus();
      msg.className = 'envio-msg aviso aviso-perigo'; msg.dataset.tipo = 'faltando';
      msg.textContent = t('Fill in the required fields: {list}', { list: missing.map((k) => fieldLabel(config.fields.find((f) => f.key === k))).join(', ') });
      return;
    }
    clearTimeout(timer);
    await saveDraft(draftKey(), draft);
    sendBtn.disabled = true;
    const item = { client_id: draft.client_id, unit_id: state.unit.id, payload: openPayload(draft, { email: myEmail(), name: myName() }),
      photos: draft.photos, created_at: new Date().toISOString(), summary: String(draft.description || '').slice(0, 80) };
    const r = await send(item, msg);
    sendBtn.disabled = false;
    if (r.ok || r.card_id) { finished = true; clearTimeout(timer); await clearDraft(draftKey()); ctx.refreshPending?.(); }
    if (r.ok) done(el, r);
    else if (r.card_id) renderPending(el, await listOutbox(state.unit.id), ctx);
  });

  clear(el,
    h('header', { class: 'pag-topo' }, h('div', {}, h('p', { class: 'label' }, `${PRODUCT()} · ${state.unit.name}`), h('h1', {}, t('New observation card')))),
    pending.length ? h('div', { class: 'aviso aviso-alerta' }, t('{n} card(s) not fully sent from this device.', { n: pending.length }),
      h('a', { class: 'btn btn-peq', href: '#/novo?pendente=1' }, t('Finish sending'))) : null,
    riskMatrixGuide({ storeKey: 'obs:matriz-novo' }),
    h('section', { class: 'cartao' },
      h('p', { class: 'muted' }, hasMatrix()
        ? t('Fields marked with * are required. The QSMS evaluator classifies the risk later with the matrix above. What you type is kept on this device until it is sent.')
        : t('Fields marked with * are required. You can send it before the QSMS classification and the final action. What you type is kept on this device until it is sent.')),
      form));
}

// Envia mostrando o andamento. Falha de conexão: mensagem clara, preenchimento preservado.
async function send(item, msg) {
  msg.className = 'envio-msg aviso aviso-info';
  const total = item.photos.filter((p) => p.status !== 'uploaded').length;
  let n = 0;
  const r = await submit(sb, item, (p) => {
    if (p.stage === 'card') msg.textContent = t('Sending the card…');
    if (p.stage === 'photo') msg.textContent = t('Sending photo {n} of {total}…', { n: ++n, total });
  });
  if (r.ok) return r;
  msg.className = 'envio-msg aviso aviso-perigo';
  if (r.stage === 'card') {
    msg.textContent = r.network
      ? t('No connection. Nothing was lost: the card is saved on this device. Try again when the connection returns; it will not be duplicated.')
      : actionError(r.error);
  } else {
    msg.textContent = t('Card {p} saved, but {n} photo(s) failed to send. Try again to finish.', { p: r.protocol, n: r.failed.length });
  }
  return r;
}

function done(el, r) {
  toast(t('Card {p} sent.', { p: r.protocol }));
  clear(el, h('section', { class: 'cartao confirmacao' },
    h('p', { class: 'label' }, t('Card sent')),
    h('h1', { class: 'protocolo' }, r.protocol),
    h('p', {}, t('Keep this protocol to follow up the card. The QSMS will analyse and classify it.')),
    h('div', { class: 'acoes' },
      h('a', { class: 'btn', href: `#/cartao/${r.card_id}` }, t('Open the card')),
      h('a', { class: 'btn btn-primario', href: '#/novo', onclick: () => setTimeout(() => window.dispatchEvent(new HashChangeEvent('hashchange')), 0) }, t('New observation card')))));
}

// Envios que ficaram na fila deste aparelho: concluir sem duplicar
function renderPending(el, items, ctx) {
  const list = h('div', { class: 'fila-lista' });
  const paint = () => clear(list, items.map((it) => {
    const msg = h('div', { class: 'envio-msg' });
    const failed = it.photos.filter((p) => p.status !== 'uploaded').length;
    return h('div', { class: 'cartao fila-item' },
      h('div', { class: 'cartao-topo' },
        h('div', {}, h('b', {}, it.protocol || t('Card not yet registered')), h('p', { class: 'muted' }, it.summary || '')),
        h('div', { class: 'acoes' },
          h('button', { class: 'btn btn-primario', type: 'button', onclick: async (e) => {
            e.target.disabled = true;
            const r = await send(it, msg);
            e.target.disabled = false;
            ctx.refreshPending?.();
            if (r.ok) { items = items.filter((x) => x !== it); if (!items.length) return done(el, r); toast(t('Card {p} sent.', { p: r.protocol })); paint(); }
          } }, t('Try again')),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            if (!await confirm(it.card_id ? t('The card already exists; only the photos not sent will be discarded. Continue?') : t('Discard this card that was not sent?'))) return;
            await removeOutbox(it.client_id); items = items.filter((x) => x !== it); ctx.refreshPending?.(); paint();
          } }, t('Discard')))),
      h('p', { class: 'muted' }, it.card_id ? t('{n} photo(s) still to send.', { n: failed }) : t('The card was not received by the server yet.')),
      photoPicker(it.photos, {}), msg);
  }), items.length ? null : h('div', { class: 'vazio' }, t('Nothing pending.')));
  paint();
  clear(el, h('header', { class: 'pag-topo' }, h('div', {}, h('h1', {}, t('Finish sending')))),
    h('p', { class: 'muted' }, t('These cards were filled in on this device and the connection failed before the end. Trying again finishes the same submission, without duplicating.')),
    list, h('div', { class: 'acoes' }, h('a', { class: 'btn', href: '#/novo' }, t('New observation card'))));
}
