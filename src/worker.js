// Lógica do Web Worker: busca em fatias para poder ser interrompida/trocada a qualquer momento.
function workerMain(port, D, slice) {
  var eng = null, job = null, ttBits = 22;
  port.onmessage = function (ev) {
    var m = ev.data;
    if (m.cmd === 'init') { ttBits = m.ttBits || 22; if (!eng) eng = D.createEngine({ ttBits: ttBits }); return; }
    if (!eng) eng = D.createEngine({ ttBits: ttBits });
    if (m.cmd === 'stop') { job = null; return; }
    if (m.cmd === 'go') {
      eng.setPosition(m.board, m.side, m.kc, m.hist, m.ply);
      eng.startSearch({ timeMs: m.timeMs || 0, maxDepth: m.maxDepth || 99, split: m.split });
      job = { id: m.id, ponder: !!m.ponder, lastKey: -1, lastDepth: -1 };
      loop(job);
    }
  };
  function loop(j) {
    setTimeout(function () {
      if (job !== j) return;
      var done = eng.stepSearch(slice);
      var inf = eng.info();
      if (!j.ponder && (inf.depth !== j.lastDepth || inf.bestKey !== j.lastKey)) {
        j.lastDepth = inf.depth; j.lastKey = inf.bestKey;
        port.postMessage({ id: j.id, type: 'info', info: inf });
      }
      if (done) { if (!j.ponder) port.postMessage({ id: j.id, type: 'done', info: inf }); job = null; }
      else loop(j);
    }, 0);
  }
}
