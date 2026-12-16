// Finais dama+pedra x dama+pedra (pontos e damas iguais): o motor A (avaliação conhece o desempate por avanço)
// contra B (não conhece), mesma posição com cores trocadas. Uso: node tests/adv_endgame.js [ms] [posições]
const D = require('../engine.js');
const MS = +(process.argv[2] || 100), NPOS = +(process.argv[3] || 100);
// opções opcionais: [4] = JSON do motor A, [5] = JSON do motor B, [6] = semente
const A = D.createEngine(Object.assign({ ttBits: 20 }, JSON.parse(process.argv[4] || '{}')));
const B = D.createEngine(Object.assign({ ttBits: 20 }, JSON.parse(process.argv[5] || '{"advEval":false}')));
let seed = +(process.argv[6] || 777); const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
let sA = 0, games = 0; const res = { w: 0, d: 0, l: 0 }, reasons = {};
for (let t = 0; t < NPOS; t++) {
  let b;
  for (;;) {
    b = new Int8Array(64); const free = D.DARK.slice();
    const put = (v, ok) => { for (;;) { const i = rnd(free.length), q = free[i]; if (ok(q >> 3)) { free.splice(i, 1); b[q] = v; return; } } };
    put(2, () => true); put(-2, () => true); put(1, r => r < 7); put(-1, r => r > 0);
    A.setPosition(b, 1, 0, null, 0); const m1 = A.legalMoves(); A.setPosition(b, -1, 0, null, 0); const m2 = A.legalMoves();
    if (m1.length && m2.length && !m1[0].caps.length && !m2[0].caps.length) break;
  }
  for (const aSide of [1, -1]) {
    A.clearTT(); B.clearTT();
    const g = D.createGame(A, { board: b, side: t & 1 ? -1 : 1 }); let st;
    for (;;) {
      const s = g.snapshot(); A.setPosition(s.board, s.side, s.kc, s.hist, s.ply); st = A.status(); if (st.over) break;
      const e = s.side === aSide ? A : B; e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
      const r = e.think({ timeMs: MS }); g.play(r.best);
    }
    games++; reasons[st.reason + '/' + (st.tie || '')] = (reasons[st.reason + '/' + (st.tie || '')] || 0) + 1;
    if (st.winner === aSide) { sA += 1; res.w++; } else if (st.winner === 0) { sA += 0.5; res.d++; } else res.l++;
  }
}
const p = sA / games, elo = p <= 0 || p >= 1 ? NaN : -400 * Math.log10(1 / p - 1);
console.log(`A x B: +${res.w} =${res.d} -${res.l}  ${(100 * p).toFixed(1)}%  Elo ${elo.toFixed(0)}  ${JSON.stringify(reasons)}`);
