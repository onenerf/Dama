// Lógica do Web Worker: busca em fatias (pode ser interrompida/trocada a qualquer momento),
// memória de aprendizado e análise pós-partida.
function workerMain(port, D, slice) {
  var eng = null, job = null, ttBits = 22, shared = null, netBytes = null, waiting = null;
  var kind = 'js';
  function ensure() {
    if (eng) return;
    try { // motor principal: WebAssembly + rede neural; se o aparelho não aceitar, usa o motor em JS
      var G = typeof self !== 'undefined' ? self : globalThis;
      if (shared && G.DamaWasm) { eng = G.DamaWasm.createWasmEngine(D, G.DamaWasm.b64(G.DAMA_BIN.mt), null, { shared: shared }); kind = 'wasm'; return; }
      if (G.DamaWasm && G.DAMA_BIN && !G.DAMA_FORCE_JS && netBytes) {
        var mk = function (bin) { eng = G.DamaWasm.createWasmEngine(D, G.DamaWasm.b64(bin), netBytes, { ttBits: ttBits - 2 }); kind = 'wasm'; };
        try { if (G.DAMA_NO_RELAXED) throw 0; mk(G.DAMA_BIN.wasm); } catch (e) { mk(G.DAMA_BIN.sd); } // navegador antigo: versão compatível, mesmos resultados
      }
    } catch (e) { eng = null; kind = 'js'; }
    if (!eng) eng = D.createEngine({ ttBits: ttBits });
  }
  function finals() { // tabela de finais: carrega em segundo plano; sem ela o motor joga normalmente
    var G = typeof self !== 'undefined' ? self : globalThis; if (kind !== 'wasm' || (shared && shared.k > 0) || !G.DAMA_BIN.tb) return;
    try { G.DamaWasm.inflate(G.DamaWasm.b64(G.DAMA_BIN.tb)).then(function (u) { port.postMessage({ type: 'finals', ok: eng.tbLoad(u) }); }, function () {}); } catch (e) {}
  }
  // a rede vem compactada: enquanto ela é aberta, as mensagens esperam na fila; se não abrir, segue com o motor em JS
  port.onmessage = function (ev) {
    var G = typeof self !== 'undefined' ? self : globalThis, m = ev.data;
    if (waiting) { waiting.push(ev); return; }
    if (m.cmd === 'init' && !(m.shared && m.shared.th) && !netBytes && G.DamaWasm && G.DAMA_BIN && !G.DAMA_FORCE_JS) {
      waiting = [ev]; var go = function (u) { setTimeout(function () { netBytes = u; var q = waiting; waiting = null; q.forEach(handle); }, 0); }; // setTimeout: um erro aqui chega à tela (onerror), que troca de modo
      try { G.DamaWasm.inflate(G.DamaWasm.b64(G.DAMA_BIN.net)).then(go, function () { go(null); }); } catch (e) { waiting = null; handle(ev); }
      return;
    }
    handle(ev);
  };
  function handle(ev) {
    var m = ev.data;
    if (m.cmd === 'init') {
      ttBits = m.ttBits || 22;
      if (m.shared) { // vários núcleos na mesma memória: o worker 0 prepara tudo e avisa os endereços dos outros
        var G = self, th = m.shared.th;
        if (!th) { th = G.DamaWasm.setupShared(G.DamaWasm.b64(G.DAMA_BIN.mt), netBytes, m.shared.memory, ttBits - 2, m.shared.n); port.postMessage({ type: 'sharedReady', th: th, stopw: th.stopw }); }
        shared = { memory: m.shared.memory, sp: th[m.shared.k].sp, t: th[m.shared.k].t, k: m.shared.k };
      }
      ensure(); finals(); return;
    }
    ensure();
    if (m.cmd === 'learnLoad') { eng.learnLoad(m.arr); return; }
    if (m.cmd === 'learnAdd') { eng.learnAdd(m.e[0], m.e[1], m.e[2], m.e[3], m.e[4]); return; }
    if (m.cmd === 'stop') { job = null; return; }
    if (m.cmd === 'go') {
      if (shared) eng.setGen(m.gen);
      eng.setPosition(m.board, m.side, m.kc, m.hist, m.ply);
      eng.startSearch({ timeMs: m.timeMs || 0, maxDepth: m.maxDepth || 99, split: m.split });
      job = { id: m.id, ponder: !!m.ponder, lastKey: -1, lastDepth: -1 };
      loop(job);
    }
    if (m.cmd === 'analyze') { // posições em ordem (do fim da partida para o começo)
      if (shared) eng.setGen(m.gen);
      job = { id: m.id, analyze: true, list: m.positions, i: 0, timeMs: m.timeMs, running: false, helper: !!m.helper }; // helper: núcleo que só ajuda (memória compartilhada), sem avisar nada
      loop(job);
    }
  }
  function info() { var i = eng.info(); i.kind = kind; return i; }
  function post(j) {
    if (j.ponder) return; var inf = info();
    if (inf.depth !== j.lastDepth || inf.bestKey !== j.lastKey) { j.lastDepth = inf.depth; j.lastKey = inf.bestKey; port.postMessage({ id: j.id, type: 'info', info: inf }); }
  }
  function loop(j) {
    setTimeout(function () {
      if (job !== j) return;
      if (j.analyze) return stepAnalyze(j);
      // com memória compartilhada a busca não precisa ser fatiada: a tela para pelo sinal na memória e as novidades saem a cada iteração
      if (shared) eng.onIter = j.ponder ? null : function () { post(j); };
      var done = eng.stepSearch(shared ? 0 : slice);
      if (shared) eng.onIter = null;
      post(j);
      if (done) { if (!j.ponder) port.postMessage({ id: j.id, type: 'done', info: info() }); job = null; }
      else loop(j);
    }, 0);
  }
  function stepAnalyze(j) {
    if (!j.running) {
      if (j.i >= j.list.length) { if (!j.helper) port.postMessage({ id: j.id, type: 'analyzeDone' }); job = null; return; }
      var p = j.list[j.i];
      eng.setPosition(p.board, p.side, p.kc, p.hist, p.ply);
      if (eng.status().over || eng.legalMoves().length < 2) { j.i++; if (!j.helper) port.postMessage({ id: j.id, type: 'analyzed' }); return loop(j); }
      eng.setPosition(p.board, p.side, p.kc, p.hist, p.ply);
      eng.startSearch({ timeMs: j.timeMs });
      j.running = true;
    }
    if (eng.stepSearch(slice)) {
      var inf = eng.info();
      j.running = false; j.i++;
      if (j.helper) return loop(j);
      var e = null;
      var mate = Math.abs(inf.score) > D.MATE_TH; // vitória/derrota forçada encontrada = resultado provado
      if (inf.best && (inf.depth >= 8 || mate)) { e = [inf.lk[0], inf.lk[1], inf.score, mate ? Math.max(inf.depth, 24) : inf.depth, inf.bestKey]; eng.learnAdd(e[0], e[1], e[2], e[3], e[4]); }
      port.postMessage({ id: j.id, type: 'analyzed', entry: e });
    }
    loop(j);
  }
}
