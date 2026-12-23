// "Pode jogar": joga uma partida inteira no app (vermelhas ao acaso entre os lances legais, com 1 s de espera) e mede em quanto tempo a seta fica verde.
// uso: node tests/ui_ready.js [docs|index] [lances das pretas]
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const mode = process.argv[2] || 'docs', N = +process.argv[3] || 14, port = 8200 + (process.pid % 700);
(async () => {
  const root = path.join(__dirname, '../docs'), T = { html: 'text/html', js: 'text/javascript', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
  const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; try { const b = fs.readFileSync(root + f); r.writeHead(200, { 'content-type': T[f.split('.').pop()] || 'text/plain' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } }).listen(port);
  const br = await chromium.launch(), p = await (await br.newContext({ viewport: { width: 412, height: 915 } })).newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  await p.goto(mode === 'docs' ? `http://localhost:${port}/` : 'file://' + path.join(__dirname, '../index.html')); await p.waitForTimeout(2500);
  let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FALHA ') + m); if (!c) fails++; };
  const ts = []; let mudou = 0; await p.click('#startB'); let sd = 11;
  for (let k = 0; k < N; k++) {
    await p.waitForFunction(() => window.__dama.st.over || window.__dama.st.ready, null, { timeout: 15000 });
    const a = await p.evaluate(() => { const s = window.__dama.st; return { over: !!s.over, ms: s.readyMs, key: s.shownKey, eng: document.getElementById('eng').textContent, txt: document.getElementById('ready').textContent, n: s.legal.length, green: !!document.querySelector('g.arrow.ok') }; });
    if (a.over) break;
    if (k === 0) { ok(a.green && /pode jogar/.test(a.txt), 'seta verde e aviso: ' + a.txt); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }); }
    await p.waitForTimeout(300); if (await p.evaluate(() => window.__dama.st.shownKey) !== a.key) mudou++;
    ts.push(a.ms); console.log(`     lance ${k + 1}: ${(a.ms / 1000).toFixed(2)} s · ${a.eng}`);
    await p.evaluate(() => { const d = window.__dama, m = d.st.arrowMove; d.doMove(d.st.legal.find(x => x.from === m.from && x.to === m.to && x.path.join() === m.path.join())); });
    if (await p.evaluate(() => !!window.__dama.st.over)) break;
    await p.waitForTimeout(1000); sd = (sd * 7 + 3) % 1000;
    await p.evaluate(r => { const d = window.__dama; d.doMove(d.st.legal[r % d.st.legal.length]); }, sd);
  }
  const s = ts.slice().sort((a, b) => a - b); console.log(`tempo até "pode jogar": média ${(s.reduce((a, b) => a + b, 0) / s.length / 1000).toFixed(2)} s, metade em até ${(s[s.length >> 1] / 1000).toFixed(2)} s, pior ${(s[s.length - 1] / 1000).toFixed(2)} s (${s.length} lances)`);
  ok(s[s.length - 1] < 7600, 'nunca passa de ~7 s'); ok(mudou === 0, 'depois de verde a seta não muda'); ok(!errs.length, 'sem erros ' + errs.join(' | ').slice(0, 300));
  await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
