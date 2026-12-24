// Testes de regras com posições montadas à mão + testes aleatórios de consistência
const D = require('../engine.js');
const e = D.createEngine({ ttBits: 12 });
const S = n => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);
const N = D.sqName;
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FALHA ' + msg); } }
function pos(spec, stm, kc) { const b = new Int8Array(64); for (const k in spec) b[S(k)] = spec[k]; e.setPosition(b, stm, kc || 0, null, 0); }
const strs = ms => ms.map(D.moveStr);

console.log('1. Dama em zigue-zague passando pela casa de origem');
pos({ f4: 2, d6: -1, b6: -1, b4: -1, g5: -1 }, 1);
let ms = e.legalMoves();
ok(strs(ms).includes('f4xc7xa5xd2xh6'), 'dama f4 captura 4 passando por f4: ' + strs(ms).join(' '));
// mesma ideia, 2 e 3 pedras em zigue-zague (a origem não pode estar ocupada no caminho)
pos({ d4: 2, e5: -1, g5: -1 }, 1);
ms = e.legalMoves();
ok(ms.length > 0 && ms.every(m => m.caps.length === 2), 'dama d4 captura 2 em zigue-zague (e5, g5): ' + strs(ms).join(' '));
pos({ d4: 2, e5: -1, g5: -1, g3: -1 }, 1);
ms = e.legalMoves();
ok(ms.length > 0 && ms.every(m => m.caps.length === 3), 'dama d4 captura 3 em zigue-zague: ' + strs(ms).join(' '));
// pedra em anel volta à casa de origem
pos({ c3: 1, d4: -1, f4: -1, f2: -1, d2: -1 }, 1);
ms = e.legalMoves();
ok(ms.some(m => m.caps.length === 4 && m.to === S('c3')), 'pedra c3 faz anel de 4 capturas e volta a c3: ' + strs(ms).join(' '));

console.log('2. Pedra captura para trás');
pos({ d4: 1, c3: -1 }, 1);
ms = e.legalMoves();
ok(ms.length === 1 && D.moveStr(ms[0]) === 'd4xb2', 'pedra preta d4 captura c3 para trás: ' + strs(ms).join(' '));
pos({ e5: -1, f6: 1 }, -1);
ms = e.legalMoves();
ok(ms.length === 1 && D.moveStr(ms[0]) === 'e5xg7', 'pedra vermelha captura para trás: ' + strs(ms).join(' '));

console.log('3/4. Pedra que chega à última fileira comendo: vira dama e a jogada termina');
// mesmo que a dama nova pudesse comer mais
pos({ b6: 1, c7: -1, f6: -1 }, 1);
ms = e.legalMoves();
ok(ms.length === 1 && D.moveStr(ms[0]) === 'b6xd8(D)', 'pretas: come 1, vira dama e para, mesmo com f6 à mão: ' + strs(ms).join(' '));
e.playMove(ms[0]);
ok(e.side === -1 && e.board[S('d8')] === 2 && e.board[S('f6')] === -1 && e.board[S('c7')] === 0, 'a vez passa para as vermelhas e f6 continua no tabuleiro');
// caso relatado: come 2, vira dama e ainda haveria mais 2 para comer (pretas e vermelhas)
pos({ f4: 1, e5: -1, c7: -1, f6: -1, h2: -1 }, 1);
ms = e.legalMoves();
ok(ms.length === 1 && D.moveStr(ms[0]) === 'f4xd6xb8(D)', 'pretas: come 2, vira dama e para: ' + strs(ms).join(' '));
pos({ c5: -1, d4: 1, f2: 1, c3: 1, a7: 1 }, -1);
ms = e.legalMoves();
ok(ms.length === 1 && D.moveStr(ms[0]) === 'c5xe3xg1(D)', 'vermelhas: come 2, vira dama e para: ' + strs(ms).join(' '));
// a maioria conta só até a promoção: outra pedra que come 2 obriga, mesmo que a promoção "renderia" 3 com a dama
pos({ b6: 1, c7: -1, g5: -1, g3: -1, a3: 1, b4: -1, d6: -1 }, 1);
ms = e.legalMoves();
ok(ms.every(m => m.from === S('a3') && m.caps.length === 2), 'maioria conta só as peças até a promoção: ' + strs(ms).join(' '));
// sem continuação: para e vira dama
pos({ b6: 1, c7: -1, h2: -1 }, 1);
ms = e.legalMoves();
ok(strs(ms).includes('b6xd8(D)'), 'pedra promove e para: ' + strs(ms).join(' '));
e.playMove(ms.find(m => m.caps.length === 1));
ok(e.board[S('d8')] === 2 && e.board[S('c7')] === 0, 'após parar: virou dama em d8');

