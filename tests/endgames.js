// Finais só de damas a partir de posições aleatórias: o lado com mais pontos deve vencer; 1x1 deve empatar.
const D = require('../engine.js');
const e = D.createEngine({ ttBits: 20 });
const MS = +(process.argv[2] || 100), NPOS = +(process.argv[3] || 20);
let seed = 4242; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
const cases = [[1, 1], [2, 1], [3, 1], [1, 2], [1, 3], [2, 2], [3, 2]];
let totalBad = 0;
for (const [kb, kr] of cases) {
  const out = { win_b: 0, win_r: 0, draw: 0, reasons: {} };
  for (let t = 0; t < NPOS; t++) {
    let b;
    for (;;) { // posição sem captura imediata para ninguém
      b = new Int8Array(64);
      const free = D.DARK.slice();
      for (let i = 0; i < kb; i++) b[free.splice(rnd(free.length), 1)[0]] = 2;
      for (let i = 0; i < kr; i++) b[free.splice(rnd(free.length), 1)[0]] = -2;
      e.setPosition(b, 1, 0, null, 0); const m1 = e.legalMoves();
      e.setPosition(b, -1, 0, null, 0); const m2 = e.legalMoves();
      if (m1.length && m2.length && !m1[0].caps.length && !m2[0].caps.length) break;
    }
    e.clearTT();
    const g = D.createGame(e, { board: b, side: t & 1 ? -1 : 1 });
    let st;
    for (;;) {
      const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); st = e.status(); if (st.over) break;
      const r = e.think({ timeMs: MS }); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); g.play(r.best);
    }
    if (st.winner === 1) out.win_b++; else if (st.winner === -1) out.win_r++; else out.draw++;
    out.reasons[st.reason] = (out.reasons[st.reason] || 0) + 1;
  }
  const expect = kb > kr ? 'win_b' : kb < kr ? 'win_r' : 'draw';
  const bad = NPOS - out[expect]; totalBad += bad;
  console.log(`${kb}D pretas x ${kr}D vermelhas: pretas ${out.win_b}, vermelhas ${out.win_r}, empates ${out.draw}  ${JSON.stringify(out.reasons)}  esperado=${expect} desvios=${bad}`);
}
console.log('desvios totais', totalBad);
