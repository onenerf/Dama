// Adaptador: motor em WebAssembly com a mesma interface de busca do motor em JS (engine.js continua com as regras da partida).
(function (g) {
  function b64(s) { if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const t = atob(s), a = new Uint8Array(t.length); for (let i = 0; i < a.length; i++) a[i] = t.charCodeAt(i); return a; }
  async function inflate(u) { return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }
  const env = () => ({ now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), iter() {} });
  function loadNet(x, mem, net, ttBits) {
    if (x.w_net) { // versões até a v12 (só nos torneios): rede de tamanho fixo
      if (net && net.length !== x.w_netsize()) throw new Error('rede com tamanho errado'); if (net) new Uint8Array(mem.buffer).set(net, x.w_net()); const b = x.w_init(ttBits, net ? 1 : 0); if (!b) throw new Error('sem memória'); return b;
    }
    if (net) { const p = x.w_netbuf(net.length); if (!p) throw new Error('sem memória'); new Uint8Array(mem.buffer).set(net, p); }
    const b = x.w_init(ttBits, net ? net.length : 0); if (b < 0) throw new Error('rede inválida'); if (!b) throw new Error('sem memória'); return b;
  }
  // Memória compartilhada: prepara tudo uma vez e devolve o endereço da área de cada um dos n workers.
  function setupShared(wasm, net, memory, ttBits, n) {
    const x = new WebAssembly.Instance(new WebAssembly.Module(wasm), { env: Object.assign(env(), { memory }) }).exports;
    const bits = loadNet(x, memory, net, ttBits), th = [];
    for (let i = 0; i < n; i++) { const sp = x.w_stack(524288), t = x.w_thread(); if (!sp || !t) throw new Error('sem memória'); th.push({ sp, t }); }
    th.stopw = x.w_stopw(); return th;
  }
  // D = Dama (engine.js); wasm e net: bytes; opts: { ttBits (log2 de grupos de 64 bytes), par, shared: { memory, sp, t, k } }
  function createWasmEngine(D, wasm, net, opts) {
    opts = opts || {}; const sh = opts.shared, now = env().now;
    const imp = env(); let E = null; imp.iter = () => { if (E && E.onIter) E.onIter(); }; if (sh) imp.memory = sh.memory;
    const x = new WebAssembly.Instance(new WebAssembly.Module(wasm), { env: imp }).exports, mem = sh ? sh.memory : x.memory; let T, bits = 0;
    if (sh) { x.__stack_pointer.value = sh.sp; T = sh.t; }
    else {
      bits = loadNet(x, mem, net, opts.ttBits || 18); T = x.w_thread();
    }
    const learnOk = !sh || sh.k === 0; // com memória compartilhada só o worker 0 grava a memória aprendida
    if (opts.par) for (const k in opts.par) x.w_par(T, +k, opts.par[k]);
    const R = D.createEngine({ ttBits: 4, learn: false }); // regras, status e caminho dos lances
    const io = () => new Int32Array(mem.buffer, x.w_io(T), 64), S32 = new Int8Array(64);
    D.DARK.forEach((q, i) => { S32[q] = i; });
    let t0 = 0, moves = null;
    function send() {
      const a = io(), b = R.board, h = R.historyHashes; let c0 = 0, c1 = 0, k = 0;
      for (let i = 0; i < 32; i++) { const p = b[D.DARK[i]]; if (p > 0) c0 |= 1 << i; else if (p < 0) c1 |= 1 << i; if (p === 2 || p === -2) k |= 1 << i; }
      x.w_hist0(T); for (let i = Math.max(0, h.length - 1 - 200); i < h.length - 1; i++) x.w_hist(T, h[i][0], h[i][1]);
      a[0] = c0; a[1] = c1; a[2] = k; a[3] = R.side > 0 ? 0 : 1; a[4] = R.kc; a[5] = R.gamePly; x.w_pos(T);
    }
    E = {
      onIter: null, setGen(g) { x.w_gen(T, g); },
      setPosition(b, s, kc, h, p) { R.setPosition(b, s, kc, h, p); moves = null; },
      legalMoves: d => R.legalMoves(d), status: () => R.status(), playMove: m => { moves = null; return R.playMove(m); }, learnKey: () => R.learnKey(),
      startSearch(o) { o = o || {}; send(); moves = R.legalMoves(true); t0 = now(); const s = o.split; x.w_start(T, o.timeMs || 0, o.nodes || 0, o.maxDepth || 99, s ? s.k : 0, s ? s.n : 1); if (sh && sh.k & 1) x.w_skip(T, 1); return moves.length; },
      stepSearch(ms) { return !!x.w_step(T, ms || 0); },
      info() {
        x.w_info(T); const a = io(), el = Math.max(1, now() - t0), nodes = (a[11] >>> 0) + a[12] * 4294967296;
        const from = D.DARK[a[3]], to = D.DARK[a[4]], cap = a[6] >>> 0; let best = null, key = 0;
        if (a[8] > 0) for (const m of moves) { if (m.from !== from || m.to !== to || (m.promo | 0) !== a[5]) continue; let c = 0; for (const q of m.caps) c |= 1 << S32[q]; if ((c >>> 0) === cap) { best = m; break; } }
        if (best) key = (a[3] | a[4] << 5 | a[5] << 10 | (Math.imul(cap, 0x9E3779B1) >>> 12) << 11) | 0;
        return { depth: a[0], selDepth: a[1], score: a[2], nodes, nps: Math.round(nodes * 1000 / el), timeMs: Math.round(el), stable: a[13], drop: a[14], eff: a[15], best, nMoves: a[7], bestKey: key, lk: R.learnKey() };
      },
      think(o) { if (!this.startSearch(o)) return { best: null, depth: 0, score: -D.WIN, nodes: 0, nps: 0, nMoves: 0 }; this.stepSearch(0); return this.info(); },
      evaluate() { send(); return x.w_eval(T); }, perft(d) { send(); return x.w_perft(T, d); },
      tbLoad(u) { // tabela de finais (motor/finais.bin já descompactada)
        if (!x.w_tbon || u.length !== x.w_tbsize()) return false; const p = x.w_tbbuf(); if (!p) return false; new Uint8Array(mem.buffer).set(u, p); x.w_tbon(1); return true;
      },
      clearTT() { x.w_clear(T); }, learnClear() { if (learnOk) x.w_lclear(); },
      learnAdd(a, b, s, d) { if (learnOk) x.w_ladd(a, b, s, d); }, learnLoad(a) { if (learnOk) for (let i = 0; i + 4 < a.length; i += 5) x.w_ladd(a[i], a[i + 1], a[i + 2], a[i + 3]); },
      get side() { return R.side; }, get kc() { return R.kc; }, get board() { return R.board; }, ttBits: bits, shared: !!sh,
    };
    return E;
  }
  const api = { createWasmEngine, setupShared, b64, inflate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else g.DamaWasm = api;
})(typeof self !== 'undefined' ? self : this);
