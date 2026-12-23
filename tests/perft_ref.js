// Gerador de lances de referência, independente do motor (simples e lento), para conferir o perft
// com a lei da maioria. Uso: node tests/perft_ref.js [profundidade]
const D = require('../engine.js');
const DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const at = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1;
function gen(b, side) {
  const caps = [], quiet = [];
  const add = (from, to, set, promo) => { const k = from + ':' + to + ':' + [...set].sort((x, y) => x - y).join(',') + ':' + promo;
    if (!caps.some(m => m.k === k)) caps.push({ k, from, to, caps: [...set], promo }); };
  function kingSeq(from, sq, set, promo) { // dama: devolve true se capturou algo a partir de sq
    let any = false;
    for (const [dr, dc] of DIRS) {
      let r = (sq >> 3) + dr, c = (sq & 7) + dc;
      while (at(r, c) >= 0 && b[at(r, c)] === 0) { r += dr; c += dc; }
      const e = at(r, c); if (e < 0 || b[e] * side >= 0 || set.has(e)) continue;
      const lands = []; r += dr; c += dc;
      while (at(r, c) >= 0 && b[at(r, c)] === 0) { lands.push(at(r, c)); r += dr; c += dc; }
      if (!lands.length) continue;
      any = true; set.add(e);
      const cont = lands.filter(t => canKing(t, set));
      if (cont.length) for (const t of cont) kingSeq(from, t, set, promo); else for (const t of lands) add(from, t, set, promo);
      set.delete(e);
    }
    return any;
  }
  function canKing(sq, set) {
    for (const [dr, dc] of DIRS) {
      let r = (sq >> 3) + dr, c = (sq & 7) + dc;
      while (at(r, c) >= 0 && b[at(r, c)] === 0) { r += dr; c += dc; }
      const e = at(r, c); if (e < 0 || b[e] * side >= 0 || set.has(e)) continue;
      const t = at(r + dr, c + dc); if (t >= 0 && b[t] === 0) return true;
    }
    return false;
  }
  function manSeq(from, sq, set) {
    let any = false;
    for (const [dr, dc] of DIRS) {
      const e = at((sq >> 3) + dr, (sq & 7) + dc), t = at((sq >> 3) + 2 * dr, (sq & 7) + 2 * dc);
      if (e < 0 || t < 0 || b[e] * side >= 0 || set.has(e) || b[t] !== 0) continue;
      any = true; set.add(e);
      if ((t >> 3) === (side > 0 ? 7 : 0)) { add(from, t, set, 1); if (canKing(t, set)) kingSeq(from, t, set, 1); }
      else if (!manSeq(from, t, set)) add(from, t, set, 0);
      set.delete(e);
    }
    return any;
  }
  for (let q = 0; q < 64; q++) {
    const p = b[q]; if (p * side <= 0) continue;
    b[q] = 0; if (Math.abs(p) === 1) manSeq(q, q, new Set()); else kingSeq(q, q, new Set(), 0); b[q] = p;
  }
  if (caps.length) { const mx = Math.max(...caps.map(m => m.caps.length)); return caps.filter(m => m.caps.length === mx); }
  for (let q = 0; q < 64; q++) {
    const p = b[q]; if (p * side <= 0) continue;
    for (const [dr, dc] of DIRS) {
      if (Math.abs(p) === 1) { if (dr !== side) continue; const t = at((q >> 3) + dr, (q & 7) + dc); if (t >= 0 && b[t] === 0) quiet.push({ from: q, to: t, caps: [], promo: (t >> 3) === (side > 0 ? 7 : 0) ? 1 : 0 }); }
      else { let r = (q >> 3) + dr, c = (q & 7) + dc; while (at(r, c) >= 0 && b[at(r, c)] === 0) { quiet.push({ from: q, to: at(r, c), caps: [], promo: 0 }); r += dr; c += dc; } }
    }
  }
  return quiet;
}
function perft(b, side, d) {
  const ms = gen(b, side); if (d === 1) return ms.length; let n = 0;
  for (const m of ms) {
    const nb = b.slice(), p = nb[m.from]; nb[m.from] = 0; for (const c of m.caps) nb[c] = 0; nb[m.to] = m.promo ? 2 * side : p;
    n += perft(nb, -side, d - 1);
  }
  return n;
}
const DEP = +(process.argv[2] || 7), e = D.createEngine({ ttBits: 10 });
let bad = 0;
const b0 = Array.from(D.initialBoard());
for (let d = 1; d <= DEP; d++) { e.setPosition(D.initialBoard(), 1, 0, null, 0); const a = perft(b0, 1, d), m = e.perft(d); if (a !== m) bad++; console.log(`perft ${d}: referência ${a} motor ${m} ${a === m ? 'OK' : 'DIFERENTE'}`); }
// posições aleatórias com damas: compara o número de lances
let seed = 99; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
let cnt = 0;
for (let t = 0; t < 3000; t++) {
  const b = new Array(64).fill(0), free = D.DARK.slice(), np = 3 + rnd(14);
  for (let i = 0; i < np; i++) { const q = free.splice(rnd(free.length), 1)[0], r = q >> 3; let v = [1, -1, 2, -2][rnd(4)]; if ((v === 1 && r === 7) || (v === -1 && r === 0)) v *= 2; b[q] = v; }
  for (const side of [1, -1]) {
    e.setPosition(Int8Array.from(b), side, 0, null, 0);
    const a = gen(b.slice(), side).length, m = e.legalMoves().length;
    const a2 = perft(b.slice(), side, 3); const m2 = e.perft(3); cnt++;
    if (a !== m || a2 !== m2) { bad++; if (bad < 5) console.log('diferença', JSON.stringify(b), side, a, m, a2, m2); }
  }
}
console.log(`${cnt} posições aleatórias (lances e perft 3): ${bad} diferenças`);
process.exit(bad ? 1 : 0);
