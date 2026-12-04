// Languages: English is the key and the default; DICT has Portuguese, Spanish and Norwegian.
// First visit: uses the language chosen in the NeoRadar Systems hub (same domain), if any.
// Changing language reloads the screen. Theme key shared with the other NeoRadar systems.
import { DICT } from './i18n-dict.js';
import { ES } from './i18n-es.js';
import { OBS_T } from './i18n-obs.js';

export const LANGS = ['pt', 'en', 'es', 'no'];
DICT.es = { ...ES };
for (const [en, pt, no, es] of OBS_T) { DICT.pt[en] = pt; DICT.no[en] = no; DICT.es[en] = es; }

let lang_ = 'en';
try { lang_ = localStorage.getItem('nr-idioma') || localStorage.getItem('nre-lang') || 'en'; } catch { /* no storage */ }
if (!LANGS.includes(lang_)) lang_ = 'en';
document.documentElement.lang = ({ no: 'nb', pt: 'pt-BR', es: 'es', en: 'en' })[lang_];
document.documentElement.setAttribute('translate', 'no');

export const lang = () => lang_;
export const locale = () => ({ pt: 'pt-BR', en: 'en-GB', no: 'nb-NO', es: 'es-ES' })[lang_];

// t('Text {n}', { n: 3 })
export function t(text, vars) {
  let s = lang_ === 'en' ? text : (DICT[lang_]?.[text] ?? text);
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
  return s;
}

export function setLang(n) {
  if (!LANGS.includes(n) || n === lang_) return;
  try { localStorage.setItem('nre-lang', n); localStorage.setItem('nr-idioma', n); } catch { /* no storage */ }
  location.reload();
}
// Theme: dark (default), light or auto (follows the device). Saved choice shared with the other NeoRadar systems.
const RT = document.documentElement;
const MQ = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
const THEMES = ['dark', 'light', 'auto'];
let themeMode_ = 'dark';
try { const saved = localStorage.getItem('dcp-theme'); if (THEMES.includes(saved)) themeMode_ = saved; } catch { /* no storage */ }
function applyTheme() {
  const eff = themeMode_ === 'auto' ? (MQ?.matches ? 'light' : 'dark') : themeMode_;
  RT.setAttribute('data-theme', eff);
  RT.setAttribute('data-theme-mode', themeMode_);
}
applyTheme();
MQ?.addEventListener?.('change', () => { if (themeMode_ === 'auto') applyTheme(); });
export const themeMode = () => themeMode_;
export const darkTheme = () => RT.getAttribute('data-theme') === 'dark';
// Dark -> Light -> Auto -> Dark
export function toggleTheme() {
  themeMode_ = THEMES[(THEMES.indexOf(themeMode_) + 1) % THEMES.length];
  try { localStorage.setItem('dcp-theme', themeMode_); } catch { /* no storage */ }
  applyTheme();
}

export const FLAGS = {
  pt: '<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#009c3b"/><path d="M10 1.6 18.2 7 10 12.4 1.8 7z" fill="#ffdf00"/><circle cx="10" cy="7" r="3.1" fill="#002776"/><path d="M7 6.3c2-.5 4.2-.3 6 .7" stroke="#fff" stroke-width=".55" fill="none"/></svg>',
  en: '<svg viewBox="0 0 60 42" aria-hidden="true"><rect width="60" height="42" fill="#012169"/><path d="M0 0 60 42M60 0 0 42" stroke="#fff" stroke-width="8"/><path d="M0 0 60 42M60 0 0 42" stroke="#C8102E" stroke-width="3"/><path d="M30 0v42M0 21h60" stroke="#fff" stroke-width="12"/><path d="M30 0v42M0 21h60" stroke="#C8102E" stroke-width="7"/></svg>',
  es: '<svg viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#AA151B"/><rect y="5" width="30" height="10" fill="#F1BF00"/></svg>',
  no: '<svg viewBox="0 0 22 16" aria-hidden="true"><rect width="22" height="16" fill="#BA0C2F"/><path d="M6 0v16M0 8h22" stroke="#fff" stroke-width="4"/><path d="M6 0v16M0 8h22" stroke="#00205B" stroke-width="2"/></svg>',
};
export const LANG_LABEL = { pt: 'PT-BR', en: 'EN', es: 'ES', no: 'NO' };
export const LANG_TITLE = { pt: 'Português (Brasil)', en: 'English', es: 'Español', no: 'Norsk' };
export const AUTO = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg>';
export const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
export const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
