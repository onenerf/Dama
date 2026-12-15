// Gera posições calmas de auto-jogo com o resultado da partida (para ajuste Texel)
// uso: node tests/selfplay_data.js <jogos> <nós/lance> <threads> <saida> [pesos.json]
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const D = require('../engine.js');
const CH = { 0: '.', 1: 'b', 2: 'B', '-1': 'r', '-2': 'R' };
if (!isMainThread) {
  const { nodes, seed0, weights } = workerData;
  const e = D.createEngine({ ttBits: 20, weights });
  const q = D.createEngine({ ttBits: 8 });
  let seed = seed0; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
  parentPort.on('message', k => {
    if (k === 'end') process.exit(0);
    e.clearTT();
    const g = D.createGame(e);
    const nOpen = 4 + rnd(6);
    const pos = [];
    let st;
    for (let ply = 0; ; ply++) {
      const s = g.snapshot();
      e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
      st = e.status(); if (st.over) break;
      let m;
      if (ply < nOpen) { const lm = e.legalMoves(); m = lm[rnd(lm.length)]; }
      else {
        const lm = e.legalMoves();
        if (lm[0].caps.length === 0) { // posição calma para o lado a jogar; confere o adversário
          q.setPosition(s.board, -s.side, 0, null, 0);
          const opp = q.legalMoves();
          if (!(opp.length && opp[0].caps.length)) pos.push(D.DARK.map(x => CH[s.board[x]]).join('') + ' ' + s.side + ' ' + s.kc);
        }
        e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
        m = e.think({ nodes }).best;
        e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
      }
      g.play(m);
    }
    const res = st.winner === 1 ? 1 : st.winner === -1 ? 0 : 0.5;
    parentPort.postMessage(pos.map(p => p + ' ' + res).join('\n'));
  });
} else {
  const [, , nG = '100', nodes = '30000', thr = '4', outF = 'data.txt', wf] = process.argv;
  const weights = wf ? JSON.parse(fs.readFileSync(wf, 'utf8')) : undefined;
  const out = fs.createWriteStream(outF);
  let done = 0, sent = 0; const N = +nG;
  for (let t = 0; t < +thr; t++) {
    const w = new Worker(__filename, { workerData: { nodes: +nodes, seed0: 1000 + t * 7919 + Date.now() % 1000, weights } });
    const feed = () => { if (sent < N) w.postMessage(sent++); else w.postMessage('end'); };
    w.on('message', txt => { if (txt) out.write(txt + '\n'); done++; if (done % 100 === 0) process.stderr.write(done + '\n'); if (done === N) { out.end(); console.log('ok', N); } feed(); });
    feed();
  }
}
