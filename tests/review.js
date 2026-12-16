// Revisão de uma partida copiada do app ("Copiar partida"): reanalisa cada lance das pretas com tempo longo
// e aponta onde a nota caiu. Uso: node tests/review.js partida.txt [ms por posição]
const fs = require('fs'); const D = require('../engine.js');
const txt = fs.readFileSync(process.argv[2], 'utf8'), MS = +(process.argv[3] || 20000);
const e = D.createEngine({ ttBits: 23, learn: false });
const S = n => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);
let board = D.initialBoard(), first = /começam as vermelhas/.test(txt) ? -1 : 1;
const ini = txt.match(/^início: (.*)$/m);
if (ini) { board = new Int8Array(64); for (const w of ini[1].trim().split(/\s+/)) { const [q, v] = w.split(':'); board[S(q)] = +v; } }
const moves = [...txt.matchAll(/^\d+\. (Pretas|Vermelhas) (\S+)/gm)].map(m => m[2]);
const g = D.createGame(e, { board, side: first });
const fmt = s => Math.abs(s) > D.MATE_TH ? (s > 0 ? 'vence em ' : 'perde em ') + (D.WIN - Math.abs(s)) : (s >= 0 ? '+' : '') + (s / 100).toFixed(2);
for (let k = 0; k < moves.length; k++) {
  const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
  const mv = e.legalMoves(false).find(m => D.moveStr(m) === moves[k]);
  if (!mv) { console.log(`lance ${k + 1} ${moves[k]} não reconhecido; legais: ${e.legalMoves().map(D.moveStr).join(' ')}`); process.exit(1); }
  if (s.side === 1 && e.legalMoves().length > 1) {
    e.think({ timeMs: MS }); const i = e.info(), best = D.moveStr(i.best);
    let line = `${k + 1}. pretas jogaram ${moves[k]} · melhor ${best} ${fmt(i.score)} prof ${i.depth}`;
    if (best !== moves[k]) { // nota do lance jogado: busca na posição seguinte, do ponto de vista das pretas
      e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); e.playMove(mv); const s2 = { b: Array.from(e.board), side: e.side, kc: e.kc, h: e.historyHashes.slice(0, -1), p: e.gamePly };
      e.setPosition(s2.b, s2.side, s2.kc, s2.h, s2.p); const st = e.status();
      const sc = st.over ? (st.winner === 1 ? D.WIN : st.winner === -1 ? -D.WIN : 0) : -(e.think({ timeMs: MS }), e.info().score);
      line += ` · jogado ${fmt(sc)}` + (i.score - sc >= 50 ? '  <<< ERRO' : '');
    }
    console.log(line);
  }
  g.play(mv);
}
const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); console.log('fim:', JSON.stringify(e.status()));
