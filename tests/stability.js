// Estabilidade: o lance de 15 s (tempo do app) muda quando o motor pensa 60 s?
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const D = require('../engine.js');
const ops = require('./openings.json');
if (!isMainThread) {
  const e = D.createEngine({ ttBits: 22 });
  const out = [];
  for (const k of workerData.idx) {
    const g = D.createGame(e); ops[k].forEach(m => g.play(m));
    for (let j = 0; j < 8 + (k % 12); j++) { const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); if (e.status().over) break; g.play(e.think({ timeMs: 60 }).best); }
    const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
    if (e.status().over || e.legalMoves().length < 2) continue;
    const r = {};
    for (const T of [3000, 15000, 60000]) { e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); e.clearTT(); const i = e.think({ timeMs: T }); r[T] = { m: D.moveStr(i.best), sc: i.score, d: i.depth }; }
    out.push(r);
  }
  parentPort.postMessage(out);
} else {
  const idx = Array.from({ length: 24 }, (_, i) => i * 13 % 400), per = 4;
  Promise.all(Array.from({ length: per }, (_, t) => new Promise(r => new Worker(__filename, { workerData: { idx: idx.filter((_, i) => i % per === t) } }).on('message', r)))).then(rs => {
    const all = rs.flat(); let same15 = 0, same3 = 0, bigDiff = 0;
    for (const r of all) { if (r[15000].m === r[60000].m) same15++; if (r[3000].m === r[60000].m) same3++; if (Math.abs(r[15000].sc - r[60000].sc) > 100 && r[15000].m !== r[60000].m) bigDiff++;
      console.log(`3s ${r[3000].m} d${r[3000].d} ${r[3000].sc} | 15s ${r[15000].m} d${r[15000].d} ${r[15000].sc} | 60s ${r[60000].m} d${r[60000].d} ${r[60000].sc}`); }
    console.log(`posições ${all.length}: lance de 15s = lance de 60s em ${same15}; lance de 3s = 60s em ${same3}; troca com diferença > 1 pedra: ${bigDiff}`);
  });
}
