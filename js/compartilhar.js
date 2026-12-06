// Links de acesso: o link de um cartão ou do formulário de novo cartão, para copiar ou enviar (WhatsApp, e-mail).
// Quem abre o link e ainda não entrou passa pelo login do NeoRadar Systems e volta para a mesma tela.
import { h, t, toast, modal } from './ui.js';
import { state } from './db.js';

const base = () => location.href.split('#')[0].split('?')[0];
export const cardLink = (id) => `${base()}#/cartao/${id}`;
export const newCardLink = () => `${base()}#/novo`;

async function copy(text, input) {
  try { await navigator.clipboard.writeText(text); }
  catch { input?.select(); try { document.execCommand('copy'); } catch { /* sem área de transferência */ } }
  toast(t('Link copied.'));
}

// title: título da janela; url: link; message: texto que acompanha o link no WhatsApp/e-mail
export function shareModal(title, url, message) {
  const input = h('input', { type: 'text', readonly: true, value: url, class: 'link-acesso', 'aria-label': t('Access link'), onfocus: (e) => e.target.select() });
  const text = `${message}\n${url}`;
  const native = typeof navigator.share === 'function'
    ? h('button', { class: 'btn', type: 'button', onclick: () => navigator.share({ title, text: message, url }).catch(() => {}) }, t('Share…')) : null;
  modal(title, h('div', { class: 'form compartilhar' },
    h('p', { class: 'muted' }, t('Whoever opens the link signs in with NeoRadar Systems and goes straight to this screen. Only people with access to the Observation Cards of {unit} can open it.', { unit: state.unit?.name || '' })),
    h('div', { class: 'link-linha' }, input, h('button', { class: 'btn btn-primario', type: 'button', onclick: () => copy(url, input) }, t('Copy link'))),
    h('div', { class: 'acoes acoes-compartilhar' },
      h('a', { class: 'btn', href: `https://wa.me/?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener' }, 'WhatsApp'),
      h('a', { class: 'btn', href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}` }, t('E-mail')),
      native)), { width: '560px' });
}

export const shareCard = (card) => shareModal(t('Card link {p}', { p: card.protocol }), cardLink(card.id),
  t('Observation card {p} ({unit}): {desc}', { p: card.protocol, unit: state.unit?.name || '', desc: String(card.description || '').slice(0, 120) }));
export const shareNewCard = () => shareModal(t('Link to open a new card'), newCardLink(),
  t('Open an observation card for {unit} through this link:', { unit: state.unit?.name || '' }));
