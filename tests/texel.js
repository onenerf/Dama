// Ajuste Texel: minimiza erro quadrático entre sigmoide(avaliação) e resultado das partidas.
// uso: node tests/texel.js <dados...> --out pesos.json [--start pesos.json] [--iters 8]
const fs = require('fs');
const D = require('../engine.js');
const args = process.argv.slice(2);
const files = args.filter(a => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'));
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const outF = opt('out') || 'weights.json', iters = +(opt('iters') || 8);
const start = opt('start') ? JSON.parse(fs.readFileSync(opt('start'), 'utf8')) : {};
const e = D.createEngine({ ttBits: 8, weights: start });
const VAL = { '.': 0, b: 1, B: 2, r: -1, R: -2 };
// carrega
let lines = [];
for (const f of files) lines = lines.concat(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean));
// validação = últimos 10% do arquivo (partidas diferentes do treino); treino embaralhado
let seed = 5; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
{ const nv = Math.floor(lines.length * 0.1), tr = lines.slice(0, lines.length - nv), va = lines.slice(lines.length - nv);
  for (let i = tr.length - 1; i > 0; i--) { const j = rnd(i + 1); [tr[i], tr[j]] = [tr[j], tr[i]]; }
  lines = tr.concat(va); }
const N = lines.length;
const boards = new Int8Array(N * 64), sides = new Int8Array(N), kcs = new Int8Array(N), res = new Float64Array(N);
lines.forEach((l, i) => {
  const [bs, sd, kc, r] = l.split(' ');
  for (let k = 0; k < 32; k++) boards[i * 64 + D.DARK[k]] = VAL[bs[k]];
  sides[i] = +sd; kcs[i] = +kc; res[i] = +r;
});
const NV = Math.floor(N * 0.1), NT = N - NV;
console.log(`posições: ${N} (treino ${NT}, validação ${NV})`);
const evals = new Float64Array(N);
function evalAll(from, to) {
  for (let i = from; i < to; i++) {
    e.setPosition(boards.subarray(i * 64, i * 64 + 64), sides[i], kcs[i], null, 0);
    const v = e.evaluate(); evals[i] = sides[i] > 0 ? v : -v;
  }
}
function err(K, from, to) {
  let s = 0;
  for (let i = from; i < to; i++) { const p = 1 / (1 + Math.pow(10, -K * evals[i] / 400)); s += (res[i] - p) ** 2; }
  return s / (to - from);
}
// parâmetros
const W = e.weights;
if (!W.pmo) { // começa das tabelas padrão
  const def = []; const adv = [W.adv0, W.adv1, W.adv2, W.adv3, W.adv4, W.adv5, W.adv6, 0];
  for (let i = 0; i < 32; i++) { const sq = D.DARK[i], r = sq >> 3, c = sq & 7; let v = adv[r]; if (r >= 2 && r <= 5 && c >= 2 && c <= 5) v += W.center; if (c === 0 || c === 7) v += W.edge; if (r === 0) v += W.back; def.push(v); }
  e.setWeights({ pmo: def.slice(), pme: def.slice() });
}
const params = [];
for (const a of (opt('arrays') || 'pmo,pme').split(',').filter(x => x && x !== 'none')) {
  if (!W[a]) e.setWeights({ [a]: new Array(32).fill(0) });
  const n = a === 'pk' ? 32 : 28; for (let i = 0; i < n; i++) params.push([a, i]);
}
for (const k of (opt('params') || 'conn,kingVal,kingMob,kingTrap,kingDiag,kingCenter,trade,kcBonus,soleKing').split(',')) params.push([k]);
const get = p => p.length === 2 ? W[p[0]][p[1]] : W[p[0]];
const set = (p, v) => { if (p.length === 2) { const a = W[p[0]].slice(); a[p[1]] = v; e.setWeights({ [p[0]]: a }); } else e.setWeights({ [p[0]]: v }); };
evalAll(0, N);
let K = 1, bestK = 1, be = 1e9;
for (let k = 0.2; k <= 16; k += 0.05) { const x = err(k, 0, NT); if (x < be) { be = x; bestK = k; } }
K = bestK;
console.log(`K=${K.toFixed(2)} erro treino ${be.toFixed(6)} validação ${err(K, NT, N).toFixed(6)}`);
let cur = be;
const steps = [8, 4, 2, 1];
for (let it = 0; it < iters; it++) {
  const step = steps[Math.min(it >> 1, steps.length - 1)];
  let improved = 0;
  for (const p of params) {
    const v0 = get(p);
    for (const dv of [step, -step]) {
      set(p, v0 + dv); evalAll(0, NT);
      const x = err(K, 0, NT);
      if (x < cur - 1e-9) { cur = x; improved++; break; }
      set(p, v0);
    }
  }
  evalAll(0, N);
  console.log(`iter ${it} passo ${step}: melhorou ${improved}, treino ${cur.toFixed(6)}, validação ${err(K, NT, N).toFixed(6)}`);
  const out = {}; for (const p of params) out[p[0]] = W[p[0]];
  fs.writeFileSync(outF, JSON.stringify(out));
  if (!improved && step === 1) break;
}
