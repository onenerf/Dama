// Gera aberturas equilibradas: todas as sequências de 4 lances, filtradas por busca (|score| <= 30)
const D = require('../engine.js'), fs = require('fs');
const e = D.createEngine({ ttBits: 20 });
const seqs = [];
function rec(g, depth) {
  const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
  if (depth === 0) { seqs.push(g.moves.slice()); return; }
  for (const m of e.legalMoves()) { g.play(m); rec(g, depth - 1); g.undo(); }
}
rec(D.createGame(e), 4);
const seen = new Set(), good = [];
for (const sq of seqs) {
  const g = D.createGame(e); sq.forEach(m => g.play(m));
  const key = e.hash.join(':'); if (seen.has(key)) continue; seen.add(key);
  const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
  const r = e.think({ maxDepth: 10 });
  if (Math.abs(r.score) <= 30) good.push(sq);
}
let seed = 99; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
for (let i = good.length - 1; i > 0; i--) { const j = rnd(i + 1); [good[i], good[j]] = [good[j], good[i]]; }
const out = good.slice(0, 400);
fs.writeFileSync(__dirname + '/openings.json', JSON.stringify(out));
console.log(`sequências ${seqs.length}, posições únicas ${seen.size}, equilibradas ${good.length}, salvas ${out.length}`);
