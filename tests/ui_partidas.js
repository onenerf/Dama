// Partidas inteiras no app publicado (docs/): as pretas seguem a seta verde; as vermelhas são outro motor com tempo fixo.
// uso: node tests/ui_partidas.js <partidas> <ms das vermelhas> <motor.wasm das vermelhas> [semente] [saida.jsonl]
// REDEV=arquivo: rede das vermelhas (padrão motor/rede.bin)
// nas partidas normais os 2 primeiros lances das vermelhas são ao acaso (para variar); SEM_ACASO=1 desliga
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const D = require('../engine.js'), W = require('../src/wasm.js'), [, , nG = '2', msR = '1000', wR = path.join(__dirname, '../motor/dama.wasm'), seed0 = '1', outF] = process.argv;
(async () => {
  const root = path.join(__dirname, '../docs'), port = 8940 + (+seed0 % 50); const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; try { const b = fs.readFileSync(root + f); r.writeHead(200, { 'content-type': f.endsWith('js') ? 'text/javascript' : f.endsWith('html') ? 'text/html' : 'application/octet-stream' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } }).listen(port);
  const rd = f => new Uint8Array(fs.readFileSync(f)), R = W.createWasmEngine(D, rd(wR), rd(process.env.REDEV || path.join(__dirname, '../motor/rede.bin')), { ttBits: 18 }); R.tbLoad(rd(path.join(__dirname, '../motor/finais.bin')));
  let sd = +seed0 * 7919; const rnd = n => { sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff; return (sd >> 8) % n; };
  const br = await chromium.launch(), p = await (await br.newContext({ viewport: { width: 412, height: 915 } })).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(`http://localhost:${port}/`); await p.waitForTimeout(2500); const c = [0, 0, 0], tempos = []; let mudou = 0;
  for (let k = 0; k < +nG; k++) {
    await p.click(k ? '#btnNew' : '#startB'); if (k) { await p.waitForTimeout(300); await p.click('#startB'); } const log = [], tm = [];
    for (;;) {
      const s = await p.evaluate(() => { const d = window.__dama; return { over: d.st.over, side: d.rules.side, snap: d.game.snapshot(), n: d.st.legal.length }; }); if (s.over) { var over = s.over; break; }
      if (s.side === 1) {
        await p.waitForFunction(() => window.__dama.st.ready, null, { timeout: 12000 }); const r = await p.evaluate(() => { const d = window.__dama, a = d.st.arrowMove, m = d.st.legal.find(x => x.from === a.from && x.path.join() === a.path.join()); const t = d.st.readyMs; d.doMove(m); return [t, [m.from, ...m.path]]; });
        if (s.n > 1) { tm.push(r[0]); tempos.push(r[0]); } log.push(r[1].map(D.sqName || (q => 'abcdefgh'[q & 7] + ((q >> 3) + 1))).join('-'));
      } else {
        const b = Int8Array.from(Object.values(s.snap.board)); R.setPosition(b, s.snap.side, s.snap.kc, s.snap.hist, s.snap.ply); let m; const lm = R.legalMoves();
        if (!process.env.SEM_ACASO && log.length < 4 && lm.length > 1) { const q = lm.map(x => x); m = q[rnd(q.length)]; } else if (lm.length === 1) m = lm[0]; else m = R.think({ timeMs: +msR }).best;
        await p.evaluate(x => { const d = window.__dama; d.doMove(d.st.legal.find(y => y.from === x.from && y.to === x.to && y.caps.slice().sort().join() === x.caps.slice().sort().join())); }, { from: m.from, to: m.to, caps: Array.from(m.caps) }); log.push([m.from, ...m.path].map(q => 'abcdefgh'[q & 7] + ((q >> 3) + 1)).join('-'));
      }
    }
    c[over.winner === 1 ? 0 : over.winner === -1 ? 2 : 1]++; const md = tm.reduce((a, b) => a + b, 0) / tm.length;
    console.log(`partida ${k + 1}: ${over.winner === 1 ? 'pretas vencem' : over.winner === -1 ? 'PRETAS PERDEM' : 'empate'} (${over.reason}, ${log.length} lances) · verde em média ${(md / 1000).toFixed(2)} s, pior ${(Math.max(...tm) / 1000).toFixed(2)} s`);
    if (outF) fs.appendFileSync(outF, JSON.stringify({ semente: +seed0, partida: k + 1, pretas: over.winner, motivo: over.reason, msVermelhas: +msR, lances: log }) + '\n');
  }
  tempos.sort((a, b) => a - b); console.log(`pretas (app): +${c[0]} =${c[1]} -${c[2]} · verde: média ${(tempos.reduce((a, b) => a + b, 0) / tempos.length / 1000).toFixed(2)} s, metade até ${(tempos[tempos.length >> 1] / 1000).toFixed(2)} s, 90% até ${(tempos[Math.floor(tempos.length * .9)] / 1000).toFixed(2)} s, pior ${(tempos[tempos.length - 1] / 1000).toFixed(2)} s ${errs.length ? 'ERROS ' + errs.join('|') : '· sem erros'}`);
  await br.close(); srv.close(); process.exit(errs.length ? 1 : 0);
})();