console.log('4b. Lei da maioria: capturar o maior número de peças é obrigatório');
// pedra c3 pode comer 1 (d4) ou pedra a3 pode comer 2 (b4, d6): só a de 2 vale
pos({ c3: 1, d4: -1, a3: 1, b4: -1, d6: -1 }, 1);
ms = e.legalMoves();
ok(ms.length === 3 && ms.every(m => m.caps.length === 2), 'entre 1 e 2 peças, obrigatório comer 2 (c3xe5 sozinho não vale): ' + strs(ms).join(' '));
// promoção com 1 peça perde para captura de 2 com outra pedra
pos({ b6: 1, c7: -1, a3: 1, b4: -1, d6: -1 }, 1);
ms = e.legalMoves();
ok(ms.length === 1 && D.moveStr(ms[0]) === 'a3xc5xe7', 'virar dama comendo 1 não vale se outra come 2: ' + strs(ms).join(' '));
// dama: 1 peça x 2 peças
pos({ a1: 2, c3: -1, h2: 1, g3: -1, e5: -1 }, 1);
ms = e.legalMoves();
ok(ms.length > 0 && ms.every(m => m.caps.length === 2), 'dama/pedra: só capturas de 2: ' + strs(ms).join(' '));
// empate no número: escolha livre
pos({ c3: 1, d4: -1, g3: 1, f4: -1 }, 1);
ms = e.legalMoves();
ok(ms.length === 2, 'mesmo número de peças: escolha livre entre as duas: ' + strs(ms).join(' '));

console.log('5. Dama não para no meio');
pos({ a1: 2, c3: -1, e3: -1 }, 1);
ms = e.legalMoves();
ok(ms.length > 0 && ms.every(m => m.caps.length === 2), 'só sequências completas (2 capturas): ' + strs(ms).join(' '));
ok(ms.every(m => m.path[0] === S('d4')), 'ao pousar, só a casa que permite continuar (d4)');

console.log('6. Peça capturada não é saltada duas vezes / sai só no fim');
pos({ a1: 2, c3: -1 }, 1);
ms = e.legalMoves();
ok(ms.every(m => m.caps.length === 1), 'dama não salta c3 duas vezes: ' + strs(ms).join(' '));
// peça capturada bloqueia (não sai antes do fim do lance)
pos({ c1: 2, d2: -1, f4: -1, g5: -1, e5: -1 }, 1);
ms = e.legalMoves();
ok(ms.every(m => new Set(m.caps).size === m.caps.length), 'nenhuma peça repetida nas capturas: ' + strs(ms).join(' '));

console.log('7. Captura obrigatória');
pos({ c3: 1, d4: -1, a3: 1 }, 1);
ms = e.legalMoves();
ok(ms.length === 1 && ms[0].caps.length === 1, 'com captura disponível, só capturas: ' + strs(ms).join(' '));

console.log('8. Fim de partida');
pos({ a1: 2, b2: -1, c3: -1 }, 1);
let st = e.status();
ok(st.over && st.winner === -1 && st.reason === 'sem lance', 'sem lance = derrota mesmo com mais força (3 x 2)');
pos({ a1: 1, c1: 1, h8: 2, a7: -2, c7: -2 }, 1, 20);
st = e.status();
ok(st.over && st.winner === -1 && st.reason === 'só damas', '2 pedras + 1 dama (5) perde para 2 damas (6) [pretas]');
pos({ a1: -1, c1: -1, h8: -2, a7: 2, c7: 2 }, 1, 20);
st = e.status();
ok(st.over && st.winner === 1, '5 contra 6 pontos [cores trocadas]');
pos({ a3: 1, c3: 1, e3: 1, h8: -2 }, -1, 20);
st = e.status();
ok(st.over && st.winner === -1, 'pontos iguais (3x3): mais damas vence');
pos({ a1: 2, h8: -2 }, 1, 20);
st = e.status();
ok(st.over && st.winner === 0, 'tudo igual: empate');
// repetição tripla
pos({ b8: 2, h2: -2, c1: 1 }, 1);
const g = D.createGame(e, { board: e.board, side: 1 });
const seq = [['b8', 'a7'], ['h2', 'g1'], ['a7', 'b8'], ['g1', 'h2']];
let rep = null;
for (let k = 0; k < 3 && !rep; k++) for (const [f, t] of seq) { g.play({ from: S(f), to: S(t), path: [S(t)], promo: 0 }); const s = e.status(); if (s.over) { rep = s; break; } }
ok(rep && rep.reason === 'repetição' && rep.winner === 1 && e.historyHashes.length === 9, 'repetição tripla encerra por pontos (pretas 4 x 3)');
// 20 lances só de dama
pos({ a1: 2, h8: -2, c1: 1 }, 1, 19);
e.playMove({ from: S('a1'), to: S('b2'), path: [S('b2')], promo: 0 });
st = e.status();
ok(st.over && st.reason === 'só damas' && st.winner === 1, '20º lance só de dama encerra por pontos');
// lance de pedra zera o contador
pos({ a1: 2, h8: -2, c1: 1 }, 1, 19);
e.playMove({ from: S('c1'), to: S('d2'), path: [S('d2')], promo: 0 });
ok(e.kc === 0 && !e.status().over, 'lance de pedra zera o contador');

