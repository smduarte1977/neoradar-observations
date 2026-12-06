// Administrador apaga cartões (ex.: linhas importadas que não são desta unidade). O banco guarda cada cartão apagado
// por inteiro (cartão, ações, histórico e anexos) com quem apagou e quando, para recuperar se for preciso.
import { h, t, toast, modal } from './ui.js';
import { rpc, state } from './db.js';
import { actionError } from './obs-ui.js';

export function deleteCards(cards, after) {
  if (!cards.length) return;
  const word = t('DELETE');
  const reason = h('textarea', { rows: 2, maxlength: 500, placeholder: t('Ex.: card from another vessel') });
  const typed = h('input', { type: 'text', autocomplete: 'off', 'aria-label': t('Type {w} to confirm', { w: word }) });
  const err = h('div', { class: 'form-erro', role: 'alert' });
  const ok = h('button', { class: 'btn btn-perigo', type: 'button', disabled: true }, t('Delete {n} card(s)', { n: cards.length }));
  typed.addEventListener('input', () => { ok.disabled = typed.value.trim().toUpperCase() !== word.toUpperCase(); });
  let m;
  ok.addEventListener('click', async () => {
    ok.disabled = true; err.textContent = '';
    try {
      const n = await rpc('obs_delete_cards', { p_unit: state.unit.id, p_cards: cards.map((c) => c.id), p_reason: reason.value.trim() || null });
      toast(t('{n} card(s) deleted.', { n }));
      m.close(); after?.();
    } catch (e) { err.textContent = actionError(e); ok.disabled = false; }
  });
  m = modal(t('Delete cards'), h('div', { class: 'form' },
    h('p', {}, t('These {n} card(s) will leave the lists, indicators and exports:', { n: cards.length })),
    h('ul', { class: 'lista-apagar' }, cards.slice(0, 50).map((c) => h('li', {}, h('b', {}, c.protocol), ` · ${String(c.description || '').slice(0, 70)}`)),
      cards.length > 50 ? h('li', {}, t('…and {n} more', { n: cards.length - 50 })) : null),
    h('div', { class: 'campo' }, h('label', {}, t('Reason (optional)')), reason),
    h('div', { class: 'campo' }, h('label', {}, t('Type {w} to confirm', { w: word })), typed),
    h('p', { class: 'muted small' }, t('A copy of each card stays in the deletion record, with who deleted it and when.')),
    err, h('div', { class: 'acoes' }, h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, t('Cancel')), ok)), { width: '560px' });
}
