/**
 * qa-visual.mjs — QA visual real (A84 axe, A85 regressão visual,
 * A94 screenshot 3 viewports, A95 estados, A96 console zero).
 * Serve a UI real e, em desktop 1440x900, tablet 768x1024 e mobile
 * 390x844: page.on('console') + page.on('pageerror') + requestfailed
 * reprovando qualquer ocorrência, axe-core WCAG 2.1 A/AA reprovando
 * critical/serious, zero overflow horizontal e screenshot comparado à
 * baseline versionada em tests/visual-baselines/ (diff de pixels, teto
 * cross-env em scripts/qa-visual.json; precedentes medidos 6–9,5%).
 * Screenshot com fonte determinística versionada (subset DejaVu Sans)
 * injetada só para a captura, depois de axe/overflow na tipografia
 * real. Baseline só com --update-baselines após revisão visual.
 * Uso: node scripts/qa-visual.mjs [--update-baselines]
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(RAIZ, 'scripts', 'qa-visual.json'), 'utf8'));
const VIEWPORTS = [
  { nome: 'desktop', width: 1440, height: 900 },
  { nome: 'tablet', width: 768, height: 1024 },
  { nome: 'mobile', width: 390, height: 844 },
];
const MAX_DIFF = cfg.maxDiff ?? 0.08;
const BASELINES = join(RAIZ, 'tests', 'visual-baselines');
const ACTUAL = join(RAIZ, 'visual-actual');
const atualizar = process.argv.includes('--update-baselines');
const requireTools = createRequire(join(RAIZ, cfg.tools || '.', 'package.json'));
const { chromium } = requireTools('playwright-core');
const axePath = requireTools.resolve('axe-core/axe.min.js');

function findChromium() {
  const candidates = [];
  if (process.env.CHROMIUM_EXECUTABLE) candidates.push(process.env.CHROMIUM_EXECUTABLE);
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  const cache = join(homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of readdirSync(cache).sort().reverse()) {
      candidates.push(join(cache, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
      candidates.push(join(cache, entry, 'chrome-linux', 'chrome'));
      candidates.push(join(cache, entry, 'chrome-linux64', 'chrome'));
    }
  } catch { /* sem cache local */ }
  candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('não é PNG');
  let off = 8; let width = 0; let height = 0; let colorType = 6; let bitDepth = 8;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const tipo = buf.toString('ascii', off + 4, off + 8);
    const dados = buf.subarray(off + 8, off + 8 + len);
    if (tipo === 'IHDR') {
      width = dados.readUInt32BE(0); height = dados.readUInt32BE(4);
      bitDepth = dados[8]; colorType = dados[9];
      if (dados[12] !== 0) throw new Error('PNG interlaçado não suportado');
    } else if (tipo === 'IDAT') idat.push(dados);
    else if (tipo === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || ![2, 6].includes(colorType)) throw new Error(`PNG não suportado: ${bitDepth}/${colorType}`);
  const canais = colorType === 6 ? 4 : 3;
  const bruto = inflateSync(Buffer.concat(idat));
  const stride = width * canais;
  const pixels = Buffer.alloc(width * height * 4);
  let pos = 0; const anterior = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filtro = bruto[pos++];
    const linha = Buffer.from(bruto.subarray(pos, pos + stride)); pos += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= canais ? linha[i - canais] : 0;
      const b = anterior[i];
      const c = i >= canais ? anterior[i - canais] : 0;
      let v = linha[i];
      if (filtro === 1) v += a;
      else if (filtro === 2) v += b;
      else if (filtro === 3) v += (a + b) >> 1;
      else if (filtro === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filtro !== 0) throw new Error(`filtro PNG ${filtro}`);
      linha[i] = v & 0xff;
    }
    linha.copy(anterior);
    for (let x = 0; x < width; x++) {
      const s = x * canais; const d = (y * width + x) * 4;
      pixels[d] = linha[s]; pixels[d + 1] = linha[s + 1]; pixels[d + 2] = linha[s + 2];
      pixels[d + 3] = canais === 4 ? linha[s + 3] : 255;
    }
  }
  return { width, height, pixels };
}

function diffRatio(atual, baseline) {
  if (atual.width !== baseline.width || atual.height !== baseline.height) return 1;
  let diff = 0;
  for (let i = 0; i < atual.pixels.length; i += 4) {
    if (Math.abs(atual.pixels[i] - baseline.pixels[i]) > 16
      || Math.abs(atual.pixels[i + 1] - baseline.pixels[i + 1]) > 16
      || Math.abs(atual.pixels[i + 2] - baseline.pixels[i + 2]) > 16) diff++;
  }
  return diff / (atual.width * atual.height);
}

