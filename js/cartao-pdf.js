// PDF individual do cartão (folha A4 no padrão NeoRadar). Abre a janela de impressão do navegador (Salvar como PDF).
// Só entram os campos que o perfil pode ler; fotos da observação e evidências de conclusão em blocos separados.
import { t, fmt, printFrame, generatedBy } from './ui.js';
import { state, signedUrl } from './db.js';
import { lang } from './i18n.js';
import { formFields, canReadField } from './obs-rules.js';
import { assignedText, fieldLabel, fieldText, STATUS_LABEL, ACTION_LABEL, optLabel, PRODUCT } from './obs-ui.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nl = (s) => esc(s).replace(/\n/g, '<br>');

export async function cardPdf({ card, actions, events, files, config, role }) {
  const win = printFrame();
  const urls = {};
  await Promise.all(files.filter((f) => /^image\//.test(f.mime)).map(async (f) => { try { urls[f.id] = await signedUrl(f.path, 900); } catch { /* sem permissão */ } }));
  const logo = new URL('img/neoradar-horizontal-fundo-claro.png', location.href).href;
  const fields = formFields(config, 'treatment').filter((f) => canReadField(f, role) && !['photos'].includes(f.key));
  const row = (l, v) => `<tr><th>${esc(l)}</th><td>${nl(v || '—')}</td></tr>`;
  const imgs = (list) => (list.length ? `<div class="fotos">${list.map((f) => (urls[f.id] ? `<figure><img src="${urls[f.id]}"><figcaption>${esc(f.file_name)}</figcaption></figure>` : `<figure class="arq">${esc(f.file_name)}</figure>`)).join('')}</div>` : `<p class="vazio">${esc(t('No photos.'))}</p>`);
  const A = ACTION_LABEL(); const S = STATUS_LABEL();
  const acts = actions.map((a) => `<div class="acao"><p><b>#${a.seq}</b> · ${esc(A[a.status])} · ${esc(t('Responsible'))}: ${esc(a.responsible_name || a.responsible_email)} · ${esc(t('Deadline'))}: ${esc(fmt.date(a.due_date))}</p>
    <p>${nl(a.description)}</p>${a.execution_text ? `<p><i>${esc(t('Execution'))}:</i> ${nl(a.execution_text)}${a.executed_at ? ` <small>(${esc(a.executed_by_name || a.executed_by)} · ${esc(fmt.dateTime(a.executed_at))})</small>` : ''}</p>` : ''}
    ${files.some((f) => f.kind === 'evidence' && f.action_id === a.id) ? `<p class="lbl">${esc(t('Completion evidence'))}</p>${imgs(files.filter((f) => f.kind === 'evidence' && f.action_id === a.id))}` : ''}</div>`).join('');
  const tl = events.map((e) => `<tr><td class="m">${esc(fmt.dateTime(e.at))}</td><td>${esc(e.actor_name || e.actor || '')}</td><td>${esc(e.kind === 'status' || e.kind === 'reopened' ? `${S[e.old_value] || e.old_value || ''} → ${S[e.new_value] || e.new_value}` : e.kind === 'classified' ? `${optLabel('risk_class', e.old_value)} → ${optLabel('risk_class', e.new_value)}` : (e.new_value || ''))}${e.comment && !e.comment.startsWith('observer:') ? ` — ${esc(e.comment)}` : ''}</td></tr>`).join('');

  const html = `<!doctype html><html lang="${lang()}"><head><meta charset="utf-8"><title>${esc(card.protocol)} · ${esc(PRODUCT())}</title>
<style>
@page { size: A4 portrait; margin: 14mm 12mm; }
body { font: 10.5pt/1.4 'Instrument Sans', Arial, sans-serif; color: #0a1324; margin: 0; }
header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0a1324; padding-bottom: 6px; margin-bottom: 10px; }
header img { height: 28px; } h1 { font: 700 18pt 'Big Shoulders', Arial, sans-serif; margin: 0; letter-spacing: .02em; }
.sub { color: #46536a; font-size: 9pt; } h2 { font: 700 11pt Arial; text-transform: uppercase; letter-spacing: .06em; margin: 14px 0 6px; border-bottom: 1px solid #c8d0dc; }
table { width: 100%; border-collapse: collapse; } th, td { text-align: left; vertical-align: top; padding: 3px 6px; border-bottom: 1px solid #e3e7ee; }
th { width: 34%; color: #46536a; font-weight: 700; } .m { white-space: nowrap; font-family: 'DM Mono', monospace; font-size: 9pt; }
.fotos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; } figure { margin: 0; break-inside: avoid; } figure img { width: 100%; height: 48mm; object-fit: cover; border: 1px solid #c8d0dc; }
figcaption { font-size: 8pt; color: #46536a; } .arq { border: 1px dashed #c8d0dc; padding: 10px; font-size: 9pt; }
.acao { border: 1px solid #c8d0dc; padding: 6px 8px; margin-bottom: 6px; break-inside: avoid; } .acao p { margin: 2px 0; } .lbl { font-weight: 700; font-size: 9pt; }
.vazio { color: #46536a; font-style: italic; } footer { margin-top: 14px; font-size: 8pt; color: #46536a; border-top: 1px solid #c8d0dc; padding-top: 4px; }
</style></head><body>
<header><div><h1>${esc(card.protocol)}</h1><div class="sub">${esc(t('Observation card'))} · ${esc(state.unit.name)} · ${esc(S[card.status])}</div></div><img src="${logo}" alt="NeoRadar"></header>
<h2>${esc(t('Observation'))}</h2>
<table>${fields.map((f) => row(fieldLabel(f), fieldText(f, card))).join('')}
${card.filled_by_email && card.filled_by_email !== card.observer_email ? row(t('Filled in by'), card.filled_by_name || card.filled_by_email) : ''}
${row(t('Opened on'), fmt.dateTime(card.created_at))}
${card.assigned_department || card.assigned_email ? row(t('Directed to'), assignedText(card)) : ''}
${card.closed_at ? row(t('Closed by'), `${card.closed_by_name || card.closed_by} · ${fmt.dateTime(card.closed_at)}`) : ''}</table>
<h2>${esc(t('Observation photos'))}</h2>${imgs(files.filter((f) => f.kind === 'observation'))}
<h2>${esc(t('Actions'))}</h2>${acts || `<p class="vazio">${esc(t('No actions assigned yet.'))}</p>`}
<h2>${esc(t('Timeline'))}</h2><table>${tl}</table>
<footer>${generatedBy()}</footer>
</body></html>`;
  win.document.open(); win.document.write(html); win.document.close();
  const imgsEls = [...win.document.images];
  await Promise.all(imgsEls.map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; }))));
  setTimeout(() => win.print(), 200);
}
