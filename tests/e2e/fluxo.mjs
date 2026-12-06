// Teste das telas no navegador (Playwright), no celular e no computador, contra o Postgres local com as migrações.
// Cobre: abertura com foto, recuperação após falha de conexão (sem duplicar), fluxo até o encerramento, criação de
// coluna sem código e permissões. Uso: ver tests/e2e/README.md
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { Pool } = require('pg');
const { chromium } = require('playwright');
const pool = new Pool({ user: process.env.PGUSER || 'postgres' });
const BASE = process.env.BASE || 'http://localhost:8787';
const SHOTS = process.env.SHOTS || 'tests/e2e/telas';
mkdirSync(SHOTS, { recursive: true });
const UNIT = 'da6148ce-4a6c-4785-874f-7bff19090f8e';
const results = [];
const pages = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try { await fn(); results.push(['OK', name, Date.now() - t0]); console.log(`OK   ${name}`); }
  catch (e) {
    results.push(['FAIL', name, Date.now() - t0, e.message]); console.log(`FAIL ${name}\n     ${e.stack}`);
    for (const [i, p] of pages.entries()) {
      const info = await p.evaluate(() => [location.hash, ...[...document.querySelectorAll('.envio-msg, .campo.com-erro, .aviso')].map((x) => `${x.className}: ${x.textContent.slice(0, 200)}`)]).catch(() => []);
      console.log(`     página ${i}:`, info.join(' | '));
      await p.screenshot({ path: `${SHOTS}/falha-${i}.png`, fullPage: true }).catch(() => {});
    }
    throw e;
  }
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function session(email) {
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ email, role: 'authenticated', exp, sub: email })}.teste`;
  return { access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: email, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } };
}
// PNG 2x2 vermelho
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');

const sql = async (q, v) => (await pool.query(q, v)).rows;

async function open(browser, email, { mobile = false, lang = 'pt' } = {}) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: 1366, height: 900 } });
  await ctx.addInitScript(([s, l]) => { localStorage.setItem('nr-obs-card-auth', s); localStorage.setItem('nr-idioma', l); }, [JSON.stringify(session(email)), lang]);
  const page = await ctx.newPage();
  pages.push(page);
  page.on('pageerror', (e) => console.log(`  [erro na página ${email}]`, e.message));
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}
const go = async (page, hash) => { await page.goto(`${BASE}/?t=${Date.now()}${hash}`); await page.waitForSelector('main.conteudo .carregando', { state: 'detached', timeout: 15000 }).catch(() => {}); await page.waitForTimeout(250); };

async function fillOpen(page, { desc, type = 'condicao_insegura', location = 'conves' }) {
  await page.selectOption('#c_company', 'granenergia');
  await page.selectOption('#c_location_unidade', 'bordo');
  await page.selectOption('#c_location', location);
  await page.selectOption('#c_observation_type', type);
  await page.fill('#c_description', desc);
  await page.fill('#c_risk_text', 'Queda de pessoas na escada');
  await page.check('text=Nenhuma ação imediata foi realizada');
  await page.fill('#c_suggestion', 'Fixar o corrimão e inspecionar os demais');
}

const browser = await chromium.launch();
try {
  // ------------------------------------------------------------ 1. abertura no celular, com foto e queda de conexão
  const obs = await open(browser, 'obs@t.com', { mobile: true });
  await step('Celular: formulário de abertura com os campos na ordem fixa (1 a 6, descrição logo após o tipo)', async () => {
    await go(obs.page, '#/novo');
    const order = await obs.page.$$eval('.form-grade > .campo', (els) => els.map((e) => e.dataset.campo));
    assert.deepEqual(order, ['observed_on', 'observer_name', 'company', 'reporter_department', 'location', 'location_detail', 'description', 'observation_type', 'subcategory', 'immediate_action', 'risk_text', 'suggestion', 'photos', 'wants_feedback']);
    assert.equal(await obs.page.inputValue('#c_observed_on'), new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }));
    assert.equal(await obs.page.locator('[data-campo="company"] .obrig').count(), 0, 'empresa é opcional');
    // matriz de risco de referência aberta no alto do formulário
    await obs.page.waitForSelector('.matriz-guia[open] .matriz-tabela');
    assert.equal(await obs.page.locator('.matriz-guia .matriz-celula').count(), 25);
    assert.ok(await obs.page.locator('.matriz-guia .matriz-exemplo:has-text("Médio (4 a 9)")').count(), 'exemplo explicado');
    // subcategoria "Reconhecimento" só aparece para observação positiva
    await obs.page.selectOption('#c_observation_type', 'condicao_insegura');
    assert.equal(await obs.page.locator('#c_subcategory option[value="reconhecimento"]').count(), 0);
    await obs.page.selectOption('#c_observation_type', 'boa_pratica');
    assert.equal(await obs.page.locator('#c_subcategory option[value="reconhecimento"]').count(), 1);
    await obs.page.selectOption('#c_subcategory', 'reconhecimento');
    await obs.page.selectOption('#c_observation_type', 'condicao_insegura');
    assert.equal(await obs.page.inputValue('#c_subcategory'), '', 'subcategoria inválida para o tipo é limpa');
    await obs.page.screenshot({ path: `${SHOTS}/00-celular-matriz.png`, fullPage: true });
  });
  await step('Celular: envio sem os obrigatórios mostra o que falta', async () => {
    await obs.page.click('button:has-text("Enviar cartão")');
    await obs.page.waitForSelector('.campo.com-erro[data-campo="description"]');
  });
  await step('Celular: abertura com foto + falha de conexão preserva o preenchimento e a nova tentativa não duplica', async () => {
    await fillOpen(obs.page, { desc: 'Corrimão solto na escada do convés principal' });
    await obs.page.setInputFiles('.fotos input[accept="image/*,application/pdf"]', { name: 'corrimao.png', mimeType: 'image/png', buffer: PNG });
    await obs.page.waitForSelector('.foto img');
    await obs.page.screenshot({ path: `${SHOTS}/01-celular-abertura.png`, fullPage: true });
    // a conexão cai na hora de enviar o cartão
    let dropped = 0;
    await obs.page.route('**/rest/v1/rpc/obs_create_card', (r) => { dropped++; return r.abort('internetdisconnected'); });
    await obs.page.click('button:has-text("Enviar cartão")');
    await obs.page.waitForSelector('text=Sem conexão. Nada foi perdido');
    assert.equal(dropped, 1);
    assert.equal((await sql('select count(*)::int n from obs_cards'))[0].n, 0);
    await obs.page.screenshot({ path: `${SHOTS}/02-celular-sem-conexao.png`, fullPage: true });
    // a pessoa recarrega a página: o preenchimento e a foto continuam lá
    await obs.page.unroute('**/rest/v1/rpc/obs_create_card');
    await go(obs.page, '#/novo');
    assert.equal(await obs.page.inputValue('#c_description'), 'Corrimão solto na escada do convés principal');
    assert.equal(await obs.page.locator('.foto').count(), 1);
    // nova tentativa: o servidor recebe, mas a resposta se perde (pior caso); a terceira tentativa devolve o mesmo cartão
    let lost = 0; let lostDone;
    const lostP = new Promise((ok) => { lostDone = ok; });
    await obs.page.route('**/rest/v1/rpc/obs_create_card', async (r) => {
      if (lost++ === 0) { const resp = await r.fetch(); if (resp.status() !== 200) console.log('     resposta perdida:', resp.status(), await resp.text()); await r.abort('connectionreset'); return lostDone(); }
      return r.continue();
    });
    await obs.page.click('button:has-text("Enviar cartão")');
    await lostP;
    await obs.page.waitForSelector('.envio-msg.aviso-perigo:has-text("Sem conexão. Nada foi perdido")');
    assert.equal((await sql('select count(*)::int n from obs_cards'))[0].n, 1, 'o servidor gravou uma vez');
    await obs.page.click('button:has-text("Enviar cartão")');
    await obs.page.waitForSelector('.confirmacao .protocolo');
    const prot = await obs.page.textContent('.confirmacao .protocolo');
    assert.match(prot, /^OBS-\d{4}-0001$/);
    assert.equal((await sql('select count(*)::int n from obs_cards'))[0].n, 1, 'sem duplicar');
    assert.equal((await sql("select count(*)::int n from obs_attachments where kind = 'observation'"))[0].n, 1, 'foto registrada');
    await obs.page.screenshot({ path: `${SHOTS}/03-celular-protocolo.png`, fullPage: true });
  });
  await step('Celular: foto que falha no envio fica marcada e é concluída em "Concluir envio"', async () => {
    await go(obs.page, '#/novo');
    await fillOpen(obs.page, { desc: 'Extintor sem lacre na oficina', location: 'oficina' });
    await obs.page.setInputFiles('.fotos input[accept="image/*,application/pdf"]', [{ name: 'a.png', mimeType: 'image/png', buffer: PNG }, { name: 'b.png', mimeType: 'image/png', buffer: Buffer.concat([PNG, Buffer.from([0])]) }]);
    let n = 0;
    await obs.page.route('**/storage/v1/object/obs-fotos/**', (r) => (n++ === 0 ? r.abort('internetdisconnected') : r.continue()));
    await obs.page.click('button:has-text("Enviar cartão")');
    await obs.page.waitForSelector('button:has-text("Tentar de novo")');
    await obs.page.waitForSelector('.foto-st.erro');
    await obs.page.screenshot({ path: `${SHOTS}/04-celular-foto-falhou.png`, fullPage: true });
    await obs.page.click('button:has-text("Tentar de novo")');
    await obs.page.waitForSelector('.confirmacao .protocolo');
    assert.equal(await obs.page.textContent('.confirmacao .protocolo'), (await sql("select protocol from obs_cards where description like 'Extintor%'"))[0].protocol);
    assert.equal((await sql("select count(*)::int n from obs_attachments a join obs_cards c on c.id = a.card_id where c.description like 'Extintor%'"))[0].n, 2);
  });
  await step('Celular: Meus cartões lista os dois cartões', async () => {
    await go(obs.page, '#/meus');
    assert.equal(await obs.page.locator('table.tabela tbody tr').count(), 2);
    await obs.page.screenshot({ path: `${SHOTS}/05-celular-meus-cartoes.png`, fullPage: true });
  });
  await step('Permissão: observador não abre Cartões da unidade nem Configurar', async () => {
    assert.equal(await obs.page.locator('.menu a[data-rota="unidade"]').count(), 0);
    assert.equal(await obs.page.locator('.menu a[data-rota="config"]').count(), 0);
    await go(obs.page, '#/unidade');
    assert.equal(await obs.page.textContent('h1'), 'Meus cartões');
  });

  const card1 = (await sql("select id, protocol from obs_cards where description like 'Corrimão%'"))[0];

  // ------------------------------------------------------------ 2. outro observador não vê
  const other = await open(browser, 'outro@t.com');
  await step('Permissão: outro observador não vê o cartão nem a foto (endereço direto)', async () => {
    await go(other.page, '#/meus');
    await other.page.waitForSelector('.vazio');
    await go(other.page, `#/cartao/${card1.id}`);
    await other.page.waitForSelector('text=Cartão não encontrado.');
  });

  // ------------------------------------------------------------ 3. QSMS no computador
  const q = await open(browser, 'qsms@t.com');
  await step('Computador/QSMS: Cartões da unidade com filtros e busca por protocolo', async () => {
    await go(q.page, '#/unidade');
    assert.equal(await q.page.locator('table.tabela tbody tr').count(), 2);
    await go(q.page, `#/unidade?q=${card1.protocol}`);
    assert.equal(await q.page.locator('table.tabela tbody tr').count(), 1);
    await go(q.page, '#/unidade?local=oficina');
    assert.equal(await q.page.locator('table.tabela tbody tr').count(), 1);
    await go(q.page, '#/unidade');
    await q.page.screenshot({ path: `${SHOTS}/06-computador-cartoes-unidade.png` });
  });
  await step('QSMS: analisa, classifica e atribui ação ao observador', async () => {
    await go(q.page, `#/cartao/${card1.id}?de=unidade`);
    await q.page.click('button:has-text("Iniciar análise")');
    await q.page.waitForSelector('.selo-obs-em_analise');
    await q.page.click('button:has-text("Classificar risco")');
    // clicar na célula Provável × Moderado (4 × 3 = 12) preenche frequência, severidade e a classe Alto
    await q.page.click('.modal button.matriz-celula[aria-label^="Provável × Moderado"]');
    assert.equal(await q.page.inputValue('#cls_freq'), 'p4');
    assert.equal(await q.page.inputValue('#cls_sev'), 's3');
    assert.equal(await q.page.inputValue('.modal .campo:has(label:text-is("Classificação do risco")) select'), 'alto');
    await q.page.screenshot({ path: `${SHOTS}/06b-computador-classificar-matriz.png` });
    await q.page.click('.modal button:has-text("Salvar")');
    await q.page.waitForSelector('.selo-risco-alert');
    await q.page.click('.barra-acoes button:has-text("Atribuir ação")');
    await q.page.fill('.modal textarea', 'Fixar o corrimão com parafusos novos');
    await q.page.selectOption('.modal .campo:has(label:text-is("Responsável")) select', 'obs@t.com');
    await q.page.click('.modal button:has-text("Salvar")');
    await q.page.waitForSelector('.selo-obs-em_tratativa');
    assert.equal(await q.page.locator('button:has-text("Verificar e encerrar")').count(), 0, 'não encerra com ação aberta');
  });

  // ------------------------------------------------------------ 4. responsável executa
  await step('Responsável (celular): registra a execução e anexa evidência', async () => {
    await go(obs.page, `#/cartao/${card1.id}`);
    await obs.page.setInputFiles('.acao input[type=file]', { name: 'evidencia.png', mimeType: 'image/png', buffer: Buffer.concat([PNG, Buffer.from([1])]) });
    await obs.page.waitForSelector('.evidencias .foto img', { timeout: 10000 });
    await obs.page.click('button:has-text("Registrar execução")');
    await obs.page.fill('.modal textarea', 'Corrimão fixado com 4 parafusos novos e testado');
    await obs.page.click('.modal button:has-text("Salvar")');
    await obs.page.waitForSelector('.selo-obs-aguardando_verificacao');
    await obs.page.screenshot({ path: `${SHOTS}/07-celular-cartao-execucao.png`, fullPage: true });
  });

  // ------------------------------------------------------------ 5. QSMS verifica e encerra; reabre com justificativa
  await step('QSMS: verifica e encerra; reabre com justificativa; encerra de novo', async () => {
    await go(q.page, `#/cartao/${card1.id}?de=unidade`);
    assert.equal(await q.page.locator('.fotos-grade').first().locator('.foto').count(), 1, 'foto da observação separada');
    assert.equal(await q.page.locator('.evidencias .foto').count(), 1, 'evidência separada');
    await q.page.click('button:has-text("Verificar e encerrar")');
    await q.page.fill('.modal textarea', 'Verificado no local');
    await q.page.click('.modal button:has-text("Encerrar cartão")');
    await q.page.waitForSelector('.selo-obs-encerrado');
    await q.page.click('button:has-text("Reabrir")');
    await q.page.click('.modal button:has-text("Salvar")');
    await q.page.waitForSelector('.modal .form-erro:has-text("Motivo da reabertura")');
    await q.page.fill('.modal textarea', 'Corrimão soltou de novo');
    await q.page.click('.modal button:has-text("Salvar")');
    await q.page.waitForSelector('.selo-obs-aguardando_verificacao');
    await q.page.click('button:has-text("Verificar e encerrar")');
    await q.page.click('.modal button:has-text("Encerrar cartão")');
    await q.page.waitForSelector('.selo-obs-encerrado');
    const n = await q.page.locator('.linha-tempo li').count();
    assert.ok(n >= 10, `linha do tempo com ${n} eventos`);
    await q.page.waitForFunction(() => [...document.querySelectorAll('.foto img')].length >= 2 && [...document.querySelectorAll('.foto img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 10000 });
    await q.page.screenshot({ path: `${SHOTS}/08-computador-cartao-encerrado.png`, fullPage: true });
  });
  await step('QSMS: boa prática encerra sem ação corretiva', async () => {
    const c2 = (await sql("select id from obs_cards where description like 'Extintor%'"))[0];
    await sql("update obs_cards set observation_type = 'boa_pratica' where id = $1", [c2.id]);
    await go(q.page, `#/cartao/${c2.id}?de=unidade`);
    await q.page.click('button:has-text("Verificar e encerrar")');
    await q.page.waitForSelector('text=Boa prática: pode ser encerrado sem ação corretiva.');
    await q.page.click('.modal button:has-text("Encerrar cartão")');
    await q.page.waitForSelector('.selo-obs-encerrado');
  });
  await step('Indicadores e exportação em Excel com os filtros', async () => {
    await go(q.page, '#/painel');
    assert.equal((await q.page.textContent('.kpis .kpi:first-child b')).trim(), '2');
    await q.page.screenshot({ path: `${SHOTS}/09-computador-indicadores.png`, fullPage: true });
    await go(q.page, '#/unidade');
    const [dl] = await Promise.all([q.page.waitForEvent('download'), q.page.click('button:has-text("Exportar Excel")')]);
    assert.match(dl.suggestedFilename(), /^obs-card-sayan-polaris-.*\.xlsx$/);
  });

  // ------------------------------------------------------------ 6. coluna sem código
  const adm = await open(browser, 'adm@t.com');
  await step('Administrador: cria campo/coluna "Turno" sem código (rascunho → prévia → publicação)', async () => {
    await go(adm.page, '#/config');
    await adm.page.click('button:has-text("+ Novo campo")');
    await adm.page.fill('.modal input[type=text]', 'Turno');
    await adm.page.selectOption('.modal select >> nth=0', 'select');
    await adm.page.click('.modal button:has-text("Adicionar campo")');
    // janela de edição do campo: obrigatório na abertura, leitura só QSMS/Admin
    await adm.page.check('.modal .campo:has(label:text-is("Obrigatório nas etapas")) input[value="open"]');
    await adm.page.check('.modal .campo:has(label:text-is("Quem pode ler")) input[value="qsms"]');
    await adm.page.check('.modal .campo:has(label:text-is("Quem pode ler")) input[value="admin"]');
    await adm.page.click('.modal button:has-text("Aplicar ao rascunho")');
    await adm.page.check('.campo-cfg:has-text("turno") .lugares label:has-text("Tabela") input');
    await adm.page.check('.campo-cfg:has-text("turno") .lugares label:has-text("Filtros") input');
    await adm.page.click('button:has-text("Salvar rascunho")');
    await adm.page.waitForSelector('text=Rascunho da versão 4');
    // opções da lista do campo
    await go(adm.page, '#/config?aba=listas&lista=field%3Aturno');
    for (const name of ['Dia', 'Noite']) {
      await adm.page.click('button:has-text("+ Novo item")');
      await adm.page.fill('.modal .campo:has(label:text-is("Nome")) input', name);
      await adm.page.click('.modal button:has-text("Salvar")');
      await adm.page.waitForSelector(`td:text-is("${name}")`);
    }
    await go(adm.page, '#/config');
    await adm.page.click('button:has-text("Prévia")');
    await adm.page.waitForSelector('.modal [data-campo="turno"]');
    await adm.page.screenshot({ path: `${SHOTS}/10-computador-config-previa.png`, fullPage: true });
    await adm.page.keyboard.press('Escape');
    // antes de publicar, ninguém vê o campo novo
    await go(obs.page, '#/novo');
    assert.equal(await obs.page.locator('[data-campo="turno"]').count(), 0);
    await go(adm.page, '#/config');
    await adm.page.click('button:has-text("Publicar")');
    await adm.page.click('.modal button:has-text("Confirmar")');
    await adm.page.waitForSelector('text=Versão publicada 4');
    await adm.page.screenshot({ path: `${SHOTS}/11-computador-config.png`, fullPage: true });
  });
  await step('Campo novo: aparece na abertura (obrigatório), na tabela e nos filtros; observador não lê o valor', async () => {
    await go(obs.page, '#/novo');
    await obs.page.waitForSelector('[data-campo="turno"]');
    await fillOpen(obs.page, { desc: 'Cabo elétrico solto no corredor' });
    await obs.page.click('button:has-text("Enviar cartão")');
    await obs.page.waitForSelector('.campo.com-erro[data-campo="turno"]');
    await obs.page.selectOption('#c_turno', 'noite');
    await obs.page.click('button:has-text("Enviar cartão")');
    await obs.page.waitForSelector('.confirmacao .protocolo');
    await go(q.page, '#/unidade');
    assert.ok((await q.page.$$eval('table.tabela thead th', (th) => th.map((x) => x.textContent))).includes('Turno'));
    assert.ok(await q.page.locator('.filtros label:has-text("Turno") select').count());
    await go(q.page, '#/unidade?c.turno=noite');
    assert.equal(await q.page.locator('table.tabela tbody tr').count(), 1);
    await go(obs.page, '#/meus');
    assert.ok(!(await obs.page.$$eval('table.tabela thead th', (th) => th.map((x) => x.textContent))).includes('Turno'), 'observador não vê a coluna');
    const c = (await sql("select id from obs_cards where description like 'Cabo%'"))[0];
    const got = await obs.page.evaluate(async (id) => {
      const s = JSON.parse(localStorage.getItem('nr-obs-card-auth'));
      const r = await fetch('/rest/v1/rpc/obs_card_get', { method: 'POST', headers: { Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_card: id }) });
      return r.json();
    }, c.id);
    assert.equal(got.custom?.turno, undefined, 'valor protegido também na API');
  });
  await step('Direcionamento: administrador define o departamento; QSMS direciona ao Chefe de Máquinas, que distribui a ação', async () => {
    await go(adm.page, '#/config?aba=pessoas');
    await adm.page.selectOption('select[aria-label="Departamento: Chico Chefe de Máquinas"]', 'maquinas');
    await adm.page.waitForSelector('text=Salvo.');
    const c = (await sql("select id from obs_cards where description like 'Cabo%'"))[0];
    await go(q.page, `#/cartao/${c.id}?de=unidade`);
    await q.page.click('.barra-acoes button:has-text("Direcionar")');
    await q.page.selectOption('.modal .campo:has(label:text-is("Departamento")) select', 'maquinas');
    await q.page.selectOption('.modal .campo:has(label:text-is("Pessoa responsável")) select', 'chefe@t.com');
    await q.page.click('.modal button[type=submit]');
    await q.page.waitForSelector('.info-direcionado:has-text("Chico Chefe de Máquinas")');
    await q.page.waitForSelector('.linha-tempo li:has-text("Direcionado para")');
    const chefe = await open(browser, 'chefe@t.com', { mobile: true });
    await go(chefe.page, '#/meus');
    assert.equal(await chefe.page.locator('table.tabela tbody tr').count(), 1, 'chefe vê o cartão direcionado');
    await go(chefe.page, `#/cartao/${c.id}?de=meus`);
    await chefe.page.click('.barra-acoes button:has-text("Atribuir ação")');
    await chefe.page.fill('.modal textarea', 'Prender o cabo na calha e testar o isolamento');
    assert.equal(await chefe.page.inputValue('.modal .campo:has(label:text-is("Departamento")) select'), 'maquinas', 'departamento do direcionamento já vem marcado');
    await chefe.page.selectOption('.modal .campo:has(label:text-is("Responsável")) select', 'chefe@t.com');
    await chefe.page.click('.modal button[type=submit]');
    await chefe.page.waitForSelector('.acao .selo:has-text("Máquinas")');
    await chefe.page.screenshot({ path: `${SHOTS}/12-celular-chefe-direcionado.png`, fullPage: true });
    await go(q.page, '#/unidade?depto=maquinas');
    assert.equal(await q.page.locator('table.tabela tbody tr').count(), 1, 'filtro por departamento');
    await chefe.page.close();
  });
  await step('Links de acesso: link do cartão e do novo cartão; quem não entrou volta para o cartão depois do login', async () => {
    const [c] = await sql("select id, protocol from obs_cards where description = 'Cabo elétrico solto no corredor'");
    await go(q.page, `#/cartao/${c.id}?de=unidade`);
    await q.page.click('.barra-acoes button:has-text("Link de acesso")');
    const url = await q.page.inputValue('.modal input.link-acesso');
    assert.match(url, new RegExp(`#/cartao/${c.id}$`));
    assert.match(await q.page.getAttribute('.modal a:has-text("WhatsApp")', 'href'), /^https:\/\/wa\.me\/\?text=/);
    await q.page.screenshot({ path: `${SHOTS}/13-computador-link-cartao.png` });
    await q.page.click('.modal button:has-text("Copiar link")');
    await q.page.waitForSelector('text=Link copiado.');
    await q.page.keyboard.press('Escape');
    await go(q.page, '#/unidade');
    await q.page.click('button:has-text("Link para novo cartão")');
    assert.match(await q.page.inputValue('.modal input.link-acesso'), /#\/novo$/);
    await q.page.keyboard.press('Escape');
    // destino guardado antes do login é restaurado ao entrar sem endereço
    await q.page.evaluate((id) => localStorage.setItem('nr-obs-destino', JSON.stringify({ hash: `#/cartao/${id}`, at: Date.now() })), c.id);
    await q.page.goto(`${BASE}/?t=${Date.now()}`);
    await q.page.waitForSelector(`text=${c.protocol}`);
    assert.match(q.page.url(), new RegExp(`#/cartao/${c.id}$`));
  });
  await step('Administrador: filtra, marca e apaga cartões que não são da unidade (cópia fica no registro)', async () => {
    await go(q.page, '#/unidade');
    assert.equal(await q.page.locator('.barra-apagar').count(), 0, 'QSMS não apaga');
    const before = (await sql('select count(*)::int n from obs_cards'))[0].n;
    await go(adm.page, '#/unidade?q=Cabo');
    const rows = await adm.page.locator('table.tabela tbody tr').count();
    assert.ok(rows >= 1);
    await adm.page.check('table.tabela thead input[type=checkbox]');
    await adm.page.waitForSelector(`text=${rows} selecionado(s)`);
    await adm.page.click('.barra-apagar button:has-text("Apagar selecionados")');
    assert.ok(await adm.page.locator('.modal button:has-text("Apagar")').last().isDisabled(), 'só apaga depois de digitar APAGAR');
    await adm.page.fill('.modal textarea', 'Teste: cartão de outra embarcação');
    await adm.page.fill('.modal input[type=text]', 'apagar');
    await adm.page.screenshot({ path: `${SHOTS}/14-computador-apagar.png` });
    await adm.page.click(`.modal button:has-text("Apagar ${rows} cartão(ões)")`);
    await adm.page.waitForSelector(`text=${rows} cartão(ões) apagado(s).`);
    assert.equal((await sql('select count(*)::int n from obs_cards'))[0].n, before - rows);
    assert.equal((await sql("select count(*)::int n from obs_deleted_cards where reason = 'Teste: cartão de outra embarcação' and deleted_by = 'adm@t.com'"))[0].n, rows);
  });
  await step('Inglês e tema claro: telas traduzidas', async () => {
    const en = await open(browser, 'qsms@t.com', { lang: 'en' });
    await go(en.page, '#/painel');
    assert.equal(await en.page.textContent('h1'), 'Indicators');
    await en.page.close();
  });
} finally {
  console.log('\nResumo:');
  for (const r of results) console.log(`${r[0].padEnd(4)} ${r[1]}${r[3] ? ` — ${r[3]}` : ''}`);
  await browser.close();
  await pool.end();
}