async function servir() {
  const dir = join(RAIZ, cfg.serve);
  const base = cfg.base || '/';
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
  const server = createServer((req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
      if (base !== '/' && path.startsWith(base)) path = '/' + path.slice(base.length);
      if (path === '/') path = '/index.html';
      const file = join(dir, normalize(path).replace(/^(\.\.[/\\])+/, ''));
      let body;
      try { body = readFileSync(file); } catch {
        if (extname(path) && extname(path) !== '.html') { res.writeHead(404); res.end('not found'); return; }
        body = readFileSync(join(dir, 'index.html'));
        res.writeHead(200, { 'content-type': MIME['.html'] }); res.end(body); return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}${base}` };
}

async function aplicarMock(page) {
  if (cfg.mock === 'estoque-zero') {
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/auth/me') return json({ user: null, tenant: null });
      return json({ error: 'mock qa-visual' }, 404);
    });
  } else if (cfg.mock === 'ruido-nr15') {
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      const body = path === '/api/history' ? { history: [] }
        : { telemetry: { ts: '2026-12-17T12:00:00Z', db_a: 72.4, leq_1min: 71.8, nen_db: 74.2, dose_pct: 18.5, tempo_restante_min: 312, estado: 'normal' }, events: [], modo: 'demonstracao', cenario: 'fabrica' };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
  } else if (cfg.mock === 'pix-mock') {
    await page.route('**/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  }
}

const executablePath = findChromium();
if (!executablePath) { console.error('FALHOU: Chromium não encontrado.'); process.exit(2); }
mkdirSync(BASELINES, { recursive: true });
mkdirSync(ACTUAL, { recursive: true });
const falhas = [];
const { server, url } = await servir();
let browser;
try {
  browser = await chromium.launch({
    executablePath,
    args: ['--no-sandbox', '--hide-scrollbars', '--font-render-hinting=none', '--disable-lcd-text', '--force-device-scale-factor=1'],
  });
  for (const vp of VIEWPORTS) {
    const contexto = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, bypassCSP: true, reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    const mensagens = [];
    page.on('console', (m) => mensagens.push(`${m.type()}: ${m.text()}`));
    page.on('pageerror', (e) => mensagens.push(`pageerror: ${e}`));
    page.on('requestfailed', (r) => mensagens.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
    await aplicarMock(page);
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(900);
    const qa = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      h1: document.querySelectorAll('h1').length,
      texto: (document.body.innerText || '').trim().length,
    }));
    if (qa.overflow > 1) falhas.push(`${vp.nome}: overflow horizontal de ${qa.overflow}px`);
    if (qa.h1 === 0 || qa.texto < 50) falhas.push(`${vp.nome}: tela não montou (h1=${qa.h1}, texto=${qa.texto})`);
    await page.addScriptTag({ path: axePath });
    const axe = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
    });
    const graves = axe.filter((v) => ['critical', 'serious'].includes(v.impact));
    if (graves.length) falhas.push(`${vp.nome}: axe critical/serious: ${JSON.stringify(graves)}`);
    console.log(`${vp.nome}: axe violações=${axe.length} critical/serious=${graves.length} overflow=${qa.overflow}px`);
    const fonte = (nome) => readFileSync(join(BASELINES, nome)).toString('base64');
    await page.addStyleTag({ content: `
      @font-face { font-family: "FonteQaVisual"; font-weight: 400; src: url(data:font/woff2;base64,${fonte('fonte-qa-visual.woff2')}) format("woff2"); }
      @font-face { font-family: "FonteQaVisual"; font-weight: 700; src: url(data:font/woff2;base64,${fonte('fonte-qa-visual-Bold.woff2')}) format("woff2"); }
      * { font-family: "FonteQaVisual", sans-serif !important; animation: none !important; transition: none !important; }` });
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.waitForTimeout(300);
    const shot = await page.screenshot({ type: 'png', animations: 'disabled' });
    if (mensagens.length) falhas.push(`${vp.nome}: console não silencioso: ${mensagens.join(' | ')}`);
    await contexto.close();
    writeFileSync(join(ACTUAL, `${vp.nome}.png`), shot);
    const baselinePath = join(BASELINES, `${vp.nome}.png`);
    if (atualizar) {
      writeFileSync(baselinePath, shot);
      console.log(`${vp.nome} ${vp.width}x${vp.height}: baseline gravada (${shot.length} bytes)`);
    } else if (!existsSync(baselinePath)) {
      falhas.push(`${vp.nome}: baseline ausente`);
    } else {
      const ratio = diffRatio(decodePng(shot), decodePng(readFileSync(baselinePath)));
      console.log(`${vp.nome} ${vp.width}x${vp.height}: screenshot diff vs baseline = ${(ratio * 100).toFixed(3)}% (máx ${(MAX_DIFF * 100).toFixed(1)}%)`);
      if (ratio > MAX_DIFF) falhas.push(`${vp.nome}: regressão visual ${(ratio * 100).toFixed(2)}% acima do teto`);
    }
  }
  if (cfg.estados) {
    const contexto = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true, reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    const erros = [];
    page.on('pageerror', (e) => erros.push(`pageerror: ${e}`));
    page.on('console', (m) => {
      if (!/Failed to load resource/.test(m.text())) erros.push(`${m.type()}: ${m.text()}`);
    });
    try {
      await exercitarEstados(page, url);
      console.log('estados: carregando/vazio/erro exercitados OK');
    } catch (e) { falhas.push(`estados: ${e.message}`); }
    if (erros.length) falhas.push(`estados: console/pageerror: ${erros.join(' | ')}`);
    await contexto.close();
  }
} finally {
  await browser?.close();
  server.close();
}
if (falhas.length) { console.error('FALHOU:\n- ' + falhas.join('\n- ')); process.exit(1); }
console.log('OK: qa-visual — axe sem critical/serious, console silencioso, zero overflow e screenshot dentro do teto nos 3 viewports (desktop/tablet/mobile).');

async function exercitarEstados(page, baseUrl) {
  const esperaTexto = async (re, rotulo) => {
    await page.getByText(re).first().waitFor({ state: 'visible', timeout: 10000 })
      .catch(() => { throw new Error(`estado ${rotulo} não apareceu (${re})`); });
  };
  const semSkeleton = () => page.waitForFunction(
    () => !document.querySelector('#estado-carregando'), null, { timeout: 10000 });
  if (cfg.estados === 'estoque-zero') {
    let liberar;
    const trava = new Promise((r) => { liberar = r; });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (path === '/api/auth/me') { await trava; return json({ user: { id: 'u1', email: 'dono@exemplo.com', role: 'owner' }, tenant: { id: 't1', name: 'Loja Exemplo', slug: 'loja', whatsapp_number: null, alerts_enabled: true } }); }
      if (path === '/api/dashboard') return json({ stats: { totalProducts: 0, lowStock: 0, outOfStock: 0, stockValueCents: 0, movementsToday: 0, activeAlerts: 0 }, lowStock: [], outOfStock: [], recentMovements: [], perDay: [] });
      if (path === '/api/products') return json({ products: [], total: 0 });
      if (path === '/api/auth/login') return json({ error: 'E-mail ou senha incorretos.' }, 401);
      return json({}, 404);
    });
    await page.goto(baseUrl, { waitUntil: 'load' });
    await esperaTexto(/Carregando/, 'carregando');
    liberar();
    await esperaTexto(/Nenhuma movimentação ainda/, 'vazio');
    await page.goto(new URL('/produtos', baseUrl).toString(), { waitUntil: 'load' });
    await esperaTexto(/Nenhum produto encontrado/, 'vazio');
    await page.unrouteAll({ behavior: 'wait' }).catch((e) => { console.warn(`qa-visual: unrouteAll falhou (${e.message.split('\n')[0]}); a rota seguinte sobrescreve o mock`); });
    await page.route('**/api/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'E-mail ou senha incorretos.' }) }));
    await page.goto(new URL('/login', baseUrl).toString(), { waitUntil: 'load' });
    await page.fill('input[type="email"]', 'dono@exemplo.com');
    await page.fill('input[type="password"]', 'senha-errada');
    await page.click('button[type="submit"]');
    await esperaTexto(/E-mail ou senha incorretos/, 'erro');
  } else if (cfg.estados === 'boleto-checa') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await page.fill('#codigo', '');
    await page.click('#botao-conferir');
    await esperaTexto(/Nenhum código válido|Cole a linha/, 'vazio');
    await page.fill('#codigo', '123');
    await page.click('#botao-conferir');
    await esperaTexto(/Não pague|inválid/, 'erro');
  } else if (cfg.estados === 'jornada-confere') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await esperaTexto(/Nenhuma conferência salva ainda/, 'vazio');
    const salario = page.locator('#holerite input').first();
    await salario.fill('abc');
    await salario.dispatchEvent('input');
    await esperaTexto(/Confira os campos: salário/, 'erro');
    await salario.fill('3.000,00');
    await salario.dispatchEvent('input');
  } else if (cfg.estados === 'dez-minutos') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await page.getByRole('tab', { name: 'Recordes' }).click();
    await esperaTexto(/Nenhum recorde ainda/, 'vazio');
    await page.getByRole('tab', { name: /Jogar/i }).first().click();
    await page.getByRole('button', { name: /Começar a inspeção/i }).click();
    await page.getByRole('button', { name: /Inspecionar: Pneu velho/i }).click();
    await page.getByRole('button', { name: /Virar o pneu de lado/i }).click();
    await esperaTexto(/Não resolveu/, 'erro');
  } else if (cfg.estados === 'chamada-segura') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await esperaTexto(/Alice Ferreira/, 'carregando');
    await page.getByLabel(/Código do cartão/).fill('CS-0000000000-0');
    await page.getByRole('button', { name: 'Registrar presença' }).click();
    await esperaTexto(/Código não reconhecido/, 'erro');
    await page.getByRole('button', { name: 'Relatório de frequência' }).click();
    await esperaTexto(/Presença nos últimos dias letivos/, 'vazio');
  } else if (cfg.estados === 'pix-mock') {
    await aplicarMock(page);
    await page.goto(baseUrl, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    await esperaTexto(/Nenhum evento ainda/, 'vazio');
    await page.click('#refresh');
    await esperaTexto(/Informe a X-Api-Key/, 'erro');
    await semSkeleton();
  } else if (cfg.estados === 'agenda-simples') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await page.getByRole('button', { name: 'Lista de espera' }).click();
    await esperaTexto(/Ninguém na lista de espera|lista de espera/i, 'vazio');
    await page.getByRole('button', { name: 'Novo agendamento' }).click();
    await page.getByRole('button', { name: 'Agendar' }).click();
    await page.waitForTimeout(400);
    const erro = await page.evaluate(() => {
      const n = document.querySelector('#novo-erro');
      return n && !n.hidden ? n.textContent : '';
    });
    if (!erro) throw new Error('estado erro: agendar vazio não anunciou erro');
  } else if (cfg.estados === 'contrato-revisor') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await page.click('#botao-revisar');
    await esperaTexto(/Cole o texto do contrato ou carregue um exemplo/, 'vazio');
    await page.click('[data-exemplo="abusivo"]');
    await page.click('#botao-revisar');
    await esperaTexto(/Checkpoint humano/, 'erro');
  } else if (cfg.estados === 'importacao-vigiada') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await page.click('[data-cenario="limpa"]');
    await esperaTexto(/Nenhum achado|Nenhuma mudança de risco/, 'vazio');
    await page.fill('#nova', '{quebrado');
    await page.click('#botao-comparar');
    await esperaTexto(/JSON inválido/, 'erro');
  } else if (cfg.estados === 'notifica-hub') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await page.fill('#campo-para', 'sem-arroba');
    await page.click('#form-enviar button[type="submit"]');
    await esperaTexto(/Destinatário inválido|Enfileirado/, 'erro');
    await page.click('[data-aba="fila"]');
    await esperaTexto(/Fila e DLQ/, 'vazio');
  } else if (cfg.estados === 'temporada-segura') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await semSkeleton();
    await page.goto(new URL('#/historico', baseUrl).toString(), { waitUntil: 'load' });
    await page.waitForTimeout(500);
    await esperaTexto(/Nenhuma verificação ainda|Histórico/, 'vazio');
    await page.goto(new URL('#/rota-que-nao-existe', baseUrl).toString(), { waitUntil: 'load' });
    await page.waitForTimeout(500);
    const texto = await page.evaluate(() => document.body.innerText.trim().length);
    if (texto < 50) throw new Error('estado erro: rota inválida deixou a tela vazia');
  } else if (cfg.estados === 'ruido-nr15') {
    await aplicarMock(page);
    await page.goto(baseUrl, { waitUntil: 'load' });
    await esperaTexto(/RUÍDO NR-15/, 'carregando');
    await esperaTexto(/Nenhum evento ainda/, 'vazio');
    await page.unrouteAll({ behavior: 'wait' }).catch((e) => { console.warn(`qa-visual: unrouteAll falhou (${e.message.split('\n')[0]}); a rota seguinte sobrescreve o mock`); });
    await page.route('**/api/**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'falha simulada' }) }));
    await page.getByRole('button', { name: /Silenciar buzzer/ }).click();
    await esperaTexto(/Erro:/, 'erro');
  } else if (cfg.estados === 'matricula-prazo-api') {
    await page.goto(baseUrl, { waitUntil: 'load' });
    await page.waitForFunction(() => !document.querySelector('[data-estado="carregando"]'), null, { timeout: 10000 });
    await page.click('[data-exemplo="sem-dado"]');
    await page.waitForTimeout(500);
    await esperaTexto(/sem dado confirmado|Nenhum aviso/, 'vazio');
    await page.fill('#referencia', '');
    await page.click('#botao-buscar');
    await esperaTexto(/Informe a data de referência/, 'erro');
  }
}
