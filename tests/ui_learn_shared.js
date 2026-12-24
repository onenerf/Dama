// Aprendizado depois da partida no app publicado (memória compartilhada): todos os núcleos na mesma posição, um só grava.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.join(__dirname, '../docs'); const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; try { const b = fs.readFileSync(root + f); r.writeHead(200, { 'content-type': f.endsWith('js') ? 'text/javascript' : f.endsWith('html') ? 'text/html' : 'application/octet-stream' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } }).listen(8931);
  const br = await chromium.launch(), p = await (await br.newContext({ viewport: { width: 412, height: 915 } })).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FALHA ') + m); if (!c) fails++; };
  await p.goto('http://localhost:8931/'); await p.waitForTimeout(2500); await p.click('#startB'); const m0 = await p.evaluate(() => window.__dama.mem.size);
  await p.evaluate(() => { const d = window.__dama; let r = 7; while (!d.st.over) { r = (r * 73 + 11) % 997; d.doMove(d.st.legal[r % d.st.legal.length]); } });
  const n = await p.evaluate(() => window.__dama.game.moves.length); const t0 = Date.now();
  await p.waitForFunction(() => /partida aprendida/.test(document.getElementById('learnv').textContent), null, { timeout: 150000 });
  const m1 = await p.evaluate(() => [window.__dama.mem.size, window.__dama.backend.shared, document.getElementById('learnv').textContent]);
  ok(m1[1], 'núcleos juntos'); ok(m1[0] > m0, `partida de ${n} lances: memória ${m0} → ${m1[0]} em ${((Date.now() - t0) / 1000).toFixed(0)} s ${m1[2]}`);
  await p.click('#btnNew'); await p.waitForTimeout(300); await p.click('#startB'); await p.waitForFunction(() => window.__dama.st.ready, null, { timeout: 9000 }); ok(true, 'nova partida depois de aprender: ' + await p.textContent('#ready')); ok(!errs.length, 'sem erros ' + errs.join('|'));
  await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
