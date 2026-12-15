const D = require('../engine.js');
const T = +(process.argv[2] || 15000);
const e = D.createEngine({ ttBits: 22 });
const g = D.createGame(e);
// posições: inicial + algumas de meio-jogo por lances pré-definidos de auto-jogo rápido
const res = [];
for (let k = 0; k < 3; k++) {
  const snap = g.snapshot();
  e.setPosition(snap.board, snap.side, snap.kc, snap.hist, snap.ply);
  const r = e.think({ timeMs: T, onIter: i => { if (process.env.V) console.log(' d' + i.depth, i.score, D.moveStr(i.best), i.nodes, i.timeMs + 'ms'); } });
  console.log(`pos ${k}: prof ${r.depth} (sel ${r.selDepth}) nós ${r.nodes} nós/s ${r.nps} lance ${D.moveStr(r.best)} score ${r.score}`);
  res.push(r);
  // avança 6 lances com busca curta para próxima posição
  for (let j = 0; j < 6; j++) { const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); const q = e.think({ timeMs: 200 }); g.play(q.best); }
}
const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
console.log(`média: prof ${avg(res.map(r => r.depth))}, nós/s ${avg(res.map(r => r.nps))}`);
