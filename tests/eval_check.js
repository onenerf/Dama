// A avaliação incremental deve dar exatamente o mesmo valor que a de referência (varredura do tabuleiro)
const D = require('../engine.js');
const e = D.createEngine({ ttBits: 8 });
let seed = 77; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
let n = 0, bad = 0;
for (let g = 0; g < 300; g++) {
  const game = D.createGame(e);
  for (let p = 0; p < 200; p++) {
    if (e.status().over) break;
    if (e.evaluate() !== e.evaluateRef()) bad++; n++;
    const lm = e.legalMoves(false); game.play(lm[rnd(lm.length)]);
  }
}
console.log(`${n} posições: ${bad} diferenças`); process.exit(bad ? 1 : 0);
