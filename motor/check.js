// Gera posições ao acaso com os resultados do motor JS, para conferir o motor em C: node motor/check.js | tool check
const D = require('../engine.js'); const e = D.createEngine({ ttBits: 8 });
let seed = 7; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const CH = { 0: '.', 1: 'b', 2: 'B', '-1': 'r', '-2': 'R' }; const out = [];
function put(b, side, kc) {
  e.setPosition(b, side, kc, null, 0); const p1 = e.legalMoves().length; const p3 = p1 ? e.perft(3) : 0; const ev = e.evaluate(), h = e.hash;
  e.setPosition(b, side, 20, null, 0); const st = e.status(); const pt = st.winner * side; // contador 20: decide por pontos
  out.push(D.DARK.map(q => CH[b[q]]).join('') + ` ${side} ${kc} ${p1} ${p3} ${ev} ${h[0]} ${h[1]} ${pt || 0}`);
}
for (let t = 0; t < 4000; t++) {
  const b = new Int8Array(64), free = D.DARK.slice(), np = 2 + rnd(16);
  for (let i = 0; i < np; i++) { const q = free.splice(rnd(free.length), 1)[0], r = q >> 3; let v = [1, -1, 1, -1, 2, -2][rnd(6)]; if ((v === 1 && r === 7) || (v === -1 && r === 0)) v *= 2; b[q] = v; }
  put(b, rnd(2) ? 1 : -1, rnd(20));
}
for (let g = 0; g < 60; g++) { const G = D.createGame(e, { board: D.initialBoard(), side: g & 1 ? 1 : -1 });
  for (;;) { const s = G.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); if (e.status().over) break; put(Int8Array.from(s.board), s.side, s.kc); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); const m = e.legalMoves(); G.play(m[rnd(m.length)]); } }
process.stdout.write(out.join('\n') + '\n');
