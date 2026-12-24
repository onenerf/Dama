// Torneio pareado (cores trocadas) entre duas versões do motor em WebAssembly.
// ambiente: NETA/NETB = redes (padrão motor/rede.bin); MEMA/MEMB = memória de fábrica (json); INICIO=1 joga da posição inicial com os 2 primeiros lances variados
// uso: node tests/match_ver.js <A.wasm> <B.wasm> <jogos> <ms A> <ms B> [parâmetros de A, ex. 20=4,21=40] [saida.jsonl]
// parâmetros 20/21 = "pode jogar": níveis estáveis e mínimo de nós (em milhares)
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path'), D = require('../engine.js');
const [, , fA, fB, nG = '100', msA = '50', msB0, parA = '', outF] = process.argv, msB = +(msB0 || msA), thr = 4;
if (!isMainThread) {
  const W = require('../src/wasm.js'), wd = workerData;
  const rn = v => new Uint8Array(fs.readFileSync(process.env[v] || path.join(__dirname, '../motor/rede.bin'))), par = {}; wd.parA.split(',').filter(Boolean).forEach(x => { const [k, v] = x.split('='); par[k] = +v; });
  const A = W.createWasmEngine(D, new Uint8Array(fs.readFileSync(wd.fA)), rn('NETA'), { ttBits: 16, par }), B = W.createWasmEngine(D, new Uint8Array(fs.readFileSync(wd.fB)), rn('NETB'), { ttBits: 16 }), H = D.createEngine({ ttBits: 6 });
  { const f = path.join(__dirname, '../motor/finais.bin'); for (const [e, v] of [[A, 'TBA'], [B, 'TBB']]) if (process.env[v] !== '0' && fs.existsSync(f)) e.tbLoad(new Uint8Array(fs.readFileSync(f))); } // TBA=0/TBB=0 desliga a tabela de finais
  if (process.env.MEMA) A.learnLoad(JSON.parse(fs.readFileSync(process.env.MEMA))); if (process.env.MEMB) B.learnLoad(JSON.parse(fs.readFileSync(process.env.MEMB)));
  parentPort.on('message', t => {
    if (t === 'end') process.exit(0);
    A.clearTT(); B.clearTT(); const g = D.createGame(H); for (const m of t.op) g.play(m);
    const log = t.op.map(D.moveStr); let st, dA = 0, dB = 0, nA = 0, nB = 0, tA = 0, tB = 0;
    for (;;) {
      const s = g.snapshot(); H.setPosition(s.board, s.side, s.kc, s.hist, s.ply); st = H.status(); if (st.over) break;
      const a = (s.side === 1) === t.aBlack, e = a ? A : B; e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
      const i = e.think({ timeMs: a ? wd.msA : wd.msB }); if (i.nMoves > 1) { if (a) { dA += i.depth; nA++; tA += i.timeMs; } else { dB += i.depth; nB++; tB += i.timeMs; } }
      H.setPosition(s.board, s.side, s.kc, s.hist, s.ply); if (!g.play(i.best)) throw new Error('lance ilegal ' + D.moveStr(i.best)); log.push(D.moveStr(i.best));
    }
    parentPort.postMessage({ i: t.i, r: st.winner === 0 ? 0.5 : (st.winner === 1) === t.aBlack ? 1 : 0, reason: st.reason, log, dA: dA / nA, dB: dB / nB, tA: tA / nA, tB: tB / nB });
  });
} else {
  const inicio = () => { const H = D.createEngine({ ttBits: 4 }), g = D.createGame(H), o = []; g.reset(1); for (const a of H.legalMoves()) { g.play(a); for (const b of H.legalMoves()) o.push([a, b]); g.undo(); } return o; };
  const ops = process.env.INICIO ? inicio() : JSON.parse(fs.readFileSync(path.join(__dirname, 'openings.json'), 'utf8')), N = +nG, res = []; let next = 0, done = 0; const t0 = Date.now(), out = outF ? fs.createWriteStream(outF) : null;
  for (let k = 0; k < +thr; k++) {
    const w = new Worker(__filename, { workerData: { fA, fB, parA, msA: +msA, msB }, argv: process.argv.slice(2) });
    const feed = () => { if (next < N) { const i = next++; w.postMessage({ i, op: ops[((i >> 1) * 7 + 3) % ops.length], aBlack: !(i & 1) }); } else w.postMessage('end'); };
    w.on('message', r => {
      res[r.i] = r; if (out) out.write(JSON.stringify({ jogo: r.i, aDePretas: !(r.i & 1), resultadoA: r.r, motivo: r.reason, lances: r.log }) + '\n');
      if (++done === N) {
        let W = 0, L = 0, Dr = 0, s1 = 0, s2 = 0, a = 0, b = 0, ta = 0, tb = 0; const P = N >> 1; res.forEach(x => { if (x.r === 1) W++; else if (x.r === 0) L++; else Dr++; a += x.dA || 0; b += x.dB || 0; ta += x.tA || 0; tb += x.tB || 0; });
        for (let i = 0; i < P; i++) { const p = (res[2 * i].r + res[2 * i + 1].r) / 2; s1 += p; s2 += p * p; } const m = s1 / P, sd = Math.sqrt((s2 / P - m * m) / P), E = p => p <= 0 ? -Infinity : p >= 1 ? Infinity : Math.round(-400 * Math.log10(1 / p - 1));
        console.log(`A x B (até ${msA}/${msB} ms): +${W} =${Dr} -${L}  ${(m * 100).toFixed(1)}%  Elo ${E(m)} [${E(m - 1.96 * sd)} ${E(m + 1.96 * sd)}]  prof ${(a / N).toFixed(1)}/${(b / N).toFixed(1)}  tempo real ${(ta / N).toFixed(0)}/${(tb / N).toFixed(0)} ms  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
      }
      feed();
    });
    feed();
  }
}
