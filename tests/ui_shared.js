// App publicado (docs/): service worker libera a memória compartilhada e os núcleos pensam juntos; funciona sem internet.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.join(__dirname, '../docs'), T = { html: 'text/html', js: 'text/javascript', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
  const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; try { const b = fs.readFileSync(root + f); r.writeHead(200, { 'content-type': T[f.split('.').pop()] || 'text/plain' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } }).listen(8123);
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 412, height: 915 } }), p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FALHA ') + m); if (!c) fails++; };
  await p.goto('http://localhost:8123/'); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => crossOriginIsolated), 'página isolada após o service worker (recarregou sozinha uma vez)');
  const go = async (nome) => { await p.click('#startB'); await p.waitForTimeout(4000); const t = await p.textContent('#eng'); console.log('     ' + nome + ': ' + t); return t; };
  const t = await go('online'); ok(/juntos · rede neural/.test(t), 'núcleos juntos, rede neural'); ok(await p.locator('g.arrow').count() === 1, 'seta aparece');
  srv.closeAllConnections(); srv.close(); await p.reload(); await p.waitForTimeout(1200);
  const t2 = await go('sem internet'); ok(/juntos · rede neural/.test(t2), 'abre sem internet, com os núcleos juntos');
  ok(!errs.filter(x => !/ERR_CONNECTION|Failed to load/.test(x)).length, 'sem erros ' + errs.join(' | ').slice(0, 300));
  await br.close(); process.exit(fails ? 1 : 0);
})();
