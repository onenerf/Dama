// Torneio pareado: cada abertura jogada 2x com cores trocadas. Paralelo com worker_threads.
// uso: node tests/match.js <cfgA.json|nome> <cfgB.json|nome> <jogos> <ms/lance> [threads] [tag]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path');
const D = require('../engine.js');

const PRESETS = require('./presets.js');
function loadCfg(x) { if (PRESETS[x]) return Object.assign({ name: x }, PRESETS[x]); return JSON.parse(fs.readFileSync(x, 'utf8')); }

function playGame(eA, eB, cfgA, cfgB, opening, aIsBlack, ms) {
  const host = eA;
  const game = D.createGame(host);
  for (const m of opening) game.play(m);
  const log = opening.map(D.moveStr);
  let st;
  while (true) {
    const snap = game.snapshot();
    host.setPosition(snap.board, snap.side, snap.kc, snap.hist, snap.ply);
    st = host.status();
    if (st.over) break;
    const aToMove = (snap.side === 1) === aIsBlack;
    const eng = aToMove ? eA : eB, cfg = aToMove ? cfgA : cfgB;
    // ponderação: o motor que NÃO está a jogar pensa na posição do adversário (só enche a TT)
    const other = aToMove ? eB : eA, ocfg = aToMove ? cfgB : cfgA;
    if (ocfg.ponder) { other.setPosition(snap.board, snap.side, snap.kc, snap.hist, snap.ply); other.think({ timeMs: cfg.timeMs || ms }); }
    eng.setPosition(snap.board, snap.side, snap.kc, snap.hist, snap.ply);
    const r = eng.think({ timeMs: cfg.timeMs || ms, maxDepth: cfg.maxDepth, nodes: cfg.nodes });
    host.setPosition(snap.board, snap.side, snap.kc, snap.hist, snap.ply);
    if (!game.play(r.best)) throw new Error('lance ilegal do motor');
    log.push(D.moveStr(r.best));
  }
  // resultado do ponto de vista de A
  const aSide = aIsBlack ? 1 : -1;
  const res = st.winner === 0 ? 0.5 : (st.winner === aSide ? 1 : 0);
  return { res, reason: st.reason, pts: st.pts, plies: log.length, moves: log, aBlack: aIsBlack };
}

if (!isMainThread) {
  const { cfgA, cfgB, ms, ttBits } = workerData;
  const eA = D.createEngine({ ttBits, weights: cfgA.weights, lmr: cfgA.lmr, threatExt: cfgA.threatExt, lmrI: cfgA.lmrI, lmr2I: cfgA.lmr2I, lmr2D: cfgA.lmr2D });
  const eB = D.createEngine({ ttBits, weights: cfgB.weights, lmr: cfgB.lmr, threatExt: cfgB.threatExt, lmrI: cfgB.lmrI, lmr2I: cfgB.lmr2I, lmr2D: cfgB.lmr2D });
  parentPort.on('message', t => {
    if (t === 'end') process.exit(0);
    eA.clearTT(); eB.clearTT();
    const r = playGame(eA, eB, cfgA, cfgB, t.opening, t.aBlack, ms);
    r.idx = t.idx; r.op = t.opIdx;
    parentPort.postMessage(r);
  });
} else {
  const [, , a, bName, nGames = '100', ms = '50', thr = '4', tag = ''] = process.argv;
  const cfgA = loadCfg(a), cfgB = loadCfg(bName);
  const openings = JSON.parse(fs.readFileSync(path.join(__dirname, 'openings.json'), 'utf8'));
  const N = +nGames, tasks = [];
  for (let i = 0; i < N; i++) { const op = (i >> 1) % openings.length; tasks.push({ idx: i, opIdx: op, opening: openings[op], aBlack: (i & 1) === 0 }); }
  const logFile = path.join(__dirname, '..', 'logs', `${cfgA.name}_vs_${cfgB.name}${tag ? '_' + tag : ''}.jsonl`);
  const out = fs.createWriteStream(logFile);
  let w = 0, d = 0, l = 0, done = 0, next = 0;
  const reasons = {}, results = [];
  const t0 = Date.now();
  const workers = [];
  for (let k = 0; k < +thr; k++) {
    const wk = new Worker(__filename, { workerData: { cfgA, cfgB, ms: +ms, ttBits: 20 } });
    workers.push(wk);
    const feed = () => { if (next < tasks.length) wk.postMessage(tasks[next++]); else wk.postMessage('end'); };
    wk.on('message', r => {
      results[r.idx] = r;
      if (r.res === 1) w++; else if (r.res === 0) l++; else d++;
      const key = (r.res === 1 ? 'A vence' : r.res === 0 ? 'B vence' : 'empate') + ' / ' + r.reason;
      reasons[key] = (reasons[key] || 0) + 1;
      out.write(JSON.stringify({ game: r.idx, opening: r.op, A: cfgA.name, B: cfgB.name, A_pretas: r.aBlack, resultadoA: r.res, motivo: r.reason, pontos: r.pts, lances: r.moves }) + '\n');
      done++;
      if (done % 20 === 0) process.stderr.write(`  ${done}/${N}  +${w} =${d} -${l}\n`);
      if (done === N) finish();
      feed();
    });
    feed();
  }
  function finish() {
    out.end();
    const score = (w + d / 2) / N;
    // erro padrão por pares
    let pairs = [];
    for (let i = 0; i + 1 < N; i += 2) pairs.push(results[i].res + results[i + 1].res);
    const mean = pairs.reduce((x, y) => x + y, 0) / pairs.length / 2;
    const v = pairs.reduce((x, y) => x + (y / 2 - mean) ** 2, 0) / (pairs.length - 1);
    const se = Math.sqrt(v / pairs.length);
    const elo = s => -400 * Math.log10(1 / Math.min(Math.max(s, 1e-3), 1 - 1e-3) - 1);
    const summary = { A: cfgA.name, B: cfgB.name, jogos: N, msPorLance: +ms, A_vitorias: w, empates: d, A_derrotas: l, score: +score.toFixed(4),
      elo: Math.round(elo(score)), elo95: [Math.round(elo(score - 1.96 * se)), Math.round(elo(score + 1.96 * se))], motivos: reasons, segundos: Math.round((Date.now() - t0) / 1000) };
    console.log(JSON.stringify(summary));
    fs.appendFileSync(path.join(__dirname, '..', 'logs', 'summary.jsonl'), JSON.stringify(summary) + '\n');
    process.exit(0);
  }
}
