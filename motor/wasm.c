// Interface WebAssembly do motor. Cada worker tem o seu "T" (busca + pilha); rede, tabela e memória aprendida
// podem ser compartilhadas entre workers quando a memória é compartilhada (SharedArrayBuffer).
#include "dama.h"
#include "tb.h"
#define X(n) __attribute__((export_name(#n)))
extern u8 __heap_base; static u32 top;
typedef struct { Engine E; i32 io[64]; } T;
static Net N; static u64 LK[65536 + 4]; static i16 LS[65536 + 4]; static u8 LD[65536 + 4]; static int lcount, useNet; static TTB *TB; static u32 TM;
static void *alloc(u32 n) { if (!top) top = ((u32)&__heap_base + 63) & ~63u; u32 p = top, nt = (top + n + 63) & ~63u, need = (nt + 65535) >> 16, have = __builtin_wasm_memory_size(0); if (need > have && __builtin_wasm_memory_grow(0, need - have) == (__SIZE_TYPE__)-1) return 0; top = nt; return (void *)p; }
// rede: a tela copia o arquivo para w_netbuf(tamanho) e chama w_init(bits, tamanho); tamanho 0 = avaliação manual
static u8 *NB_; X(w_netbuf) u8 *w_netbuf(u32 n) { return NB_ = alloc(n); }
X(w_init) int w_init(int bits, u32 nl) { // uma vez por memória; 0 = sem memória, -1 = rede inválida
  dama_init(); useNet = nl > 0; if (nl && !net_load(&N, NB_, nl)) return -1; for (; bits >= 10; bits--) { TB = alloc(sizeof(TTB) << bits); if (TB) break; }
  if (!TB) return 0; TM = (1u << bits) - 1; return bits;
}
// tabela de finais: a tela copia os dados para w_tbbuf e avisa com w_tbon (só então a busca passa a usá-la)
static u8 *TBB; X(w_tbsize) u32 w_tbsize(void) { tb_init(); return tb_bytes(); }
X(w_tbbuf) u8 *w_tbbuf(void) { if (!TBB) TBB = alloc(tb_bytes()); return TBB; }
X(w_tbon) void w_tbon(int on) { __atomic_store_n(&TBD, on ? TBB : 0, __ATOMIC_SEQ_CST); }
X(w_stack) u32 w_stack(u32 n) { u32 p = (u32)alloc(n); return p ? p + n : 0; }
X(w_thread) T *w_thread(void) { T *t = alloc(sizeof(T)); if (!t) return 0; eng_defaults(&t->E); t->E.net = useNet ? &N : 0; t->E.lk = LK; t->E.ls = LS; t->E.ld = LD; t->E.tt = TB; t->E.ttMask = TM; return t; }
static volatile i32 STOPW; // muda quando a tela pede para parar (memória compartilhada)
X(w_stopw) volatile i32 *w_stopw(void) { return &STOPW; }
X(w_gen) void w_gen(T *t, i32 g) { t->E.stopw = &STOPW; t->E.stopgen = g; }
X(w_io) i32 *w_io(T *t) { return t->io; }
X(w_clear) void w_clear(T *t) { u64 *p = (u64 *)TB; for (u32 i = 0; i < (TM + 1) * 8; i++) p[i] = 0; Engine *e = &t->E; for (int s = 0; s < 2; s++) for (int a = 0; a < 32; a++) for (int b = 0; b < 32; b++) { e->hist[s][a][b] = 0; for (int c = 0; c < 32; c++) e->chist[s][a][b][c] = e->chist2[s][a][b][c] = 0; } for (int s = 0; s < 2; s++) for (int a = 0; a < CK; a++) e->corr[s][a] = 0; }
X(w_par) void w_par(T *t, int i, int v) { if (i >= 0 && i < NPAR) t->E.par[i] = v; }
X(w_hist0) void w_hist0(T *t) { t->E.hp = 0; }
X(w_hist) void w_hist(T *t, u32 lo, u32 hi) { if (t->E.hp < 900) t->E.hk[t->E.hp++] = (u64)hi << 32 | lo; }
// io: 0 pretas 1 vermelhas 2 damas 3 lado 4 contador 5 nº do lance
X(w_pos) void w_pos(T *t) { i32 *io = t->io; Pos p; p.c[0] = io[0]; p.c[1] = io[1]; p.k = io[2]; p.side = io[3]; p.kc = io[4]; set_root(&t->E, &p, io[5]); }
X(w_start) void w_start(T *t, double ms, double nodes, int maxd, int k, int n) { t->E.lcount = lcount; start_search(&t->E, ms, (u64)nodes, maxd, k, n); }
X(w_skip) void w_skip(T *t, int d) { if (t->E.active) t->E.depth += d; } // threads auxiliares começam em outra profundidade
X(w_step) int w_step(T *t, double ms) { return step_search(&t->E, ms); }
// io: 0 prof 1 prof. seletiva 2 nota 3 de 4 para 5 promove 6 capturadas(máscara) 7 nº de lances 8 lances nesta parte 9/10 chave 11/12 nós
X(w_info) void w_info(T *t) { Engine *e = &t->E; i32 *io = t->io; const Move *m = &e->mv[MAXPLY][0]; u64 k = e->pos[0].key; io[0] = e->done; io[1] = e->selDepth; io[2] = e->score; io[3] = m->from; io[4] = m->to; io[5] = m->promo; io[6] = m->cap; io[7] = e->nAll; io[8] = e->n; io[9] = (u32)k; io[10] = k >> 32; io[11] = (u32)e->nodes; io[12] = e->nodes >> 32; io[13] = e->stable; io[14] = e->drop; io[15] = e->eff; }
X(w_eval) int w_eval(T *t) { t->E.accOk[0] = 0; return t->E.net ? nn_eval(&t->E, 0) : hc_eval(&t->E.pos[0]); }
X(w_perft) double w_perft(T *t, int d) { return (double)perft(&t->E.pos[0], d); }
X(w_lclear) void w_lclear(void) { for (int i = 0; i < 65540; i++) LD[i] = 0; lcount = 0; }
X(w_ladd) void w_ladd(u32 lo, u32 hi, int sc, int dp) {
  if (dp <= 0) return; if (dp > 100) dp = 100; u64 k = (u64)hi << 32 | lo; int fr = -1, wi = -1, wd = 999;
  for (int j = 0; j < 4; j++) { int i = (lo + j) & 0xFFFF; if (LD[i] && LK[i] == k) { if (dp >= LD[i]) { LS[i] = sc; LD[i] = dp; } return; } if (!LD[i]) { if (fr < 0) fr = i; } else if (LD[i] < wd) { wd = LD[i]; wi = i; } }
  int i = fr; if (i < 0) { if (dp < wd) return; i = wi; } else lcount++;
  LK[i] = k; LS[i] = sc; LD[i] = dp;
}
