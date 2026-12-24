// Gera tests/openings_inicio.json: aberturas de 4 lances a partir da posição inicial (pretas começam), sem repetir posição e só as equilibradas.
// uso: node tests/make_openings_inicio.js [quantas] [nós por posição] [nota máxima]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads'); const fs = require('fs'), path = require('path'), D = require('../engine.js');
const N = +(process.argv[2] || 500), NODES = +(process.argv[3] || 300000), MAX = +(process.argv[4] || 30), rd = f => new Uint8Array(fs.readFileSync(path.join(__dirname, '..', f)));
if (!isMainThread) { const E = require('../src/wasm.js').createWasmEngine(D, rd('motor/dama.wasm'), rd('motor/rede.bin'), { ttBits: 15 }); E.tbLoad(rd('motor/finais.bin'));
  parentPort.on('message', s => { E.clearTT(); E.setPosition(s.board, s.side, s.kc, s.hist, s.ply); let n = E.legalMoves().length, r = n > 1 ? E.think({ nodes: NODES }).score : 9999; parentPort.postMessage([s.i, r]); });
} else {
  const H = D.createEngine({ ttBits: 4 }), g = D.createGame(H), seen = new Set(), c = []; g.reset(1);
  (function rec(d, o) { if (d === 4) { const s = g.snapshot(), k = s.board.join(); if (!seen.has(k)) { seen.add(k); s.i = c.length; c.push({ o: o.slice(), s }); } return; } for (const m of H.legalMoves()) { g.play(m); o.push(m); rec(d + 1, o); o.pop(); g.undo(); } })(0, []);
  let seed = 11; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; }; const ord = c.map((_, i) => i); for (let i = ord.length - 1; i > 0; i--) { const j = rnd(i + 1); [ord[i], ord[j]] = [ord[j], ord[i]]; }
  let nx = 0, busy = 0; const ok = []; console.log(c.length, 'posições de 4 lances');
  for (let k = 0; k < 4; k++) { const w = new Worker(__filename, { argv: process.argv.slice(2) }); const feed = () => { if (nx < ord.length && ok.length < N) { busy++; w.postMessage(c[ord[nx++]].s); } else { w.terminate(); if (!busy) end(); } }; w.on('message', ([i, r]) => { busy--; if (Math.abs(r) <= MAX) ok.push(i); feed(); }); feed(); }
  let fim = false; function end() { if (fim) return; fim = true; ok.sort((a, b) => ord.indexOf(a) - ord.indexOf(b)); fs.writeFileSync(path.join(__dirname, 'openings_inicio.json'), JSON.stringify(ok.slice(0, N).map(i => c[i].o))); console.log(nx, 'analisadas,', ok.length, 'equilibradas; primeiros lances diferentes:', new Set(ok.map(i => D.moveStr(c[i].o[0]) + D.moveStr(c[i].o[1]))).size); }
}
