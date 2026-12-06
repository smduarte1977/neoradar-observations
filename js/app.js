// NeoRadar · OBS Card (Cartões de Observação). Login só pelo NeoRadar Systems (neoradarsystems.com/sayan-polaris):
// quem chega sem a sessão central vai para lá; quem tem o módulo obs-card liberado no controle de acessos entra direto.
import { iniciarIcones, iconeEl } from './icones.js';
import { sb, q, state, role, isQsms, isAdmin, resetUnitCache, loadBase } from './db.js';
import { MODULO, HUB_LOGIN, SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { h, clear, t, langBar, errorMsg, badge } from './ui.js';
import { iniciarVersao } from './versao.js';
import { entrarAutomatico, sairDeTudo } from './nr-login-central.js';
import { central } from './central.js';
import { PRODUCT, parseHash, ROLE_LABEL } from './obs-ui.js';
import { listOutbox } from './outbox.js';

const cfgCentral = { central, local: sb, modulo: MODULO, localUrl: SUPABASE_URL, localChave: SUPABASE_KEY };
// Link de acesso (ex.: #/cartao/<id>): guarda a tela pedida antes do login e volta para ela depois
const DESTINO = 'nr-obs-destino';
function guardarDestino() {
  try { if (location.hash.length > 2) localStorage.setItem(DESTINO, JSON.stringify({ hash: location.hash, at: Date.now() })); } catch { /* sem armazenamento */ }
}
function restaurarDestino() {
  try {
    const d = JSON.parse(localStorage.getItem(DESTINO) || 'null');
    localStorage.removeItem(DESTINO);
    if (d && Date.now() - d.at < 2 * 3600e3 && location.hash.length <= 2 && /^#\/(cartao|novo|unidade|meus|acoes|painel)\b/.test(d.hash)) history.replaceState(null, '', d.hash);
  } catch { /* sem armazenamento */ }
}
const irParaLogin = () => { guardarDestino(); location.replace(HUB_LOGIN); };
const signOutAll = () => sairDeTudo(cfgCentral).finally(irParaLogin);

iniciarIcones();
iniciarVersao();
const root = document.getElementById('raiz');

function brand() {
  return h('div', { class: 'marca' },
    h('img', { class: 'marca-logo so-escuro', src: 'img/neoradar-horizontal-fundo-escuro.png', alt: 'NeoRadar' }),
    h('img', { class: 'marca-logo so-claro', src: 'img/neoradar-horizontal-fundo-claro.png', alt: 'NeoRadar' }),
    h('b', { class: 'marca-nome' }, PRODUCT()),
    h('small', { class: 'marca-unidade' }, `${t('Unit')}: ${(state.unit?.name || 'Sayan Polaris').toUpperCase()}`));
}
function message(title, text, actions) {
  clear(root, h('div', { class: 'login' }, h('div', { class: 'login-caixa' }, brand(), h('h2', {}, title), h('p', { class: 'muted' }, text),
    h('div', { class: 'acoes' }, actions), langBar())));
}
const semAcesso = () => message(t('No access'), t('You do not have access to the Observation Cards. Ask the administrator.'),
  h('a', { class: 'btn', href: HUB_LOGIN }, t('Back to the unit menu')));

async function start() {
  let r;
  try { r = await entrarAutomatico(cfgCentral); } catch { r = { session: null, motivo: 'indisponivel' }; }
  if (!r.session) {
    if (r.motivo === 'sem_central' || r.motivo === 'senha_provisoria' || r.motivo === 'login') {
      guardarDestino();
      message(t('Sign in through NeoRadar Systems'), t('Opening NeoRadar Systems…'), h('a', { class: 'btn btn-primario', href: HUB_LOGIN }, t('Sign in')));
      setTimeout(irParaLogin, 900);
      return;
    }
    if (r.motivo === 'sem_acesso') return semAcesso();
    return message(t('Could not sign in now. Try again.'), '', [
      h('button', { class: 'btn btn-primario', type: 'button', onclick: () => location.reload() }, t('Try again')),
      h('a', { class: 'btn', href: HUB_LOGIN }, t('Back to the unit menu'))]);
  }
  state.user = r.session.user;
  const email = r.session.user.email.toLowerCase();
  try {
    state.access = await q(sb.from('access_list').select('email, name, active').eq('email', email).maybeSingle());
    const members = await q(sb.from('obs_members').select('role, name, company, department, active, unit:logbook_units(id, code, name, active)').eq('email', email).eq('active', true));
    state.units = members.filter((m) => m.unit?.active).map((m) => ({ ...m.unit, role: m.role, me: { name: m.name, company: m.company, department: m.department } }));
  } catch (e) { return message(t('Could not load your access'), errorMsg(e), h('a', { class: 'btn', href: HUB_LOGIN }, t('Back to the unit menu'))); }
  if (!state.access?.active || !state.units.length) return semAcesso();
  let wanted = null;
  try { wanted = localStorage.getItem('nr-obs-unidade') || localStorage.getItem('nr-unidade'); } catch { /* sem armazenamento */ }
  await selectUnit((state.units.find((u) => u.code === wanted) || state.units[0]).code);
  restaurarDestino();
  layout();
  window.addEventListener('hashchange', navigate);
  navigate();
}
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') irParaLogin(); });

async function selectUnit(code) {
  const u = state.units.find((x) => x.code === code);
  if (!u) return;
  state.unit = u; state.role = u.role; state.me = { ...u.me, name: u.me?.name || state.access?.name || state.user.email };
  resetUnitCache();
  try { localStorage.setItem('nr-obs-unidade', code); } catch { /* sem armazenamento */ }
  await loadBase();
}

// ---------------------------------------------------------------- layout (mesmo padrão do Maintenance Logbook)
let content;
let pendingBar;
const ROUTES = [
  { route: 'novo', title: 'New observation card', ico: 'list', mod: () => import('./pages/novo.js'), cta: true },
  { route: 'meus', title: 'My cards', ico: 'list', mod: () => import('./pages/lista.js'), scope: 'mine' },
  { route: 'unidade', title: 'Unit cards', ico: 'list', mod: () => import('./pages/lista.js'), scope: 'unit', qsms: true },
  { route: 'cartao', title: 'Observation card', mod: () => import('./pages/cartao.js'), hidden: true },
  { route: 'painel', title: 'Indicators', ico: 'chart', mod: () => import('./pages/painel.js') },
  { route: 'acoes', title: 'Overdue actions', ico: 'relogio', mod: () => import('./pages/acoes.js') },
  { route: 'config', title: 'Configure fields and columns', ico: 'engrenagem', mod: () => import('./pages/config.js'), admin: true },
];
const visible = (r) => !r.hidden && (!r.admin || isAdmin()) && (!r.qsms || isQsms());

function layout() {
  const app = h('div', { class: 'app' });
  const closeMenu = () => app.classList.remove('menu-aberto');
  const menu = h('ul', { class: 'menu' }, ROUTES.filter(visible).map((r) =>
    h('li', {}, h('a', { href: `#/${r.route}`, 'data-rota': r.route, class: r.cta ? 'menu-cta' : null, onclick: closeMenu },
      h('span', { class: 'ico' }, r.cta ? '+' : iconeEl(r.ico)), t(r.title)))));
  const unitSel = state.units.length > 1
    ? h('select', { class: 'sel-unidade', 'aria-label': t('Unit'), onchange: async (e) => { await selectUnit(e.target.value); layout(); location.hash = '#/meus'; navigate(); } },
        state.units.map((u) => h('option', { value: u.code, selected: u.code === state.unit.code }, u.name)))
    : null;
  content = h('main', { class: 'conteudo', id: 'conteudo' });
  pendingBar = h('div', { class: 'fila-envio', hidden: true });
  app.append(
    h('aside', { class: 'lateral' }, brand(), unitSel, menu,
      h('div', { class: 'usuario' },
        h('b', {}, state.me?.name || state.user.email),
        h('span', {}, ROLE_LABEL()[role()] || role()), h('br'),
        h('button', { onclick: signOutAll }, t('Sign out')))),
    h('div', {},
      h('div', { class: 'topo-mobile' },
        h('button', { 'aria-label': t('Open menu'), onclick: (e) => { e.stopPropagation(); app.classList.toggle('menu-aberto'); } }, '☰'),
        h('span', { class: 'topo-marca' },
          h('img', { class: 'topo-simbolo so-escuro', src: 'img/neoradar-simbolo.png', alt: '' }),
          h('img', { class: 'topo-simbolo so-claro', src: 'img/neoradar-simbolo-fundo-claro.png', alt: '' }),
          h('b', { class: 'marca-nome' }, PRODUCT())),
        h('a', { class: 'btn btn-primario btn-peq topo-novo', href: '#/novo', 'aria-label': t('New observation card') }, '+')),
      h('div', { class: 'conteudo-wrap' }, h('div', { class: 'barra-topo' }, isQsms() ? badge('QSMS', 'info') : null, langBar()), pendingBar, content)));
  app.addEventListener('click', (e) => {
    if (app.classList.contains('menu-aberto') && !e.target.closest('.lateral') && !e.target.closest('.topo-mobile')) closeMenu();
  });
  clear(root, app);
}

// Envios que ficaram na fila (conexão caiu): aviso no topo com link para concluir
export async function refreshPending() {
  if (!pendingBar) return;
  const items = await listOutbox(state.unit.id);
  pendingBar.hidden = !items.length;
  clear(pendingBar, items.length ? [
    h('span', {}, t('{n} card(s) not fully sent from this device.', { n: items.length })),
    h('a', { class: 'btn btn-peq btn-primario', href: '#/novo?pendente=1' }, t('Finish sending'))] : null);
}
window.addEventListener('online', () => refreshPending());

async function navigate() {
  const { route, params, query } = parseHash();
  let def = ROUTES.find((r) => r.route === route) || ROUTES[1];
  if ((def.admin && !isAdmin()) || (def.qsms && !isQsms())) def = ROUTES[1];
  document.querySelectorAll('.menu a').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === def.route
    || (def.route === 'cartao' && a.dataset.rota === (query.get('de') || 'meus'))));
  document.title = `${t(def.title)} · ${PRODUCT()} · NeoRadar`;
  clear(content, h('div', { class: 'carregando' }, h('span', { class: 'spinner' }), t('Loading…')));
  refreshPending();
  try {
    const mod = await def.mod();
    const target = h('div');
    await mod.render(target, params, query, { scope: def.scope, refreshPending });
    clear(content, target);
    window.scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    clear(content, h('div', { class: 'aviso aviso-perigo' }, errorMsg(e)));
  }
}

start().catch((e) => message(t('Error starting the system'), errorMsg(e), h('a', { class: 'btn', href: HUB_LOGIN }, t('Back to the unit menu'))));
