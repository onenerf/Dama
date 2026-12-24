// Com um livro profundo na memória, a correção depois da derrota (fix) continua funcionando?
// uso: node tests/learn_fix.js <0|1> — A carrega a memória de fábrica e joga 3 ciclos a partir da posição inicial (2 lances variados)
// Baseado em learn_test.js: A (com memória) joga as MESMAS aberturas 3 ciclos contra B fixo.
// Buscas por nós (determinísticas): sem aprendizado, cada ciclo repetiria exatamente o anterior.
// Após cada partida, A analisa a partida de trás para frente e guarda as posições na memória.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const D = require('../engine.js');
const FIX = +(process.argv[2] || 1), SEED = JSON.parse(fs.readFileSync(__dirname + '/../data/memory_seed.json'));
const ops = (() => { const H = D.createEngine({ ttBits: 4 }), g = D.createGame(H), o = []; g.reset(1); for (const a of H.legalMoves()) { g.play(a); for (const b of H.legalMoves()) o.push([a, b]); g.undo(); } return o.filter((_, i) => i % 2 === 0); })();
const W = require('../src/wasm.js'), rd = f => new Uint8Array(fs.readFileSync(__dirname + '/../motor/' + f));
const NODES = 20000, LEARN_NODES = 80000, CYCLES = 3;
function play(eA, eB, op, aBlack) {
  const host = D.createEngine({ ttBits: 8, learn: false }); const g = D.createGame(host); op.forEach(m => g.play(m));
  eA.clearTT(); eB.clearTT();
  const snaps = []; let st;
  for (;;) {
    const s = g.snapshot(); host.setPosition(s.board, s.side, s.kc, s.hist, s.ply); st = host.status(); if (st.over) break;
    snaps.push(s);
    const e = (s.side === 1) === aBlack ? eA : eB;
    e.setPosition(s.board, s.side, s.kc, s.hist, s.ply); const r = e.think({ nodes: NODES });
    host.setPosition(s.board, s.side, s.kc, s.hist, s.ply); g.play(r.best);
  }
  const aSide = aBlack ? 1 : -1;
  return { res: st.winner === 0 ? 0.5 : st.winner === aSide ? 1 : 0, snaps };
}
function learn(e, snaps) {
  for (let i = snaps.length - 1; i >= 0; i--) {
    const s = snaps[i]; e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
    if (e.legalMoves().length < 2) continue;
    e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
    const r = e.think({ nodes: LEARN_NODES });
    if (r.best && r.depth >= 6) { const k = e.learnKey(); e.learnAdd(k[0], k[1], r.score, r.depth, r.bestKey, FIX); }
  }
}
if (!isMainThread) {
  const mk = () => W.createWasmEngine(D, rd('dama.wasm'), rd('rede.bin'), { ttBits: 15 }), eA = mk(), eB = mk(); eA.learnLoad(SEED); let nMem = 0; const add0 = eA.learnAdd; eA.learnAdd = (...a) => { nMem++; add0(...a); };
  const cyc = [];
  for (let c = 0; c < CYCLES; c++) {
    let sc = 0, n = 0;
    for (const k of workerData.ops) for (const aBlack of [true, false]) {
      const r = play(eA, eB, ops[k], aBlack); sc += r.res; n++;
      if (r.res < 1) learn(eA, r.snaps); // aprende com derrotas e empates
    }
    cyc.push({ sc, n, mem: nMem });
  }
  parentPort.postMessage(cyc);
} else {
  const N = Math.min(40, ops.length), T = 4, all = Array.from({ length: N }, (_, i) => i);
  Promise.all(Array.from({ length: T }, (_, t) => new Promise(r => new Worker(__filename, { argv: process.argv.slice(2), workerData: { ops: all.filter(i => i % T === t) } }).on('message', r)))).then(rs => {
    for (let c = 0; c < CYCLES; c++) {
      const sc = rs.reduce((a, r) => a + r[c].sc, 0), n = rs.reduce((a, r) => a + r[c].n, 0), mem = rs.reduce((a, r) => a + r[c].mem, 0);
      console.log(`fix=${FIX} ciclo ${c + 1}: A fez ${sc}/${n} pontos (${(100 * sc / n).toFixed(1)}%), ${mem} posições gravadas`);
    }
  });
}
