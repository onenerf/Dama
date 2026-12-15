// Custo da busca em fatias (como no Worker): profundidade alcançada em T ms, contínua vs fatias.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const D = require('../engine.js');
const ops = require('./openings.json');
if (!isMainThread) {
  const { slice, pvTT, T, idx } = workerData;
  const e = D.createEngine({ ttBits: 22, pvTT });
  const out = [];
  for (const k of idx) {
    const g = D.createGame(e); ops[k].forEach(m => g.play(m)); e.clearTT();
    const s = g.snapshot(); e.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
    e.startSearch({ timeMs: T }); while (!e.stepSearch(slice)) {}
    const i = e.info(); out.push({ depth: i.depth, nodes: i.nodes });
  }
  parentPort.postMessage(out);
} else {
  const T = +(process.argv[2] || 15000), idx = [0, 1, 2, 3, 4, 5];
  const cfgs = [{ slice: 0, pvTT: false }, { slice: 120, pvTT: false }, { slice: 120, pvTT: true }, { slice: 0, pvTT: true }];
  Promise.all(cfgs.map(c => new Promise(r => new Worker(__filename, { workerData: Object.assign({ T, idx }, c) }).on('message', r)))).then(res => {
    res.forEach((o, i) => console.log(JSON.stringify(cfgs[i]), 'prof média', (o.reduce((a, x) => a + x.depth, 0) / o.length).toFixed(2), 'prof', o.map(x => x.depth).join(','), 'nós/s', Math.round(o.reduce((a, x) => a + x.nodes, 0) / o.length / T * 1000)));
  });
}
