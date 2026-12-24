// Tabela de finais no app: carrega em todos os modos e resolve um final de 4 peças que a busca sozinha não enxerga. uso: node tests/ui_finais.js
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
(async () => {
  const root = path.join(__dirname, '../docs'); const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; try { const b = fs.readFileSync(root + f); r.writeHead(200, { 'content-type': f.endsWith('js') ? 'text/javascript' : f.endsWith('html') ? 'text/html' : 'application/octet-stream' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } }).listen(8932);
  const br = await chromium.launch(); let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FALHA ') + m); if (!c) fails++; };
  const POS = '..b................r.B.......R..'; // pretas: c1 e f6(dama); vermelhas: g5 e c8(dama), pretas jogam (a nota da busca sem tabela era -0,68 com prof. 12)
  for (const [nome, url, pre] of [['instalado', 'http://localhost:8932/', ''], ['arquivo único', 'file://' + path.join(__dirname, '../index.html'), ''], ['compatível', 'file://' + path.join(__dirname, '../index.html'), 'window.DAMA_NO_RELAXED=self.DAMA_NO_RELAXED=true;'], ['sem DecompressionStream', 'file://' + path.join(__dirname, '../index.html'), 'x']]) {
    const p = await (await br.newContext({ viewport: { width: 412, height: 915 } })).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
    if (pre === 'x') await p.addInitScript(() => { const B = window.Blob; window.Blob = function (a, o) { return new B(["self.DecompressionStream=undefined;"].concat(a), o); }; }); else if (pre) await p.addInitScript(pre);
    await p.goto(url); await p.waitForTimeout(2500); await p.click('#startB');
    await p.evaluate(s => { const b = new Array(64).fill(0); for (let i = 0; i < 32; i++) { const r = i >> 2, q = r * 8 + (i & 3) * 2 + (r & 1); b[q] = { b: 1, B: 2, r: -1, R: -2 }[s[i]] || 0; } window.__dama.loadPosition(b, 1); }, POS);
    await p.waitForFunction(() => window.__dama.st.ready, null, { timeout: 9000 }); const t = await p.textContent('#eng'), sh = await p.evaluate(() => window.__dama.backend.shared);
    console.log(`     ${nome}: ${t} · ${await p.textContent('#ready')}`); if (nome === 'instalado') ok(sh, 'núcleos juntos');
    if (pre === 'x') ok(!/final/.test(t), 'sem descompactador o app joga normalmente, sem a tabela'); else ok(/final (ganho|perdido)|vence|perde|\+0\.00/.test(t), nome + ': resultado exato'); ok(!errs.length, 'sem erros ' + errs.join('|')); await p.close();
  }
  await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
