// Revisão de uma partida copiada do app ("Copiar partida"): reanalisa cada lance das pretas com tempo longo
// e aponta onde a nota caiu. Uso: node tests/review.js partida.txt [ms por posição]
const fs = require('fs'); const D = require('../engine.js');
const txt = fs.readFileSync(process.argv[2], 'utf8'), MS = +(process.argv[3] || 20000);
const W = require('../src/wasm.js'), rd = f => new Uint8Array(fs.readFileSync(__dirname + '/../motor/' + f));
const e = W.createWasmEngine(D, rd('dama.wasm'), rd('rede.bin'), { ttBits: 20 }), rules = D.createEngine({ ttBits: 6 });
// nota da posição para as pretas; com lance único segue a sequência forçada até haver escolha (antes devolvia 0)
function nota(s) {
  const h = D.createEngine({ ttBits: 4 }); h.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
  for (;;) { const st = h.status(); if (st.over) return st.winner * D.WIN; const m = h.legalMoves(); if (m.length > 1) break; h.playMove(m[0]); }
  e.setPosition(Array.from(h.board), h.side, h.kc, h.historyHashes.slice(0, -1), h.gamePly); const r = e.think({ timeMs: MS }); return r.score * h.side;
}
const S = n => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);
let board = D.initialBoard(), first = /começam as vermelhas/.test(txt) ? -1 : 1;
const ini = txt.match(/^início: (.*)$/m);
if (ini) { board = new Int8Array(64); for (const w of ini[1].trim().split(/\s+/)) { const [q, v] = w.split(':'); board[S(q)] = +v; } }
const moves = [...txt.matchAll(/^\d+\. (Pretas|Vermelhas) (\S+)/gm)].map(m => m[2]);
const g = D.createGame(rules, { board, side: first });
const fmt = s => Math.abs(s) > D.MATE_TH ? (s > 0 ? 'vence em ' : 'perde em ') + (D.WIN - Math.abs(s)) : (s >= 0 ? '+' : '') + (s / 100).toFixed(2);
for (let k = 0; k < moves.length; k++) {
  const s = g.snapshot(); rules.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
  const lm = rules.legalMoves(), mv = rules.legalMoves(false).find(m => D.moveStr(m) === moves[k]);
  if (!mv) { console.log(`lance ${k + 1} ${moves[k]} não reconhecido; legais: ${lm.map(D.moveStr).join(' ')}`); process.exit(1); }
  if (s.side === 1 && lm.length > 1) {
    e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); const i = e.think({ timeMs: MS }), best = D.moveStr(i.best);
    let line = `${k + 1}. pretas jogaram ${moves[k]} · melhor ${best} ${fmt(i.score)} prof ${i.depth}`;
    if (best !== moves[k]) { g.play(mv); const sc = nota(g.snapshot()); g.undo(); line += ` · jogado ${fmt(sc)}` + (i.score - sc >= 50 ? '  <<< ERRO' : ''); }
    console.log(line);
  }
  g.play(mv);
}
console.log('fim:', JSON.stringify(rules.status()));
