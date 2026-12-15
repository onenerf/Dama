// Multi-núcleo sem memória compartilhada: N workers com raiz dividida e TT separadas (A) contra 1 worker (B).
// Partidas uma de cada vez (A usa N threads só no seu lance). uso: node tests/smp.js <N> <jogos> <ms>
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path');
const D = require('../engine.js');
if (!isMainThread) {
  const e = D.createEngine({ ttBits: 20 });
  parentPort.on('message', m => {
    if (m.cmd === 'clear') { e.clearTT(); parentPort.postMessage({}); return; }
    e.setPosition(m.board, m.side, m.kc, m.hist, m.ply);
    const r = e.think({ timeMs: m.timeMs, split: m.split });
    parentPort.postMessage({ depth: r.depth, score: r.score, best: r.best, nodes: r.nodes });
  });
} else {
  const [, , nW = '3', nG = '100', ms = '60'] = process.argv;
  const NW = +nW, N = +nG, T = +ms;
  const workers = Array.from({ length: NW }, () => new Worker(__filename));
  const ask = (w, m) => new Promise(r => { w.once('message', r); w.postMessage(m); });
  const eB = D.createEngine({ ttBits: 20 });
  const openings = JSON.parse(fs.readFileSync(path.join(__dirname, 'openings.json'), 'utf8'));
  const log = fs.createWriteStream(path.join(__dirname, '..', 'logs', `smp${NW}_vs_1.jsonl`));
  (async () => {
    let w = 0, d = 0, l = 0, depA = 0, depB = 0, cA = 0, cB = 0;
    for (let gi = 0; gi < N; gi++) {
      const aBlack = (gi & 1) === 0, op = openings[(gi >> 1) % openings.length];
      eB.clearTT(); await Promise.all(workers.map(x => ask(x, { cmd: 'clear' })));
      const host = D.createEngine({ ttBits: 8 }); const g = D.createGame(host); op.forEach(m => g.play(m));
      const moves = op.map(D.moveStr); let st;
      while (true) {
        const s = g.snapshot(); host.setPosition(s.board, s.side, s.kc, s.hist, s.ply); st = host.status(); if (st.over) break;
        let best;
        if ((s.side === 1) === aBlack) {
          const rs = await Promise.all(workers.map((x, k) => ask(x, Object.assign({ timeMs: T, split: { k, n: NW } }, s))));
          let bi = -1;
          rs.forEach((r, i) => { if (r.best && (bi < 0 || r.score > rs[bi].score)) bi = i; });
          best = rs[bi].best; depA += Math.min(...rs.filter(r => r.best).map(r => r.depth)); cA++;
        } else {
          eB.setPosition(s.board, s.side, s.kc, s.hist, s.ply); const r = eB.think({ timeMs: T }); best = r.best; depB += r.depth; cB++;
        }
        host.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
        if (!g.play(best)) throw new Error('ilegal'); moves.push(D.moveStr(best));
      }
      const aSide = aBlack ? 1 : -1, res = st.winner === 0 ? 0.5 : st.winner === aSide ? 1 : 0;
      if (res === 1) w++; else if (res === 0) l++; else d++;
      log.write(JSON.stringify({ game: gi, A: `${NW}workers`, A_pretas: aBlack, resultadoA: res, motivo: st.reason, lances: moves }) + '\n');
      if ((gi + 1) % 20 === 0) process.stderr.write(`  ${gi + 1}/${N} +${w} =${d} -${l}\n`);
    }
    const sc = (w + d / 2) / N, elo = Math.round(-400 * Math.log10(1 / Math.min(Math.max(sc, 1e-3), 1 - 1e-3) - 1));
    const sum = { A: `${NW} workers raiz dividida`, B: '1 worker', jogos: N, msPorLance: T, A_vitorias: w, empates: d, A_derrotas: l, score: +sc.toFixed(4), elo, profMediaA_min: +(depA / cA).toFixed(2), profMediaB: +(depB / cB).toFixed(2) };
    console.log(JSON.stringify(sum));
    fs.appendFileSync(path.join(__dirname, '..', 'logs', 'summary.jsonl'), JSON.stringify(sum) + '\n');
    process.exit(0);
  })();
}