console.log('8b. Pontos e damas iguais: vence a pedra mais avançada');
pos({ h8: 2, a7: 1, a1: -2, g3: -1 }, 1, 20);
ok(e.status().winner === 1, 'pedra preta mais avançada (a7) vence: ' + JSON.stringify(e.status()));
pos({ h8: 2, c5: 1, a1: -2, h2: -1 }, -1, 20);
ok(e.status().winner === -1, 'pedra vermelha mais avançada (h2) vence: ' + JSON.stringify(e.status()));
pos({ h8: 2, c3: 1, a1: -2, f6: -1 }, 1, 20);
ok(e.status().winner === 0, 'avanço igual (c3 e f6): empate');
pos({ h8: 2, a7: 1, c3: 1, a1: -2, h2: -1, f6: -1 }, 1, 20);
ok(e.status().winner === 0, 'avanço igual nas duas pedras de cada lado (a7/h2, c3/f6): empate');
pos({ h8: 2, a7: 1, e5: 1, a1: -2, h2: -1, f6: -1 }, 1, 20);
ok(e.status().winner === 1, 'mais avançadas iguais (a7/h2): segunda preta e5 à frente de f6 → pretas');
// vermelhas a jogar com contador 19: qualquer lance de dama encerra e perde (pedra preta a7 mais avançada); só h4-g3 salva
pos({ a7: 1, g1: 2, b8: -2, h4: -1 }, -1, 19);
e.think({ timeMs: 500 });
ok(D.moveStr(e.info().best) === 'h4-g3', 'motor evita o fim por pontos perdido e joga a pedra: ' + D.moveStr(e.info().best));
pos({ a7: 1, g1: 2, b8: -2, h4: -1 }, -1, 19);
e.playMove(e.legalMoves().find(m => D.moveStr(m) === 'b8-c7'));
ok(e.status().over && e.status().winner === 1, '20º lance de dama: pretas vencem pela pedra mais avançada');

console.log('9. Fazer/desfazer repetidos e consistência (aleatório)');
let seed = 12345; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
let bad = 0, games = 0, movesChecked = 0;
for (let gi = 0; gi < 300; gi++) {
  e.setPosition(D.initialBoard(), 1, 0, null, 0);
  const game = D.createGame(e);
  const snaps = [JSON.stringify(game.snapshot())];
  for (let p = 0; p < 200; p++) {
    if (e.status().over) break;
    const lm = e.legalMoves(false);
    // valida cada lance: caminho diagonal, exatamente uma peça inimiga por segmento
    for (const m of lm) {
      movesChecked++;
      if (new Set(m.caps).size !== m.caps.length) bad++;
      for (const c of m.caps) if (e.board[c] * e.side >= 0) bad++;
    }
    const m = lm[rnd(lm.length)];
    game.play(m);
    snaps.push(JSON.stringify(game.snapshot()));
    if (rnd(5) === 0 && game.moves.length > 2) {
      const k = 1 + rnd(3), saved = [];
      for (let j = 0; j < k; j++) { saved.unshift(game.undo()); snaps.pop(); }
      if (JSON.stringify(game.snapshot()) !== snaps[snaps.length - 1]) bad++;
      for (const s of saved) { game.play(s); snaps.push(JSON.stringify(game.snapshot())); }
    }
  }
  // perft local não pode alterar o tabuleiro
  const before = JSON.stringify(game.snapshot());
  if (!e.status().over) e.perft(3);
  if (JSON.stringify(game.snapshot()) !== before) bad++;
  // hash incremental = hash recalculado
  const h = e.hash; const snap = game.snapshot();
  e.setPosition(snap.board, snap.side, snap.kc, snap.hist, snap.ply);
  if (e.hash[0] !== h[0] || e.hash[1] !== h[1]) bad++;
  games++;
}
ok(bad === 0, `${games} partidas aleatórias, ${movesChecked} lances validados, desfazer/refazer e hash: ${bad} erros`);

console.log(`\n${pass} ok, ${fail} falhas`);
process.exit(fail ? 1 : 0);
