// Vários núcleos: A = memória compartilhada (todos na mesma tabela), B = raiz dividida (cada worker com sua parte dos lances).
// uso: node tests/smp_wasm.js <jogos> <ms> <threadsA> <threadsB>   (precisa da CPU livre)
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path'), D = require('../engine.js'), W = require('../src/wasm.js');
const rd = f => new Uint8Array(fs.readFileSync(path.join(__dirname, '../motor', f)));
if (!isMainThread) {
  const wd = workerData, e = wd.shared ? W.createWasmEngine(D, rd('dama_mt.wasm'), null, { shared: wd.shared }) : W.createWasmEngine(D, rd('dama.wasm'), rd('rede.bin'), { ttBits: 17 });
  parentPort.on('message', m => { if (m.clear) { if (!wd.shared || wd.shared.k === 0) e.clearTT(); parentPort.postMessage(0); return; } e.setPosition(m.s.board, m.s.side, m.s.kc, m.s.hist, m.s.ply); parentPort.postMessage(e.think({ timeMs: m.ms, split: wd.shared || wd.n === 1 ? null : { k: wd.k, n: wd.n } })); });
  parentPort.postMessage('ok');
} else (async () => {
  const [, , nG = '40', ms = '150', ta = '3', tb = '3'] = process.argv, H = D.createEngine({ ttBits: 6 }), ops = JSON.parse(fs.readFileSync(path.join(__dirname, 'openings.json'), 'utf8'));
  const mk = async (n, shared) => { let mem, th; if (shared) { mem = new WebAssembly.Memory({ initial: 128, maximum: 16384, shared: true }); th = W.setupShared(rd('dama_mt.wasm'), rd('rede.bin'), mem, 19, n); }
    const ws = []; for (let k = 0; k < n; k++) { const w = new Worker(__filename, { workerData: { k, n, shared: shared ? { memory: mem, sp: th[k].sp, t: th[k].t, k } : null } }); await new Promise(r => w.once('message', r)); ws.push(w); }
    const ask = m => Promise.all(ws.map(w => new Promise(r => { w.once('message', r); w.postMessage(m); })));
    return { ask, best: rs => { rs = rs.filter(r => r.best); return shared ? rs.reduce((a, b) => b.depth > a.depth ? b : a) : rs.reduce((a, b) => b.score > a.score ? b : a); }, end: () => ws.forEach(w => w.terminate()) }; };
  const A = await mk(+ta, true), B = await mk(+tb, false); let w = 0, d = 0, l = 0, dA = 0, dB = 0, nA = 0, nB = 0; const N = +nG;
  for (let i = 0; i < N; i++) {
    await A.ask({ clear: 1 }); await B.ask({ clear: 1 }); const g = D.createGame(H); for (const m of ops[(i >> 1) % ops.length]) g.play(m); const aBlack = !(i & 1); let st;
    for (;;) { const s = g.snapshot(); H.setPosition(s.board, s.side, s.kc, s.hist, s.ply); st = H.status(); if (st.over) break; const lm = H.legalMoves(); let mv = lm[0];
      if (lm.length > 1) { const a = (s.side === 1) === aBlack, P = a ? A : B, r = P.best(await P.ask({ s, ms: +ms })); mv = r.best; if (a) { dA += r.depth; nA++; } else { dB += r.depth; nB++; } }
      H.setPosition(s.board, s.side, s.kc, s.hist, s.ply); if (!g.play(mv)) throw new Error('ilegal'); }
    const r = st.winner === 0 ? 0.5 : (st.winner === 1) === aBlack ? 1 : 0; if (r === 1) w++; else if (r) d++; else l++;
    if (i % 20 === 19) { const p = (w + d / 2) / (i + 1); console.log(`compartilhada(${ta}) x raiz dividida(${tb}): +${w} =${d} -${l}  Elo ${Math.round(-400 * Math.log10(1 / p - 1))}  prof ${(dA / nA).toFixed(1)}/${(dB / nB).toFixed(1)}`); }
  }
  A.end(); B.end();
})();
