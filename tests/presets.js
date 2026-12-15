// Configurações de motores para torneios (base = pesos ajustados w3)
const D = require('../engine.js');
const T = D.TUNED_W;
const row = i => D.DARK[i] >> 3, col = i => D.DARK[i] & 7;
const mapT = f => ({ pmo: T.pmo.map((v, i) => v + f(i)), pme: T.pme.map((v, i) => v + f(i)) });
const center = i => row(i) >= 2 && row(i) <= 5 && col(i) >= 2 && col(i) <= 5;
module.exports = {
  base: {},
  nolmr: { lmr: false },
  threat: { threatExt: true },
  asp: { asp: true },
  pvtt: { pvTT: true },
  orig: { weights: Object.assign({}, D.DEFAULT_W, { pmo: null, pme: null, conn: 3, kingVal: 300, kingMob: 2, kingTrap: -30, kingDiag: 15, kingCenter: 4, trade: 2, kcBonus: 5, soleKing: 0, runaway: 0 }) },
  // estilos (variações dos pesos ajustados)
  agressivo: { weights: Object.assign(mapT(i => 5 * row(i)), { trade: 8, runaway: 20 }) },
  defensivo: { weights: Object.assign(mapT(i => (row(i) === 0 ? 25 : 0) - 2 * row(i)), { trade: 0 }) },
  centro: { weights: Object.assign(mapT(i => center(i) ? 25 : -5), { kingCenter: 15 }) },
  raso9: { maxDepth: 9 },
};
module.exports.ponder = { ponder: true };
module.exports.t400 = { timeMs: 400 }; module.exports.t100 = { timeMs: 100 };
module.exports.lmrAgg = { lmrI: 2, lmr2I: 6, lmr2D: 5 };
