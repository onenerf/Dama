// Teste da interface no Chromium (Playwright), viewport de celular
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
  const shot = n => page.screenshot({ path: path.join(__dirname, '..', 'logs', n + '.png') });
  let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FALHA ') + m); if (!c) fails++; };
  await page.waitForTimeout(300);
  ok(await page.isVisible('#overlay.on'), 'pergunta "Quem começa?" aparece');
  await shot('ui0');
  await page.click('#startB');
  const S = n => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);
  async function tap(sq) {
    const box = await page.locator('#board').boundingBox();
    const r = Math.floor(sq / 8), c = sq % 8;
    await page.mouse.click(box.x + (c + .5) * box.width / 8, box.y + (7 - r + .5) * box.height / 8);
  }
  const arrowCount = () => page.locator('g.arrow').count();
  await page.waitForTimeout(1000);
  ok(await arrowCount() === 1, 'seta aparece logo no início do turno das pretas');
  const mode = await page.evaluate(() => window.__dama.mode);
  ok(mode === 'worker', 'motor rodando em Web Worker (' + mode + ')');
  await page.waitForTimeout(7500);
  ok(await arrowCount() === 1, 'seta continua durante a busca');
  const eng1 = await page.textContent('#eng'); console.log('     status:', eng1);
  await shot('ui1');
  await page.waitForTimeout(12000);
  ok(await page.evaluate(() => document.querySelector('#clkB').classList.contains('zero')), 'relógio das pretas (12 s) zerado pisca');
  ok(await arrowCount() === 1 && await page.evaluate(() => window.__dama.rules.side) === 1, 'motor não joga sozinho; seta fica');
  const eng2 = await page.textContent('#eng'); console.log('     status final:', eng2);
  // joga lance sugerido tocando nas casas
  const mv = await page.evaluate(() => window.__dama.st.arrowMove);
  await tap(mv.from); for (const s of mv.path) await tap(s);
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.__dama.rules.side) === -1, 'lance jogado por toque; vez das vermelhas');
  ok(await arrowCount() === 0, 'seta limpa após o lance');
  // vermelhas jogam qualquer lance
  const red = await page.evaluate(() => window.__dama.st.legal[0]);
  await tap(red.from); for (const s of red.path) await tap(s);
  await page.waitForTimeout(500);
  ok(await page.evaluate(() => window.__dama.rules.side) === 1, 'vermelhas jogaram');
  // jogar antes: cancela e limpa
  const bm = await page.evaluate(() => window.__dama.st.legal[0]);
  await tap(bm.from); for (const s of bm.path) await tap(s);
  await page.waitForTimeout(300);
  ok(await arrowCount() === 0, 'jogar antes cancela cálculo, sem seta');
  // desfazer: volta às pretas e recalcula
  await page.click('#btnUndo');
  await page.waitForTimeout(1000);
  ok(await page.evaluate(() => window.__dama.rules.side) === 1 && await arrowCount() === 1, 'desfazer volta e recalcula (seta logo)');
  // posição com lance único: seta imediata
  const B = (spec) => { const b = new Array(64).fill(0); for (const k in spec) b[S(k)] = spec[k]; return b; };
  await page.evaluate(b => window.__dama.loadPosition(b, 1), B({ c3: 1, d4: -1, h8: -2, a1: 1 }));
  await page.waitForTimeout(600);
  ok(await arrowCount() === 1, 'lance único: seta imediata');
  // pedra chega à última fileira comendo: vira dama e a jogada termina, mesmo podendo comer mais (vale para as duas cores)
  await page.evaluate(b => window.__dama.loadPosition(b, 1), B({ b6: 1, c7: -1, f6: -1, a1: 1, h4: -1 }));
  await page.waitForTimeout(200);
  await tap(S('b6')); await tap(S('d8'));
  await page.waitForTimeout(100);
  await shot('ui_promo');
  ok(await page.evaluate(() => window.__dama.rules.side === -1 && window.__dama.rules.board[59] === 2 && window.__dama.rules.board[45] === -1), 'pretas: vira dama, a jogada termina e a vez passa para as vermelhas');
  await page.evaluate(b => window.__dama.loadPosition(b, -1), B({ c5: -1, d4: 1, f2: 1, c3: 1, a7: 1, h8: -1 }));
  await page.waitForTimeout(200);
  await tap(S('c5')); await tap(S('e3')); await tap(S('g1'));
  await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.__dama.rules.side === 1 && window.__dama.rules.board[6] === -2 && window.__dama.rules.board[18] === 1), 'vermelhas: come 2, vira dama, a jogada termina e a vez passa para as pretas');
  // sem continuação: para e vira dama
  await page.evaluate(b => window.__dama.loadPosition(b, 1), B({ b6: 1, c7: -1, h2: -1, a1: 1, h4: -1 }));
  await page.waitForTimeout(200);
  await tap(S('b6')); await tap(S('d8'));
  await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.__dama.rules.side === -1 && window.__dama.rules.board[59] === 2), 'sem continuação: para e vira dama');
  // dama: captura múltipla com seta contínua
  await page.evaluate(b => window.__dama.loadPosition(b, 1), B({ f4: 2, d6: -1, b6: -1, b4: -1, g5: -1, h8: -1 }));
  await page.waitForTimeout(1500);
  ok(await page.locator('g.arrow').count() === 1 && await page.locator('g.arrow path[stroke-width="14"]').count() === 1, 'captura múltipla = uma única seta (caminho contínuo)');
  await shot('ui_multi');
  // fim de partida
  await page.evaluate(b => window.__dama.loadPosition(b, 1), B({ a1: 2, b2: -1, c3: -1 }));
  await page.waitForTimeout(200);
  ok((await page.textContent('#endMsg')).includes('sem lance'), 'mensagem de fim com motivo: ' + await page.textContent('#endMsg'));
  await shot('ui2');
  // tela cheia
  await page.click('#btnFs');
  await page.waitForTimeout(400);
  const bb = await page.locator('#board').boundingBox(), ub = await page.locator('#btnUndoFs').boundingBox();
  ok(bb.width >= 400, 'tela cheia: tabuleiro grande (' + Math.round(bb.width) + ' px)');
  ok(ub.height >= 44 && ub.width >= 44, 'Desfazer com área de toque >= 44 px (' + Math.round(ub.width) + 'x' + Math.round(ub.height) + ')');
  ok(ub.y + ub.height <= bb.y + 1 || ub.y >= bb.y + bb.height - 1, 'Desfazer fora do tabuleiro');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(sw <= 412, 'sem rolagem horizontal');
  await shot('ui3');
  await page.click('#btnFsExit');
  await page.click('#btnTheme'); await page.waitForTimeout(100); await shot('ui4');
  ok(errs.length === 0, 'sem erros no console ' + errs.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' falhas' : 'UI ok');
  process.exit(fails ? 1 : 0);
})();
