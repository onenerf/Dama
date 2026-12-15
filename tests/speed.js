const D = require('../engine.js');
const e = D.createEngine({ ttBits: 22 });
const g = D.createGame(e);
let t = 0, n = 0;
for (let k = 0; k < 3; k++) {
  const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); e.clearTT();
  const t0 = Date.now(); const r = e.think({ maxDepth: +(process.argv[2] || 13) }); t += Date.now() - t0; n += r.nodes;
  g.play(r.best); const s2 = g.snapshot(); e.setPosition(s2.board, s2.side, s2.kc, s2.hist, s2.ply); g.play(e.legalMoves()[0]);
}
console.log(`tempo ${t} ms, nós ${n}, nós/s ${Math.round(n / t * 1000)}`);
