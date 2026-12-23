// Memória de fábrica: analisa a fundo as posições das primeiras jogadas (as duas cores começando)
// uso: node tests/build_memory.js <ms plies 0-2> <ms ply 3> <threads> <saida.json>
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const D = require('../engine.js');
if (!isMainThread) {
  const fs = require('fs'), W = require('../src/wasm.js'), rd = f => new Uint8Array(fs.readFileSync(__dirname + '/../motor/' + f));
  const e = W.createWasmEngine(D, rd('dama.wasm'), rd('rede.bin'), { ttBits: 21 });
  const out = [];
  for (const p of workerData.list) {
    e.setPosition(p.board, p.side, p.kc, p.hist, p.ply); e.clearTT();
    if (e.legalMoves().length < 2) continue;
    e.setPosition(p.board, p.side, p.kc, p.hist, p.ply);
    const r = e.think({ timeMs: p.ms });
    if (r.best && r.depth >= 10) out.push([r.lk[0], r.lk[1], r.score, Math.abs(r.score) > D.MATE_TH ? Math.max(r.depth, 24) : r.depth, r.bestKey]);
  }
  parentPort.postMessage(out);
} else {
  const [, , msA = '30000', msB = '6000', thr = '3', outF = 'data/memory_seed.json'] = process.argv;
  const e = D.createEngine({ ttBits: 8, learn: false });
  const seen = new Set(), list = [];
  for (const first of [1, -1]) {
    const g = D.createGame(e, { board: D.initialBoard(), side: first });
    (function rec(depth) {
      const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
      const key = e.learnKey().join(',');
      if (!seen.has(key)) { seen.add(key); list.push(Object.assign({ ms: depth <= 2 ? +msA : +msB }, s)); }
      if (depth >= 3) return;
      for (const m of e.legalMoves()) { g.play(m); rec(depth + 1); g.undo(); }
    })(0);
  }
  console.log('posições:', list.length);
  // distribui equilibrando o tempo
  const T = +thr, parts = Array.from({ length: T }, () => ({ list: [], t: 0 }));
  list.sort((a, b) => b.ms - a.ms).forEach(p => { const q = parts.reduce((a, b) => a.t <= b.t ? a : b); q.list.push(p); q.t += p.ms; });
  Promise.all(parts.map(p => new Promise(r => new Worker(__filename, { workerData: { list: p.list } }).on('message', r)))).then(rs => {
    const all = rs.flat(); fs.writeFileSync(outF, JSON.stringify(all.flat()));
    console.log('entradas:', all.length, 'profundidade média:', (all.reduce((a, x) => a + x[3], 0) / all.length).toFixed(1));
  });
}
