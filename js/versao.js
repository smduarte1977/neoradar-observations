// Automatic update: every open Emissions screen checks version.json. When a new version is published
// the page reloads by itself as soon as nobody is typing (open form or modal waits; a banner offers to update now).
import { h, t } from './ui.js';

const URL_V = 'version.json';
let atual = null;
let faixa = null;
let esperando = null;

async function ler() {
  try {
    const r = await fetch(`${URL_V}?_=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()).v || null;
  } catch { return null; }
}

// someone is typing: focused field, open modal or a form field with text
function ocupado() {
  if (document.querySelector('.modal-fundo')) return true;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'date' && a.type !== 'search' && String(a.value || '').trim()) return true;
  // a daily-entry form half filled (not saved yet)
  return [...document.querySelectorAll('.app-painel input:not([readonly]):not([type=checkbox]), .app-painel textarea')].some((x) => String(x.value || '').trim());
}

function mostrarFaixa() {
  if (faixa) return;
  faixa = h('div', { class: 'faixa-versao', role: 'status' },
    h('span', {}, t('A new version of the system was published.')),
    h('button', { class: 'btn btn-peq', type: 'button', onclick: () => location.reload() }, t('Update now')));
  document.body.append(faixa);
}

async function verificar() {
  const v = await ler();
  if (!v) return;
  if (atual === null) { atual = v; return; }
  if (v === atual) return;
  if (!ocupado() || document.visibilityState === 'hidden') { location.reload(); return; }
  mostrarFaixa();
  // waits for the person to finish: tries again every 15 s
  if (!esperando) esperando = setInterval(() => { if (!ocupado()) location.reload(); }, 15000);
}

export function iniciarVersao() {
  verificar();
  setInterval(verificar, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verificar(); });
}
