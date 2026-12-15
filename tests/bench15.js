// Nós/s e profundidade em 15 s por lance, 1 núcleo, em 6 posições de abertura/meio-jogo
const D = require('../engine.js');
const T = +(process.argv[2] || 15000);
const ops = require('./openings.json');
const e = D.createEngine({ ttBits: 22 });
const res = [];
for (const k of [1, 2, 3, 4, 7, 9]) {
  const g = D.createGame(e); ops[k].forEach(m => g.play(m));
  // avança 10 lances (meio-jogo) com busca curta
  for (let j = 0; j < 10 && k > 3; j++) { const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); g.play(e.think({ timeMs: 100 }).best); }
  const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); e.clearTT();
  if (e.legalMoves().length < 2) continue;
  const r = e.think({ timeMs: T });
  console.log(`pos ${k}: prof ${r.depth} (seletiva ${r.selDepth}) nós ${r.nodes} nós/s ${r.nps} lance ${D.moveStr(r.best)}`);
  res.push(r);
}
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
console.log(`MÉDIA: profundidade ${avg(res.map(r => r.depth)).toFixed(1)}, nós/s ${Math.round(avg(res.map(r => r.nps)))}`);
