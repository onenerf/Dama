/* Motor de Dama 8x8 (damas voadoras, pedra captura para trás, lei da maioria). Regras do app e motor de reserva.
 * Funciona em Node e no navegador / Web Worker. Sem dependências.
 * Casa = linha*8 + coluna, linha 0 na base (pretas). Casas jogáveis: (linha+coluna) par.
 * Peças: 1 pedra preta, 2 dama preta, -1 pedra vermelha, -2 dama vermelha.
 * Pretas sobem (+linha). Lado a jogar: 1 = pretas, -1 = vermelhas.
 */
(function (global) {
  'use strict';

  // ---------- tabelas fixas ----------
  const DR = [1, 1, -1, -1], DC = [1, -1, 1, -1]; // 0=NE 1=NW 2=SE 3=SW (pretas avançam em 0,1)
  const RAY = new Int8Array(64 * 4 * 8).fill(-1);
  const RAYLEN = new Uint8Array(64 * 4);
  const NEXT = new Int8Array(64 * 4).fill(-1);
  const DARKL = [];
  for (let sq = 0; sq < 64; sq++) {
    const r = sq >> 3, c = sq & 7;
    if ((r + c) & 1) continue;
    DARKL.push(sq);
    for (let d = 0; d < 4; d++) {
      let rr = r + DR[d], cc = c + DC[d], k = 0;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        RAY[(sq * 4 + d) * 8 + k] = rr * 8 + cc; k++; rr += DR[d]; cc += DC[d];
      }
      RAYLEN[sq * 4 + d] = k;
      NEXT[sq * 4 + d] = k > 0 ? RAY[(sq * 4 + d) * 8] : -1;
    }
  }
  const DARK = Int8Array.from(DARKL);
  // máscaras de colunas (64 bits em 2x32) para detecção de captura por bitboard
  function colMask(f) { let lo = 0, hi = 0; for (let sq = 0; sq < 64; sq++) if (f(sq & 7)) { if (sq < 32) lo |= 1 << sq; else hi |= 1 << (sq - 32); } return [lo, hi]; }
  const [C5L, C5H] = colMask(c => c <= 5), [C2L, C2H] = colMask(c => c >= 2), [C6L, C6H] = colMask(c => c <= 6), [C1L, C1H] = colMask(c => c >= 1);
  // casas atrás de cada casa (para 'pedras ligadas'), em máscaras de 64 bits (2x32)
  const BEH_B = new Int32Array(128), BEH_R = new Int32Array(128);
  for (let sq = 0; sq < 64; sq++) for (const [arr, ds] of [[BEH_B, [2, 3]], [BEH_R, [0, 1]]]) for (const d of ds) {
    const t = NEXT[sq * 4 + d]; if (t < 0) continue;
    if (t < 32) arr[sq * 2] |= 1 << t; else arr[sq * 2 + 1] |= 1 << (t - 32);
  }
  // cone à frente de cada casa (para pedra preta subindo e vermelha descendo): máscaras de 64 bits em 2x32
  const CONE_B = new Int32Array(128), CONE_R = new Int32Array(128);
  for (let sq = 0; sq < 64; sq++) {
    const r = sq >> 3, c = sq & 7;
    for (let t = 0; t < 64; t++) {
      const rt = t >> 3, ct = t & 7; if ((rt + ct) & 1) continue;
      if (rt > r && Math.abs(ct - c) <= rt - r) { if (t < 32) CONE_B[sq * 2] |= 1 << t; else CONE_B[sq * 2 + 1] |= 1 << (t - 32); }
      if (rt < r && Math.abs(ct - c) <= r - rt) { if (t < 32) CONE_R[sq * 2] |= 1 << t; else CONE_R[sq * 2 + 1] |= 1 << (t - 32); }
    }
  }

  // Zobrist: duas chaves de 32 bits
  function prng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0); }; }
  const rnd = prng(0x9E3779B9);
  const Z1 = new Int32Array(64 * 5), Z2 = new Int32Array(64 * 5);
  for (let i = 0; i < 64 * 5; i++) { Z1[i] = rnd() | 0; Z2[i] = rnd() | 0; }
  const ZS1 = rnd() | 0, ZS2 = rnd() | 0;
  const KCX = new Int32Array(64); for (let i = 1; i < 64; i++) KCX[i] = rnd() | 0; // contador de lances só de dama entra na chave da memória

  const WIN = 30000, MATE_TH = 29000, INF = 32000;
  const MAXPLY = 128, MAXMOVES = 256, STRIDE = 32;
  // campos do lance: 0 de,1 para,2 promove,3 ncap,4 mascaraLo,5 mascaraHi,6..17 capturadas,18..29 caminho
  const F_FROM = 0, F_TO = 1, F_PRO = 2, F_NC = 3, F_MLO = 4, F_MHI = 5, F_CAP = 6, F_PATH = 18;
  const MAX_GAME_PLIES = 200, KING_RULE = 20;

  const DEFAULT_W = {
    adv0: 0, adv1: 1, adv2: 3, adv3: 5, adv4: 8, adv5: 12, adv6: 18,
    center: 6, edge: -3, back: 8, conn: 3,
    kingDiag: 15, kingMob: 2, kingTrap: -30, kingCenter: 4,
    trade: 2, kcBonus: 5, eqKingsDiv: 4, kingVal: 300, kingValE: null, manE: 0, soleKing: 0, runaway: 0,
  };

  // pesos ajustados por Texel (rodada w3, validado em partidas)
  const TUNED_W = {"pmo":[4,9,38,19,7,21,19,6,-6,-1,3,9,-19,-2,-2,19,7,-22,-40,7,21,-62,-7,43,-28,82,81,112,0,0,0,-3],"pme":[-53,-6,-22,15,-25,-21,-37,-22,-16,-1,-3,-33,-11,20,12,-28,-27,48,22,-4,45,81,50,-29,50,111,81,109,0,0,0,-3],"conn":-1,"kingVal":295,"kingMob":3,"kingTrap":-35,"kingDiag":7,"kingCenter":-6,"trade":2,"kcBonus":11,"soleKing":-68,"runaway":9};

  function initialBoard() {
    const b = new Int8Array(64);
    for (const sq of DARKL) { const r = sq >> 3; if (r <= 2) b[sq] = 1; else if (r >= 5) b[sq] = -1; }
    return b;
  }

  function createEngine(opts) {
    opts = opts || {};
    const W = Object.assign({}, DEFAULT_W, TUNED_W, opts.weights || {});
    const USE_LMR = opts.lmr !== undefined ? !!opts.lmr : true;
    const USE_THREAT_EXT = !!opts.threatExt;
    const USE_ASP = !!opts.asp, PV_TT = !!opts.pvTT;
    const LMR_I = opts.lmrI || 3, LMR2_I = opts.lmr2I || 8, LMR2_D = opts.lmr2D || 6;
    const TT_BITS = opts.ttBits || 22;
    const TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;

    // ---- estado ----
    const b = new Int8Array(64);
    let side = 1, h1 = 0, h2 = 0, kc = 0, gamePly = 0;
    const men = new Int32Array(2), kings = new Int32Array(2); // 0 pretas, 1 vermelhas
    const HMAX = 1024;
    const histH1 = new Int32Array(HMAX), histH2 = new Int32Array(HMAX);
    let hp = 0;

    const MV = new Int32Array(MAXPLY * MAXMOVES * STRIDE);
    const MSC = new Int32Array(MAXPLY * MAXMOVES), ORD = new Int32Array(MAXPLY * MAXMOVES);
    const NMV = new Int32Array(MAXPLY);
    const undoCap = new Int8Array(MAXPLY * 12);
    const undoPiece = new Int8Array(MAXPLY);
    const undoKc = new Int32Array(MAXPLY);

    // TT (pode receber buffers compartilhados)
    const tt = opts.tt || allocTT(TT_BITS);
    const ttK1 = tt.k1, ttK2 = tt.k2, ttMove = tt.mv, ttScore = tt.sc, ttDepth = tt.dp, ttFlag = tt.fl;
    let ttAge = 0;

    // ---- memória de aprendizado: posições analisadas a fundo, guardadas entre partidas ----
    const L_BITS = 16, L_SIZE = 1 << L_BITS, L_MASK = L_SIZE - 1;
    const lK1 = new Int32Array(L_SIZE), lK2 = new Int32Array(L_SIZE), lSc = new Int16Array(L_SIZE), lDp = new Int8Array(L_SIZE), lMv = new Int32Array(L_SIZE);
    let lCount = 0;
    const USE_LEARN = opts.learn !== false;
    const MAJORITY = opts.majority !== false; // regra: capturar o maior número de peças é obrigatório
    const ADV_EVAL = opts.advEval !== false, ADV_BASE = opts.advBase || 0; // avaliação conhece o desempate pela pedra mais avançada
    function learnAdd(k1, k2, sc, dp, mv, fix) {
      if (dp <= 0) return false;
      let free = -1, worst = -1, wd = 999;
      for (let j = 0; j < 4; j++) {
        const i = (k1 + j) & L_MASK;
        if (lDp[i] > 0 && lK1[i] === k1 && lK2[i] === k2) {
          if (dp >= lDp[i]) { lSc[i] = sc; lDp[i] = dp; lMv[i] = mv; return true; }
          if (fix && Math.abs(sc - lSc[i]) >= 20) { lSc[i] = sc; lMv[i] = mv; return true; }
          return false;
        }
        if (lDp[i] === 0) { if (free < 0) free = i; }
        else if (lDp[i] < wd) { wd = lDp[i]; worst = i; }
      }
      let i = free;
      if (i < 0) { if (dp < wd) return false; i = worst; } else lCount++;
      lK1[i] = k1; lK2[i] = k2; lSc[i] = sc; lDp[i] = dp; lMv[i] = mv;
      return true;
    }
    function learnProbe(k1, k2) {
      for (let j = 0; j < 4; j++) {
        const i = (k1 + j) & L_MASK;
        if (lDp[i] === 0) return -1;
        if (lK1[i] === k1 && lK2[i] === k2) return i;
      }
      return -1;
    }
    function learnClear() { lDp.fill(0); lCount = 0; }
    function learnDump() { const out = []; for (let i = 0; i < L_SIZE; i++) if (lDp[i] > 0) out.push(lK1[i], lK2[i], lSc[i], lDp[i], lMv[i]); return out; }
    function learnLoad(a) { for (let i = 0; i + 4 < a.length + 0; i += 5) learnAdd(a[i] | 0, a[i + 1] | 0, a[i + 2] | 0, a[i + 3] | 0, a[i + 4] | 0); }

    const killer1 = new Int32Array(MAXPLY), killer2 = new Int32Array(MAXPLY);
    const hist = new Int32Array(64 * 64);

    // ---- gerador ----
    let gBase = 0, gCount = 0, gFrom = 0, gSide = 1, capN = 0, gDedupe = true;
    const capSq = new Int8Array(12), pathSq = new Int8Array(12), mark = new Uint8Array(64);

    function addMove(to, promo) {
      let mlo = 0, mhi = 0;
      for (let i = 0; i < capN; i++) { const c = capSq[i]; if (c < 32) mlo |= 1 << c; else mhi |= 1 << (c - 32); }
      if (gDedupe && capN > 0) {
        for (let j = 0; j < gCount; j++) {
          const o = gBase + j * STRIDE;
          if (MV[o + F_FROM] === gFrom && MV[o + F_TO] === to && MV[o + F_MLO] === mlo && MV[o + F_MHI] === mhi && MV[o + F_PRO] === promo) return;
        }
      }
      if (gCount >= MAXMOVES) return;
      const o = gBase + gCount * STRIDE;
      MV[o + F_FROM] = gFrom; MV[o + F_TO] = to; MV[o + F_PRO] = promo; MV[o + F_NC] = capN;
      MV[o + F_MLO] = mlo; MV[o + F_MHI] = mhi;
      for (let i = 0; i < capN; i++) { MV[o + F_CAP + i] = capSq[i]; MV[o + F_PATH + i] = pathSq[i]; }
      if (capN === 0) MV[o + F_PATH] = to;
      gCount++;
    }

    function kingCanCap(sq) {
      for (let d = 0; d < 4; d++) {
        const base = (sq * 4 + d) * 8, len = RAYLEN[sq * 4 + d];
        let k = 0;
        while (k < len && b[RAY[base + k]] === 0) k++;
        if (k >= len - 1) continue;
        const e = RAY[base + k];
        if (b[e] * gSide < 0 && mark[e] === 0 && b[RAY[base + k + 1]] === 0) return true;
      }
      return false;
    }

    function kingCap(sq, promo) {
      let found = false;
      for (let d = 0; d < 4; d++) {
        const base = (sq * 4 + d) * 8, len = RAYLEN[sq * 4 + d];
        let k = 0;
        while (k < len && b[RAY[base + k]] === 0) k++;
        if (k >= len - 1) continue;
        const e = RAY[base + k];
        if (b[e] * gSide >= 0 || mark[e] !== 0) continue;
        const k1 = k + 1;
        if (b[RAY[base + k1]] !== 0) continue;
        found = true;
        mark[e] = 1; capSq[capN] = e; capN++;
        let anyCont = false;
        for (let j = k1; j < len && b[RAY[base + j]] === 0; j++) { if (kingCanCap(RAY[base + j])) { anyCont = true; break; } }
        for (let j = k1; j < len && b[RAY[base + j]] === 0; j++) {
          const t = RAY[base + j];
          pathSq[capN - 1] = t;
          if (anyCont) { if (kingCanCap(t)) kingCap(t, promo); }
          else addMove(t, promo);
        }
        capN--; mark[e] = 0;
      }
      return found;
    }

    function manCap(sq) {
      let found = false;
      const promoRow = gSide > 0 ? 7 : 0;
      for (let d = 0; d < 4; d++) {
        const n1 = NEXT[sq * 4 + d];
        if (n1 < 0) continue;
        if (b[n1] * gSide >= 0 || mark[n1] !== 0) continue;
        const n2 = NEXT[n1 * 4 + d];
        if (n2 < 0 || b[n2] !== 0) continue;
        found = true;
        mark[n1] = 1; capSq[capN] = n1; pathSq[capN] = n2; capN++;
        if ((n2 >> 3) === promoRow) {
          addMove(n2, 1);                       // para e vira dama
          if (kingCanCap(n2)) kingCap(n2, 1);   // ou continua como dama
        } else manCap(n2);
        capN--; mark[n1] = 0;
      }
      if (!found && capN > 0) addMove(sq, 0);
      return found;
    }

    function genMoves(ply, dedupe) {
      gBase = ply * MAXMOVES * STRIDE; gCount = 0; gSide = side; gDedupe = dedupe !== false;
      const anyCap = sideHasCapture(side);
      for (let i = 0; anyCap && i < 32; i++) {
        const sq = DARK[i], p = b[sq];
        if (p * side <= 0) continue;
        if (p === 1 || p === -1) {
          // pré-filtro rápido: alguma vizinha inimiga com casa livre atrás?
          let any = false;
          for (let d = 0; d < 4; d++) {
            const n1 = NEXT[sq * 4 + d];
            if (n1 < 0 || b[n1] * side >= 0) continue;
            const n2 = NEXT[n1 * 4 + d];
            if (n2 >= 0 && b[n2] === 0) { any = true; break; }
          }
          if (!any) continue;
          gFrom = sq; b[sq] = 0; capN = 0;            // casa de origem conta como vazia
          manCap(sq);
          b[sq] = p;
        } else {
          gFrom = sq; b[sq] = 0; capN = 0;
          kingCap(sq, 0);
          b[sq] = p;
        }
      }
      if (gCount > 1 && MAJORITY) { // lei da maioria: só valem as capturas com o maior número de peças
        let mx = 0;
        for (let j = 0; j < gCount; j++) { const c = MV[gBase + j * STRIDE + F_NC]; if (c > mx) mx = c; }
        let w = 0;
        for (let j = 0; j < gCount; j++) {
          const o = gBase + j * STRIDE;
          if (MV[o + F_NC] !== mx) continue;
          if (w !== j) { const o2 = gBase + w * STRIDE; for (let f = 0; f < STRIDE; f++) MV[o2 + f] = MV[o + f]; }
          w++;
        }
        gCount = w;
      }
      if (gCount === 0) {
        const promoRow = side > 0 ? 7 : 0;
        const d0 = side > 0 ? 0 : 2;
        capN = 0;
        for (let i = 0; i < 32; i++) {
          const sq = DARK[i], p = b[sq];
          if (p * side <= 0) continue;
          gFrom = sq;
          if (p === 1 || p === -1) {
            for (let d = d0; d < d0 + 2; d++) {
              const n = NEXT[sq * 4 + d];
              if (n >= 0 && b[n] === 0) addMove(n, (n >> 3) === promoRow ? 1 : 0);
            }
          } else {
            for (let d = 0; d < 4; d++) {
              const base = (sq * 4 + d) * 8, len = RAYLEN[sq * 4 + d];
              for (let k = 0; k < len; k++) { const t = RAY[base + k]; if (b[t] !== 0) break; addMove(t, 0); }
            }
          }
        }
      }
      NMV[ply] = gCount;
      return gCount;
    }

    // ---- fazer / desfazer ----
    // ---- estado incremental da avaliação: somas das tabelas por casa e bitboards ----
    let eMo = 0, eMe = 0, eKs = 0, oBl = 0, oBh = 0, oRl = 0, oRh = 0, mBl = 0, mBh = 0, mRl = 0, mRh = 0;
    function tog(sq, p, sg) {
      if (p === 1) { eMo += sg * pstO[sq]; eMe += sg * pstE[sq]; }
      else if (p === -1) { eMo -= sg * pstO[63 - sq]; eMe -= sg * pstE[63 - sq]; }
      else if (p === 2) eKs += sg * pstKing[sq];
      else eKs -= sg * pstKing[63 - sq];
      if (sq < 32) { const bit = 1 << sq; if (p > 0) { oBl ^= bit; if (p === 1) mBl ^= bit; } else { oRl ^= bit; if (p === -1) mRl ^= bit; } }
      else { const bit = 1 << (sq - 32); if (p > 0) { oBh ^= bit; if (p === 1) mBh ^= bit; } else { oRh ^= bit; if (p === -1) mRh ^= bit; } }
    }
    function computeIncr() {
      eMo = eMe = eKs = oBl = oBh = oRl = oRh = mBl = mBh = mRl = mRh = 0;
      for (let sq = 0; sq < 64; sq++) if (b[sq]) tog(sq, b[sq], 1);
    }

    function makeMove(o, ply) {
      const from = MV[o + F_FROM], to = MV[o + F_TO], nc = MV[o + F_NC];
      const p = b[from];
      undoPiece[ply] = p; undoKc[ply] = kc;
      b[from] = 0; h1 ^= Z1[from * 5 + p + 2]; h2 ^= Z2[from * 5 + p + 2];
      tog(from, p, -1);
      const s = p > 0 ? 0 : 1, os = 1 - s;
      let np = p;
      if (MV[o + F_PRO]) { np = p > 0 ? 2 : -2; men[s]--; kings[s]++; }
      b[to] = np; h1 ^= Z1[to * 5 + np + 2]; h2 ^= Z2[to * 5 + np + 2];
      tog(to, np, 1);
      for (let i = 0; i < nc; i++) {
        const c = MV[o + F_CAP + i], q = b[c];
        undoCap[ply * 12 + i] = q; b[c] = 0; tog(c, q, -1);
        h1 ^= Z1[c * 5 + q + 2]; h2 ^= Z2[c * 5 + q + 2];
        if (q === 1 || q === -1) men[os]--; else kings[os]--;
      }
      kc = (nc === 0 && (p === 2 || p === -2)) ? kc + 1 : 0;
      side = -side; h1 ^= ZS1; h2 ^= ZS2;
      histH1[hp] = h1; histH2[hp] = h2; hp++;
    }

    function unmakeMove(o, ply) {
      hp--;
      side = -side; h1 ^= ZS1; h2 ^= ZS2;
      const from = MV[o + F_FROM], to = MV[o + F_TO], nc = MV[o + F_NC];
      const p = undoPiece[ply], np = b[to];
      const s = p > 0 ? 0 : 1, os = 1 - s;
      for (let i = 0; i < nc; i++) {
        const c = MV[o + F_CAP + i], q = undoCap[ply * 12 + i];
        b[c] = q; h1 ^= Z1[c * 5 + q + 2]; h2 ^= Z2[c * 5 + q + 2]; tog(c, q, 1);
        if (q === 1 || q === -1) men[os]++; else kings[os]++;
      }
      b[to] = 0; h1 ^= Z1[to * 5 + np + 2]; h2 ^= Z2[to * 5 + np + 2]; tog(to, np, -1);
      if (np !== p) { men[s]++; kings[s]--; }
      b[from] = p; h1 ^= Z1[from * 5 + p + 2]; h2 ^= Z2[from * 5 + p + 2]; tog(from, p, 1);
      kc = undoKc[ply];
    }

    function computeHash() {
      h1 = 0; h2 = 0; men[0] = men[1] = kings[0] = kings[1] = 0;
      for (let sq = 0; sq < 64; sq++) {
        const p = b[sq]; if (!p) continue;
        h1 ^= Z1[sq * 5 + p + 2]; h2 ^= Z2[sq * 5 + p + 2];
        const s = p > 0 ? 0 : 1;
        if (p === 1 || p === -1) men[s]++; else kings[s]++;
      }
      if (side < 0) { h1 ^= ZS1; h2 ^= ZS2; }
      computeIncr();
    }

    // ---- regras de fim ----
    function repCount() { // quantas vezes a posição atual já apareceu antes (mesmo lado a jogar)
      let c = 0;
      const lim = hp - 1 - kc;
      for (let i = hp - 3; i >= 0 && i >= lim; i -= 2) if (histH1[i] === h1 && histH2[i] === h2) c++;
      return c;
    }
    function pointsResult(ply) { // do ponto de vista do lado a jogar
      const s = side > 0 ? 0 : 1, o = 1 - s;
      const ps = men[s] + 3 * kings[s], po = men[o] + 3 * kings[o];
      if (ps > po) return WIN - ply;
      if (ps < po) return -WIN + ply;
      if (kings[s] > kings[o]) return WIN - ply;
      if (kings[s] < kings[o]) return -WIN + ply;
      const a = advCompare(); // pontos e damas iguais: vence a pedra mais avançada
      if (a !== 0) return (a > 0) === (s === 0) ? WIN - ply : -WIN + ply;
      return 0;
    }
    // compara o avanço das pedras: a mais avançada de cada lado; se igual, a segunda; e assim por diante.
    // >0 pretas mais avançadas, <0 vermelhas, 0 igual
    const advB = new Int32Array(8), advR = new Int32Array(8);
    function advCompare() {
      advB.fill(0); advR.fill(0);
      for (let q = 0; q < 64; q++) { const p = b[q]; if (p === 1) advB[q >> 3]++; else if (p === -1) advR[7 - (q >> 3)]++; }
      for (let r = 7; r >= 0; r--) if (advB[r] !== advR[r]) return advB[r] > advR[r] ? 1 : -1;
      return 0;
    }

    // ---- avaliação ----
    // tabelas por casa (ponto de vista das pretas): pedras na abertura (O) e no final (E), damas
    const pstO = new Int32Array(64), pstE = new Int32Array(64), pstKing = new Int32Array(64);
    function defaultManPst() {
      const adv = [W.adv0, W.adv1, W.adv2, W.adv3, W.adv4, W.adv5, W.adv6, 0], out = [];
      for (let i = 0; i < 32; i++) {
        const sq = DARKL[i], r = sq >> 3, c = sq & 7;
        let v = adv[r];
        if (r >= 2 && r <= 5 && c >= 2 && c <= 5) v += W.center;
        if (c === 0 || c === 7) v += W.edge;
        if (r === 0) v += W.back;
        out.push(v);
      }
      return out;
    }
    function buildPst() {
      const def = defaultManPst();
      const po = W.pmo || def, pe = W.pme || def;
      for (let i = 0; i < 32; i++) { pstO[DARKL[i]] = po[i]; pstE[DARKL[i]] = pe[i]; }
      for (let sq = 0; sq < 64; sq++) {
        const r = sq >> 3, c = sq & 7;
        let k = 0;
        if (r === c) k += W.kingDiag;
        if (r >= 2 && r <= 5 && c >= 2 && c <= 5) k += W.kingCenter;
        pstKing[sq] = k;
      }
      if (W.pk) for (let i = 0; i < 32; i++) pstKing[DARKL[i]] += W.pk[i];
    }
    buildPst();
    function setWeights(w) { Object.assign(W, w); buildPst(); computeIncr(); }

    function evaluate() {
      let sc = 0;
      // pedras: somas incrementais; ligadas e caminho livre por bitboards
      const conn = W.conn, rw = W.runaway;
      if (conn !== 0 || rw !== 0) {
        let x = mBl, base = 0;
        for (let half = 0; half < 2; half++) {
          while (x !== 0) {
            const t = x & -x; x ^= t;
            const sq = base + 31 - Math.clz32(t);
            if (conn !== 0 && ((BEH_B[sq * 2] & oBl) !== 0 || (BEH_B[sq * 2 + 1] & oBh) !== 0)) sc += conn;
            if (rw !== 0 && (CONE_B[sq * 2] & oRl) === 0 && (CONE_B[sq * 2 + 1] & oRh) === 0) sc += rw * (sq >> 3);
          }
          x = mBh; base = 32;
        }
        x = mRl; base = 0;
        for (let half = 0; half < 2; half++) {
          while (x !== 0) {
            const t = x & -x; x ^= t;
            const sq = base + 31 - Math.clz32(t);
            if (conn !== 0 && ((BEH_R[sq * 2] & oRl) !== 0 || (BEH_R[sq * 2 + 1] & oRh) !== 0)) sc -= conn;
            if (rw !== 0 && (CONE_R[sq * 2] & oBl) === 0 && (CONE_R[sq * 2 + 1] & oBh) === 0) sc -= rw * (7 - (sq >> 3));
          }
          x = mRh; base = 32;
        }
      }
      // damas: mobilidade e dama presa
      if (kings[0] + kings[1] > 0) {
        const kmob = W.kingMob, ktrap = W.kingTrap;
        for (let c = 0; c < 2; c++) {
          let x = c === 0 ? (oBl ^ mBl) : (oRl ^ mRl), base = 0;
          for (let half = 0; half < 2; half++) {
            while (x !== 0) {
              const t = x & -x; x ^= t;
              const sq = base + 31 - Math.clz32(t);
              let m = 0;
              for (let d = 0; d < 4; d++) {
                const rb = (sq * 4 + d) * 8, len = RAYLEN[sq * 4 + d];
                for (let k = 0; k < len; k++) { if (b[RAY[rb + k]] !== 0) break; m++; }
              }
              const v = kmob * m + (m === 0 ? ktrap : 0);
              sc += c === 0 ? v : -v;
            }
            x = c === 0 ? (oBh ^ mBh) : (oRh ^ mRh); base = 32;
          }
        }
      }
      sc += eKs;
      const kval = W.kingVal;
      const tm = men[0] + men[1];
      const ph = tm > 24 ? 24 : tm;
      sc += (((eMo * ph + eMe * (24 - ph)) / 24) | 0)
        + (men[0] - men[1]) * (100 + (((W.manE * (24 - ph)) / 24) | 0))
        + (kings[0] - kings[1]) * (((kval * ph + (W.kingValE == null ? kval : W.kingValE) * (24 - ph)) / 24) | 0);
      if (kings[0] > 0 && kings[1] === 0) sc += W.soleKing; else if (kings[1] > 0 && kings[0] === 0) sc -= W.soleKing;
      const pb = men[0] + 3 * kings[0], pr = men[1] + 3 * kings[1];
      const total = men[0] + men[1] + kings[0] + kings[1];
      const diff = pb - pr;
      if (diff !== 0) {
        const sg = diff > 0 ? 1 : -1;
        sc += sg * (W.trade * (24 - total) + W.kcBonus * kc);
      } else if (men[0] === 0 && men[1] === 0) {
        sc = (sc / W.eqKingsDiv) | 0; // só damas e pontos iguais: tende ao empate
        if (kings[0] !== kings[1]) sc += (kings[0] > kings[1] ? 1 : -1) * W.kcBonus * kc;
      } else if (ADV_EVAL && kings[0] === kings[1] && (kc > 0 || ADV_BASE > 0)) {
        sc += advCompare() * W.kcBonus * (kc + ADV_BASE); // pontos e damas iguais: o fim por pontos premia a pedra mais avançada
      }
      return side > 0 ? sc : -sc;
    }

    function evaluateRef() { // versão de referência (varre o tabuleiro), usada só nos testes
      let sc = 0, mo = 0, me = 0;
      const conn = W.conn, kmob = W.kingMob, ktrap = W.kingTrap, kval = W.kingVal;
      for (let i = 0; i < 32; i++) {
        const sq = DARK[i], p = b[sq];
        if (p === 0) continue;
        if (p === 1) {
          mo += pstO[sq]; me += pstE[sq];
          const a = NEXT[sq * 4 + 2], c = NEXT[sq * 4 + 3];
          if ((a >= 0 && b[a] > 0) || (c >= 0 && b[c] > 0)) sc += conn;
        } else if (p === -1) {
          mo -= pstO[63 - sq]; me -= pstE[63 - sq];
          const a = NEXT[sq * 4 + 0], c = NEXT[sq * 4 + 1];
          if ((a >= 0 && b[a] < 0) || (c >= 0 && b[c] < 0)) sc -= conn;
        } else {
          let m = 0;
          for (let d = 0; d < 4; d++) {
            const base = (sq * 4 + d) * 8, len = RAYLEN[sq * 4 + d];
            for (let k = 0; k < len; k++) { if (b[RAY[base + k]] !== 0) break; m++; }
          }
          let v = kmob * m + (m === 0 ? ktrap : 0);
          if (p === 2) sc += v + pstKing[sq]; else sc -= v + pstKing[63 - sq];
        }
      }
      if (W.runaway) { // pedra sem nenhuma peça adversária no cone à frente
        let rl = 0, rh = 0, bl = 0, bh = 0;
        for (let i = 0; i < 32; i++) { const sq = DARK[i], p = b[sq]; if (p < 0) { if (sq < 32) rl |= 1 << sq; else rh |= 1 << (sq - 32); } else if (p > 0) { if (sq < 32) bl |= 1 << sq; else bh |= 1 << (sq - 32); } }
        const rw = W.runaway;
        for (let i = 0; i < 32; i++) {
          const sq = DARK[i], p = b[sq];
          if (p === 1) { if ((CONE_B[sq * 2] & rl) === 0 && (CONE_B[sq * 2 + 1] & rh) === 0) sc += rw * (sq >> 3); }
          else if (p === -1) { if ((CONE_R[sq * 2] & bl) === 0 && (CONE_R[sq * 2 + 1] & bh) === 0) sc -= rw * (7 - (sq >> 3)); }
        }
      }
      const tm = men[0] + men[1];
      const ph = tm > 24 ? 24 : tm;
      sc += (((mo * ph + me * (24 - ph)) / 24) | 0)
        + (men[0] - men[1]) * (100 + (((W.manE * (24 - ph)) / 24) | 0))
        + (kings[0] - kings[1]) * (((kval * ph + (W.kingValE == null ? kval : W.kingValE) * (24 - ph)) / 24) | 0);
      if (kings[0] > 0 && kings[1] === 0) sc += W.soleKing; else if (kings[1] > 0 && kings[0] === 0) sc -= W.soleKing;
      const pb = men[0] + 3 * kings[0], pr = men[1] + 3 * kings[1];
      const total = men[0] + men[1] + kings[0] + kings[1];
      const diff = pb - pr;
      if (diff !== 0) {
        const sg = diff > 0 ? 1 : -1;
        sc += sg * (W.trade * (24 - total) + W.kcBonus * kc);
      } else if (men[0] === 0 && men[1] === 0) {
        sc = (sc / W.eqKingsDiv) | 0; // só damas e pontos iguais: tende ao empate
        if (kings[0] !== kings[1]) sc += (kings[0] > kings[1] ? 1 : -1) * W.kcBonus * kc;
      } else if (ADV_EVAL && kings[0] === kings[1] && (kc > 0 || ADV_BASE > 0)) {
        sc += advCompare() * W.kcBonus * (kc + ADV_BASE); // pontos e damas iguais: o fim por pontos premia a pedra mais avançada
      }
      return side > 0 ? sc : -sc;
    }

    // ---- TT ----
    function moveKey(o) {
      let k = MV[o + F_FROM] | (MV[o + F_TO] << 6) | (MV[o + F_PRO] << 12);
      if (MV[o + F_NC] > 0) k |= ((Math.imul(MV[o + F_MLO], 0x9E3779B1) ^ Math.imul(MV[o + F_MHI], 0x85EBCA77)) >>> 14) << 13;
      return k | 0;
    }

    // ---- busca ----
    let nodes = 0, stopFlag = false, deadline = 0, selDepth = 0, nodeLimit = 0;
    function now() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()); }
    function checkTime() {
      if (deadline && now() >= deadline) stopFlag = true;
      if (nodeLimit && nodes >= nodeLimit) stopFlag = true;
    }

    function search(depth, alpha, beta, ply, pvNode) {
      if ((++nodes & 2047) === 0) checkTime();
      if (stopFlag) return 0;
      if (ply > selDepth) selDepth = ply;
      if (kc >= KING_RULE || gamePly + ply >= MAX_GAME_PLIES) return pointsResult(ply);
      if (kc >= 8 && repCount() >= 2) return pointsResult(ply);
      const ma = -WIN + ply, mb = WIN - ply - 1;
      if (alpha < ma) { alpha = ma; if (alpha >= beta) return alpha; }
      if (beta > mb) { beta = mb; if (alpha >= beta) return alpha; }
      if (ply >= MAXPLY - 2) return evaluate();
      if (lCount > 0 && USE_LEARN && depth > 0) {
        const li = learnProbe(h1 ^ KCX[kc], h2);
        if (li >= 0 && lDp[li] >= depth) {
          let s = lSc[li];
          if (s > MATE_TH) s -= ply; else if (s < -MATE_TH) s += ply;
          return s;
        }
      }

      if (depth <= 0 && !sideHasCapture(side)) {
        if (!sideHasQuiet()) return -WIN + ply;
        if (!USE_THREAT_EXT || depth < 0 || !sideHasCapture(-side)) return evaluate();
        depth = 1; // ameaça do adversário: estende 1 lance
      }
      if (depth < 0) depth = 0;
      // TT (antes de gerar os lances: um corte aqui economiza a geração)
      const idx = h1 & TT_MASK;
      let ttm = 0;
      if (ttK1[idx] === h1 && ttK2[idx] === h2) {
        ttm = ttMove[idx];
        if (ttDepth[idx] >= depth && (!pvNode || (PV_TT && (ttFlag[idx] & 3) === 3))) {
          let s = ttScore[idx];
          if (s > MATE_TH) s -= ply; else if (s < -MATE_TH) s += ply;
          const f = ttFlag[idx] & 3;
          if (f === 3 || (f === 2 && s >= beta) || (f === 1 && s <= alpha)) return s;
        }
      }
      const n = genMoves(ply, true);
      if (n === 0) return -WIN + ply;
      const base = ply * MAXMOVES * STRIDE;
      const isCap = MV[base + F_NC] > 0;


      const ext = (n === 1 && depth > 0) ? 1 : 0;

      // pontuação para ordenação
      const sb = ply * MAXMOVES;
      const k1 = killer1[ply], k2 = killer2[ply];
      for (let i = 0; i < n; i++) {
        const o = base + i * STRIDE;
        const key = moveKey(o);
        let s;
        if (key === ttm && ttm !== 0) s = 1 << 30;
        else if (isCap) {
          let kv = 0; const nc = MV[o + F_NC];
          for (let j = 0; j < nc; j++) { const q = b[MV[o + F_CAP + j]]; if (q === 2 || q === -2) kv++; }
          s = (1 << 24) + nc * 1000 + kv * 300 + MV[o + F_PRO] * 200;
        } else if (key === k1) s = (1 << 23);
        else if (key === k2) s = (1 << 23) - 1;
        else s = hist[MV[o + F_FROM] * 64 + MV[o + F_TO]] + MV[o + F_PRO] * 100000;
        MSC[sb + i] = s; ORD[sb + i] = i;
      }

      const oldAlpha = alpha;
      let best = -INF, bestKey = 0;
      for (let i = 0; i < n; i++) {
        // seleção incremental
        let bi = i, bs = MSC[sb + i];
        for (let j = i + 1; j < n; j++) if (MSC[sb + j] > bs) { bs = MSC[sb + j]; bi = j; }
        if (bi !== i) { const t = MSC[sb + i]; MSC[sb + i] = bs; MSC[sb + bi] = t; const u = ORD[sb + i]; ORD[sb + i] = ORD[sb + bi]; ORD[sb + bi] = u; }
        const o = base + ORD[sb + i] * STRIDE;
        makeMove(o, ply);
        const nd = depth - 1 + ext;
        let score;
        if (i === 0) score = -search(nd, -beta, -alpha, ply + 1, pvNode);
        else {
          let r = 0;
          if (USE_LMR && !isCap && depth >= 3 && i >= LMR_I && MSC[sb + i] < (1 << 23) - 1 && !MV[o + F_PRO]) {
            r = 1; if (i >= LMR2_I && depth >= LMR2_D) r = 2;
          }
          score = -search(nd - r, -alpha - 1, -alpha, ply + 1, false);
          if (r && score > alpha && !stopFlag) score = -search(nd, -alpha - 1, -alpha, ply + 1, false);
          if (score > alpha && score < beta && !stopFlag) score = -search(nd, -beta, -alpha, ply + 1, true);
        }
        unmakeMove(o, ply);
        if (stopFlag) return 0;
        if (score > best) {
          best = score; bestKey = moveKey(o);
          if (score > alpha) {
            alpha = score;
            if (score >= beta) {
              if (!isCap) {
                const key = bestKey;
                if (key !== killer1[ply]) { killer2[ply] = killer1[ply]; killer1[ply] = key; }
                const hi = MV[o + F_FROM] * 64 + MV[o + F_TO];
                hist[hi] += depth * depth;
                if (hist[hi] > 1000000) for (let z = 0; z < 4096; z++) hist[z] >>= 1;
              }
              break;
            }
          }
        }
      }
      // grava TT (substituição por profundidade / idade)
      const flag = best >= beta ? 2 : (best > oldAlpha ? 3 : 1);
      const same = ttK1[idx] === h1 && ttK2[idx] === h2;
      if (same || depth >= ttDepth[idx] || (ttFlag[idx] >> 2) !== ttAge) {
        let s = best;
        if (s > MATE_TH) s += ply; else if (s < -MATE_TH) s -= ply;
        ttK1[idx] = h1; ttK2[idx] = h2; ttMove[idx] = bestKey; ttScore[idx] = s; ttDepth[idx] = depth;
        ttFlag[idx] = flag | (ttAge << 2);
      }
      return best;
    }

    function sideHasCapture(sd) {
      let ml, mh, el, eh, kl, kh;
      if (sd > 0) { ml = mBl; mh = mBh; el = oRl; eh = oRh; kl = oBl ^ mBl; kh = oBh ^ mBh; }
      else { ml = mRl; mh = mRh; el = oBl; eh = oBh; kl = oRl ^ mRl; kh = oRh ^ mRh; }
      const fl = ~(oBl | oRl), fh = ~(oBh | oRh); // casas vazias
      if (ml | mh) {
        // NE: +9 inimigo, +18 vazia (coluna <= 5)
        if ((ml & C5L & ((el >>> 9) | (eh << 23)) & ((fl >>> 18) | (fh << 14))) | (mh & C5H & (eh >>> 9) & (fh >>> 18))) return true;
        // NW: +7, +14 (coluna >= 2)
        if ((ml & C2L & ((el >>> 7) | (eh << 25)) & ((fl >>> 14) | (fh << 18))) | (mh & C2H & (eh >>> 7) & (fh >>> 14))) return true;
        // SE: -7, -14 (coluna <= 5)
        if ((ml & C5L & (el << 7) & (fl << 14)) | (mh & C5H & ((eh << 7) | (el >>> 25)) & ((fh << 14) | (fl >>> 18)))) return true;
        // SW: -9, -18 (coluna >= 2)
        if ((ml & C2L & (el << 9) & (fl << 18)) | (mh & C2H & ((eh << 9) | (el >>> 23)) & ((fh << 18) | (fl >>> 14)))) return true;
      }
      if (kl | kh) {
        const sg = gSide; gSide = sd;
        let x = kl, base = 0, found = false;
        for (let half = 0; half < 2 && !found; half++) {
          while (x !== 0) { const t = x & -x; x ^= t; if (kingCanCap(base + 31 - Math.clz32(t))) { found = true; break; } }
          x = kh; base = 32;
        }
        gSide = sg;
        return found;
      }
      return false;
    }
    function sideHasQuiet() {
      const fl = ~(oBl | oRl), fh = ~(oBh | oRh);
      let ml, mh, kl, kh;
      if (side > 0) {
        ml = mBl; mh = mBh; kl = oBl ^ mBl; kh = oBh ^ mBh;
        if ((ml & C6L & ((fl >>> 9) | (fh << 23))) | (mh & C6H & (fh >>> 9))) return true;
        if ((ml & C1L & ((fl >>> 7) | (fh << 25))) | (mh & C1H & (fh >>> 7))) return true;
      } else {
        ml = mRl; mh = mRh; kl = oRl ^ mRl; kh = oRh ^ mRh;
        if ((ml & C6L & (fl << 7)) | (mh & C6H & ((fh << 7) | (fl >>> 25)))) return true;   // SE: -7
        if ((ml & C1L & (fl << 9)) | (mh & C1H & ((fh << 9) | (fl >>> 23)))) return true;   // SW: -9
      }
      if (kl | kh) {
        if ((kl & C6L & ((fl >>> 9) | (fh << 23))) | (kh & C6H & (fh >>> 9))) return true;
        if ((kl & C1L & ((fl >>> 7) | (fh << 25))) | (kh & C1H & (fh >>> 7))) return true;
        if ((kl & C6L & (fl << 7)) | (kh & C6H & ((fh << 7) | (fl >>> 25)))) return true;
        if ((kl & C1L & (fl << 9)) | (kh & C1H & ((fh << 9) | (fl >>> 23)))) return true;
      }
      return false;
    }
    function sideHasCaptureRef(sd) {
      const sg = gSide; gSide = sd;
      let found = false;
      for (let i = 0; i < 32 && !found; i++) {
        const sq = DARK[i], p = b[sq];
        if (p * sd <= 0) continue;
        if (p === 1 || p === -1) {
          for (let d = 0; d < 4; d++) {
            const n1 = NEXT[sq * 4 + d]; if (n1 < 0 || b[n1] * sd >= 0) continue;
            const n2 = NEXT[n1 * 4 + d]; if (n2 >= 0 && b[n2] === 0) { found = true; break; }
          }
        } else if (kingCanCap(sq)) found = true;
      }
      gSide = sg;
      return found;
    }
    function sideHasQuietRef() {
      const d0 = side > 0 ? 0 : 2;
      for (let i = 0; i < 32; i++) {
        const sq = DARK[i], p = b[sq];
        if (p * side <= 0) continue;
        if (p === 1 || p === -1) {
          for (let d = d0; d < d0 + 2; d++) { const n = NEXT[sq * 4 + d]; if (n >= 0 && b[n] === 0) return true; }
        } else for (let d = 0; d < 4; d++) { const n = NEXT[sq * 4 + d]; if (n >= 0 && b[n] === 0) return true; }
      }
      return false;
    }
    const tmpMove = new Int32Array(STRIDE);
    function swapMoves(base, sb, i, j) {
      const oi = base + i * STRIDE, oj = base + j * STRIDE;
      for (let k = 0; k < STRIDE; k++) { tmpMove[k] = MV[oi + k]; MV[oi + k] = MV[oj + k]; MV[oj + k] = tmpMove[k]; }
      const t = MSC[sb + i]; MSC[sb + i] = MSC[sb + j]; MSC[sb + j] = t;
    }

    // ---- raiz / aprofundamento iterativo (retomável em fatias) ----
    const R = {
      active: false, n: 0, depth: 0, bestIdx: 0, score: 0, maxDepth: 99, endTime: 0,
      completedDepth: 0, startTime: 0, nodes0: 0, rootScores: new Int32Array(MAXMOVES),
      bestChanged: 0, lastBestKey: 0,
    };

    function moveObj(o) {
      const nc = MV[o + F_NC];
      const m = { from: MV[o + F_FROM], to: MV[o + F_TO], promo: MV[o + F_PRO], caps: [], path: [] };
      for (let i = 0; i < nc; i++) { m.caps.push(MV[o + F_CAP + i]); m.path.push(MV[o + F_PATH + i]); }
      if (nc === 0) m.path.push(MV[o + F_TO]);
      return m;
    }

    function startSearch(o) {
      o = o || {};
      ttAge = (ttAge + 1) & 63;
      for (let i = 0; i < MAXPLY; i++) { killer1[i] = 0; killer2[i] = 0; }
      for (let z = 0; z < 4096; z++) hist[z] >>= 2;
      nodes = 0; selDepth = 0;
      R.n = genMoves(0, true);
      R.nAll = R.n;
      if (o.split && o.split.n > 1 && R.n > 1) { // raiz dividida: fica só com os lances i % n == k
        let w = 0;
        for (let i = 0; i < R.n; i++) if (i % o.split.n === o.split.k) { if (w !== i) for (let k = 0; k < STRIDE; k++) MV[w * STRIDE + k] = MV[i * STRIDE + k]; w++; }
        R.n = w;
        if (R.n === 1 && R.nAll > 1) R.forceSearch = true;
      } else R.forceSearch = false;
      R.active = R.n > 0; R.depth = 1; R.bestIdx = 0; R.score = 0; R.completedDepth = 0;
      R.maxDepth = o.maxDepth || 99; R.startTime = now();
      R.endTime = o.timeMs ? R.startTime + o.timeMs : 0;
      R.nodeLimit = o.nodes || 0;
      R.rootOrder = o.rootFilter || null;
      R.bestChanged = 0; R.lastBestKey = 0; R.aspOff = false;
      // ordem inicial: TT, capturas
      if (R.n > 1) {
        const idx = h1 & TT_MASK;
        const ttm = (ttK1[idx] === h1 && ttK2[idx] === h2) ? ttMove[idx] : 0;
        for (let i = 0; i < R.n; i++) if (moveKey(i * STRIDE) === ttm && ttm) { swapMoves(0, 0, 0, i); break; }
      }
      return R.n;
    }

    // roda até o fim do tempo ou até sliceMs; devolve true se a busca terminou
    function stepSearch(sliceMs) {
      if (!R.active) return true;
      if (R.n === 1 && !R.forceSearch) { R.active = false; R.completedDepth = 0; return true; }
      const t0 = now();
      let dl = R.endTime;
      if (sliceMs) dl = dl ? Math.min(dl, t0 + sliceMs) : t0 + sliceMs;
      deadline = dl; nodeLimit = R.nodeLimit; stopFlag = false;
      while (R.depth <= R.maxDepth) {
        const d = R.depth;
        let asp = (USE_ASP && !R.aspOff && d >= 5 && Math.abs(R.score) < MATE_TH) ? 25 : 0;
        let alpha = asp ? R.score - asp : -INF, beta = asp ? R.score + asp : INF, bestI = -1;
        const n = R.n;
        let i;
        for (i = 0; i < n; i++) {
          const o = i * STRIDE;
          makeMove(o, 0);
          let s;
          const nd = d - 1;
          if (i === 0) s = -search(nd, -beta, -alpha, 1, true);
          else {
            s = -search(nd, -alpha - 1, -alpha, 1, false);
            if (s > alpha && !stopFlag) s = -search(nd, -beta, -alpha, 1, true);
          }
          unmakeMove(o, 0);
          if (stopFlag) break;
          R.rootScores[i] = s;
          if (s > alpha) { alpha = s; bestI = i; if (s >= beta) break; }
        }
        if (!stopFlag && asp && (bestI < 0 || alpha >= beta)) {
          // falhou fora da janela: repete com janela inteira
          if (bestI > 0) moveToFront(bestI);
          R.aspOff = true;
          continue;
        }
        if (stopFlag) {
          // iteração parcial: aproveita se um lance já superou os anteriores
          if (bestI > 0 && R.completedDepth > 0) { moveToFront(bestI); R.bestIdx = 0; R.score = alpha; noteBest(); }
          break;
        }
        moveToFront(bestI);
        R.aspOff = false;
        R.bestIdx = 0; R.score = alpha; R.completedDepth = d;
        noteBest();
        // grava na TT a raiz
        const idx = h1 & TT_MASK;
        ttK1[idx] = h1; ttK2[idx] = h2; ttMove[idx] = moveKey(0); ttDepth[idx] = d; ttFlag[idx] = 3 | (ttAge << 2);
        let s = alpha; if (s > MATE_TH) s += 0; ttScore[idx] = s;
        if (R.onIter) R.onIter(info());
        R.depth++;
        if (Math.abs(alpha) > MATE_TH && d > (WIN - Math.abs(alpha)) + 2) { R.depth = R.maxDepth + 1; }
      }
      const finished = R.depth > R.maxDepth || (R.endTime && now() >= R.endTime) || (R.nodeLimit && nodes >= R.nodeLimit);
      if (finished) R.active = false;
      return finished;
    }
    function moveToFront(bi) {
      if (bi <= 0) return;
      for (let k = 0; k < STRIDE; k++) tmpMove[k] = MV[bi * STRIDE + k];
      const ts = R.rootScores[bi];
      for (let j = bi; j > 0; j--) {
        for (let k = 0; k < STRIDE; k++) MV[j * STRIDE + k] = MV[(j - 1) * STRIDE + k];
        R.rootScores[j] = R.rootScores[j - 1];
      }
      for (let k = 0; k < STRIDE; k++) MV[k] = tmpMove[k];
      R.rootScores[0] = ts;
    }
    function noteBest() {
      const k = moveKey(0);
      if (R.lastBestKey && k !== R.lastBestKey) R.bestChanged++;
      R.lastBestKey = k;
    }
    function info() {
      const el = Math.max(1, now() - R.startTime);
      return {
        depth: R.completedDepth, selDepth, score: R.score, nodes, nps: Math.round(nodes * 1000 / el),
        timeMs: Math.round(el), best: R.n > 0 ? moveObj(0) : null, nMoves: R.nAll, bestKey: R.n > 0 ? moveKey(0) : 0, lk: [h1 ^ KCX[kc], h2],
      };
    }

    function think(o) {
      startSearch(o);
      R.onIter = o && o.onIter;
      if (R.n === 0) return { best: null, depth: 0, score: -WIN, nodes: 0, nps: 0, nMoves: 0 };
      stepSearch(0);
      return info();
    }

    // ---- API de posição ----
    function setPosition(board, stm, kcount, prevHashes, plyCount) {
      for (let i = 0; i < 64; i++) b[i] = board[i];
      side = stm; kc = kcount || 0; gamePly = plyCount || 0;
      computeHash();
      hp = 0;
      if (prevHashes) for (const [a, c] of prevHashes) { histH1[hp] = a; histH2[hp] = c; hp++; }
      histH1[hp] = h1; histH2[hp] = h2; hp++;
    }
    function legalMoves(dedupe) {
      const n = genMoves(0, dedupe);
      const out = [];
      for (let i = 0; i < n; i++) out.push(moveObj(i * STRIDE));
      return out;
    }
    // aplica um lance (objeto com from/path) no nível de jogo
    function playMove(m) {
      const n = genMoves(MAXPLY - 1, false);
      const base = (MAXPLY - 1) * MAXMOVES * STRIDE;
      for (let i = 0; i < n; i++) {
        const o = base + i * STRIDE;
        if (MV[o + F_FROM] !== m.from || MV[o + F_TO] !== m.to) continue;
        if (MV[o + F_PRO] !== (m.promo | 0)) continue;
        const nc = MV[o + F_NC];
        if (nc !== m.path.length && !(nc === 0 && m.path.length === 1)) continue;
        let ok = true;
        for (let j = 0; j < nc; j++) if (MV[o + F_PATH + j] !== m.path[j]) { ok = false; break; }
        if (!ok) continue;
        makeMove(o, MAXPLY - 1);
        gamePly++;
        return true;
      }
      return false;
    }
    function perft(depth, ply) {
      ply = ply || 0;
      const n = genMoves(ply, true);
      if (depth === 1) return n;
      let t = 0;
      const base = ply * MAXMOVES * STRIDE;
      for (let i = 0; i < n; i++) { makeMove(base + i * STRIDE, ply); t += perft(depth - 1, ply + 1); unmakeMove(base + i * STRIDE, ply); }
      return t;
    }
    function status() { // fim de jogo no nível da partida
      const s = side > 0 ? 0 : 1, o = 1 - s;
      const pts = [men[0] + 3 * kings[0], men[1] + 3 * kings[1]];
      const byPoints = () => {
        const r = pointsResult(0);
        return r > 0 ? side : (r < 0 ? -side : 0);
      };
      // como o fim por pontos foi decidido: 'pontos', 'damas' (mais damas) ou 'avanço' (pedra mais avançada)
      const tie = pts[0] !== pts[1] ? 'pontos' : kings[0] !== kings[1] ? 'damas' : 'avanço';
      if (kc >= KING_RULE) return { over: true, winner: byPoints(), reason: 'só damas', tie, pts };
      if (repCount() >= 2) return { over: true, winner: byPoints(), reason: 'repetição', tie, pts };
      if (gamePly >= MAX_GAME_PLIES) return { over: true, winner: byPoints(), reason: 'limite de lances', tie, pts };
      const n = genMoves(0, true);
      if (n === 0) return { over: true, winner: -side, reason: (men[s] + kings[s] === 0) ? 'sem peças' : 'sem lance', pts };
      return { over: false, pts, kc };
    }
    function clearTT() { ttK1.fill(0); ttK2.fill(0); ttMove.fill(0); ttDepth.fill(0); ttFlag.fill(0); hist.fill(0); }

    return {
      setPosition, legalMoves, playMove, perft, think, startSearch, stepSearch, info, status, evaluate, evaluateRef, clearTT,
      _chk() { return [sideHasCapture(side) === sideHasCaptureRef(side), sideHasCapture(-side) === sideHasCaptureRef(-side), sideHasQuiet() === sideHasQuietRef()]; },
      get side() { return side; }, get kc() { return kc; }, get hash() { return [h1, h2]; }, get board() { return b; },
      get gamePly() { return gamePly; }, get historyHashes() { const a = []; for (let i = 0; i < hp; i++) a.push([histH1[i], histH2[i]]); return a; },
      setOnIter(f) { R.onIter = f; },
      learnAdd, learnClear, learnDump, learnLoad, get learnCount() { return lCount; },
      learnKey() { return [h1 ^ KCX[kc], h2]; },
      rootMoveKey() { return R.n > 0 ? moveKey(0) : 0; }, stop() { stopFlag = true; }, get searching() { return R.active; },
      weights: W, setWeights,
    };
  }

  function allocTT(bits, shared) {
    const n = 1 << bits;
    const mk = (T, bytes) => shared ? new T(new SharedArrayBuffer(n * bytes)) : new T(n);
    return { k1: mk(Int32Array, 4), k2: mk(Int32Array, 4), mv: mk(Int32Array, 4), sc: mk(Int16Array, 2), dp: mk(Int8Array, 1), fl: mk(Uint8Array, 1) };
  }

  // ---- Partida: histórico de lances, desfazer reconstruindo do início ----
  function createGame(engine, start) {
    const g = {
      startBoard: start ? Int8Array.from(start.board) : initialBoard(),
      startSide: start ? start.side : 1,
      moves: [],
    };
    g.reset = function (stm) { g.startBoard = initialBoard(); g.startSide = stm; g.moves = []; g.sync(); };
    g.sync = function () {
      engine.setPosition(g.startBoard, g.startSide, 0, null, 0);
      for (const m of g.moves) if (!engine.playMove(m)) throw new Error('lance inválido no histórico');
    };
    g.play = function (m) { if (!engine.playMove(m)) return false; g.moves.push(m); return true; };
    g.undo = function () { if (!g.moves.length) return null; const m = g.moves.pop(); g.sync(); return m; };
    g.snapshot = function () { return { board: Array.from(engine.board), side: engine.side, kc: engine.kc, hist: engine.historyHashes.slice(0, -1), ply: engine.gamePly }; };
    g.sync();
    return g;
  }

  function sqName(sq) { return 'abcdefgh'[sq & 7] + ((sq >> 3) + 1); }
  function moveStr(m) { if (!m) return '-'; const sep = m.caps.length ? 'x' : '-'; return sqName(m.from) + sep + m.path.map(sqName).join(sep) + (m.promo ? '(D)' : ''); }

  const Dama = { TUNED_W, createEngine, createGame, initialBoard, allocTT, DEFAULT_W, WIN, MATE_TH, sqName, moveStr, DARK: DARKL };
  if (typeof module !== 'undefined' && module.exports) module.exports = Dama;
  else global.Dama = Dama;
})(typeof self !== 'undefined' ? self : this);
