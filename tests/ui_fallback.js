// Plano B: sem Web Worker, o motor roda em fatias na thread principal
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 412, height: 915 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(() => { window.Worker = function () { throw new Error('sem worker'); }; });
  await p.goto('file://' + path.join(__dirname, '..', 'index.html'));
  await p.click('#startB');
  await p.waitForTimeout(9000);
  const mode = await p.evaluate(() => window.__dama.mode), arrows = await p.locator('g.arrow').count();
  const eng = await p.textContent('#eng');
  // a interface continua respondendo durante a busca
  const t0 = Date.now(); await p.evaluate(() => 1); const lag = Date.now() - t0;
  console.log(mode === 'principal' && arrows === 1 && !errs.length ? 'ok   plano B funciona: ' + eng + ' (latência ' + lag + ' ms)' : 'FALHA ' + mode + ' ' + arrows + ' ' + errs);
  await b.close(); process.exit(mode === 'principal' && arrows === 1 ? 0 : 1);
})();
