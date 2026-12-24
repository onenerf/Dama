// Ferramentas nativas: perft, conferência com o motor JS, auto-jogo para treino, torneios paralelos.
#include "dama.h"
#include "tb.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <math.h>
#include <time.h>
static const char *PN[NPAR] = {"RFP_D","RFP_M","PC_D","PC_M","LMR_A","LMR_B","LMP","FUT_M","IIR","SE","THREAT","ASP","REP2","HISTR","FUT_D","PC_R","KCKEY","LMR_PV","SE_M","CH","TM","TMN","TMC","TM2","CORR","CH2","SE2","NEG","NMP","RAZ","RFPT","HPR","LMRT","CAPX","PROX","TTPV","DEEP","CUTC","HB","LMRA","TB","TMD","TMH","LCUT","LIMP","LKIL","SE_D"};
static Engine *eng_new(int bits) {
  Engine *e = aligned_alloc(64, (sizeof(Engine) + 63) & ~63ul); memset(e, 0, sizeof *e);
  e->ttMask = (1u << bits) - 1; e->tt = aligned_alloc(64, sizeof(TTB) << bits); memset(e->tt, 0, sizeof(TTB) << bits); eng_defaults(e); return e;
}
static void eng_clear(Engine *e) { memset(e->tt, 0, sizeof(TTB) * (e->ttMask + 1ul)); memset(e->hist, 0, sizeof e->hist); memset(e->chist, 0, sizeof e->chist); memset(e->chist2, 0, sizeof e->chist2); memset(e->corr, 0, sizeof e->corr); }
static Net *load_net(const char *f) { if (!f || !strcmp(f, "-")) return 0; Net *n = aligned_alloc(64, (sizeof(Net) + 63) & ~63ul); FILE *h = fopen(f, "rb"); u8 *b = malloc(1 << 24); u32 l = h ? fread(b, 1, 1 << 24, h) : 0; if (!net_load(n, b, l)) { fprintf(stderr, "rede %s inválida\n", f); exit(1); } fclose(h); free(b); return n; }
static void set_opts(Engine *e, const char *o) { // "RFP_D=6,RFP_M=60"
  char b[512]; strncpy(b, o ? o : "", 511); b[511] = 0;
  for (char *t = strtok(b, ","); t; t = strtok(0, ",")) { char *q = strchr(t, '='); if (!q) continue; *q = 0; int ok = 0; for (int i = 0; i < NPAR; i++) if (!strcmp(PN[i], t)) { e->par[i] = atoi(q + 1); ok = 1; } if (!ok) { fprintf(stderr, "opção %s?\n", t); exit(1); } }
}
static inline u32 rn(u64 *s) { *s ^= *s << 13; *s ^= *s >> 7; *s ^= *s << 17; return (u32)(*s >> 20); }
static double wall(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
#include <time.h>

typedef struct { u32 bm, bk, rm, rk; i16 sc; u8 side, kc, res, ply; u8 pad[2]; } Rec; // 24 bytes; res: 2 pretas, 1 empate, 0 vermelhas

// ---- auto-jogo ----
typedef struct { int id, games, nodes, bits; const Net *net; const char *opt; FILE *out; pthread_mutex_t *mu; int *done; u64 seed; } GA;
static void *gen_thread(void *x) {
  GA *a = x; Engine *e = eng_new(a->bits); e->net = a->net; set_opts(e, a->opt); u64 s = a->seed + a->id * 0x9E3779B97F4A7C15ull + 88172645463325252ull; for (int i = 0; i < 20; i++) rn(&s);
  Rec *r = malloc(sizeof(Rec) * 256); u64 *hk = malloc(8 * 256);
  for (;;) {
    pthread_mutex_lock(a->mu); int g = (*a->done)++; pthread_mutex_unlock(a->mu); if (g >= a->games) break;
    if (g % 5000 == 0) fprintf(stderr, "%d\n", g);
    Pos p; initial(&p, rn(&s) & 1); int nr = 0, nk = 0, w = 0, nOpen = 4 + rn(&s) % 9, ply = 0; Move m[MAXMOVES];
    int late = rn(&s) % 3 == 0 ? nOpen + rn(&s) % 40 : -1; // às vezes um lance ao acaso no meio, para variar as posições
    for (;; ply++) {
      memcpy(e->hk, hk, nk * 8); e->hp = nk; set_root(e, &p, ply); if (game_over(e, &w)) break;
      if (TBD && !p.kc && __builtin_popcount(p.c[0] | p.c[1]) <= TB_MAX && !has_cap(&p, p.side)) { int v = tb_probe(&p); w = v == 1 ? 0 : (v == 2) == (p.side == 0) ? 1 : -1; break; } // resultado exato pela tabela de finais
      hk[nk++] = p.key; int n = gen(&p, m), pick;
      if (ply < nOpen || ply == late) pick = rn(&s) % n;
      else if (n == 1) pick = 0;
      else {
        start_search(e, 0, a->nodes + rn(&s) % (a->nodes / 4 + 1), 60, 0, 1); step_search(e, 0);
        Move b = e->mv[MAXPLY][0]; int sc = e->score; pick = 0; for (int i = 0; i < n; i++) if (m[i].from == b.from && m[i].to == b.to && m[i].cap == b.cap) pick = i;
        if (!has_cap(&p, p.side) && nr < 250) { u32 k = p.k; r[nr++] = (Rec){p.c[0] & ~k, p.c[0] & k, p.c[1] & ~k, p.c[1] & k, sc, p.side, p.kc, 0, ply, {0, 0}}; }
        if (abs(sc) > MATE_TH) { w = (sc > 0) == (p.side == 0) ? 1 : -1; break; } // resultado provado
      }
      Pos q; make(&p, &m[pick], &q); p = q;
    }
    for (int i = 0; i < nr; i++) r[i].res = w + 1;
    pthread_mutex_lock(a->mu); fwrite(r, sizeof(Rec), nr, a->out); pthread_mutex_unlock(a->mu);
  }
  return 0;
}
// ---- torneio ----
typedef struct { const Net *n[2]; const char *o[2]; double ms; int nodes, pairs, bits; int *next; int *res; pthread_mutex_t *mu; u64 seed; u64 *nn; double *dep; long *cnt; } MA;
static void *match_thread(void *x) {
  MA *a = x; Engine *e[2]; for (int i = 0; i < 2; i++) { e[i] = eng_new(a->bits); e[i]->net = a->n[i]; set_opts(e[i], a->o[i]); }
  Engine *j = eng_new(12);
  for (;;) {
    pthread_mutex_lock(a->mu); int t = (*a->next)++; pthread_mutex_unlock(a->mu); if (t >= a->pairs) break;
    u64 s = a->seed + t * 0x9E3779B97F4A7C15ull + 1234567; for (int i = 0; i < 20; i++) rn(&s);
    Pos st; int nOpen; // abertura ao acaso, equilibrada
    for (;;) { initial(&st, rn(&s) & 1); nOpen = 6 + rn(&s) % 4; int ok = 1; Move m[MAXMOVES]; for (int i = 0; i < nOpen; i++) { int n = gen(&st, m); if (!n) { ok = 0; break; } Pos q; make(&st, &m[rn(&s) % n], &q); st = q; }
      if (!ok || has_cap(&st, st.side) || has_cap(&st, st.side ^ 1)) continue;
      eng_clear(e[0]); e[0]->hp = 0; set_root(e[0], &st, nOpen); start_search(e[0], 0, 60000, 60, 0, 1); step_search(e[0], 0); if (abs(e[0]->score) < 35) break; }
    for (int c = 0; c < 2; c++) { // c: cor do motor 0
      eng_clear(e[0]); eng_clear(e[1]); Pos p = st; static __thread u64 hk[300]; int nk = 0, w = 0;
      for (int ply = nOpen;; ply++) {
        memcpy(j->hk, hk, nk * 8); j->hp = nk; set_root(j, &p, ply); if (game_over(j, &w)) break;
        hk[nk++] = p.key; Move m[MAXMOVES]; int n = gen(&p, m); Move b = m[0];
        if (n > 1) { int k = (p.side == c) ? 0 : 1; Engine *g = e[k]; memcpy(g->hk, hk, (nk - 1) * 8); g->hp = nk - 1; set_root(g, &p, ply); start_search(g, a->ms, g->par[P_TMC] ? (u64)g->par[P_TMC] * 1000 : a->nodes, 99, 0, 1); step_search(g, 0); b = g->mv[MAXPLY][0]; pthread_mutex_lock(a->mu); a->nn[k] += g->nodes; a->dep[k] += g->done; a->cnt[k]++; pthread_mutex_unlock(a->mu); }
        Pos q; make(&p, &b, &q); p = q;
      }
      a->res[t * 2 + c] = c == 0 ? w : -w;
    }
  }
  return 0;
}
// ---- ajuste automático dos parâmetros da busca (SPSA) ----
// spsa rede pares nós threads semente "NOME:início:passo:mín:máx,..." : cada par joga (valor + passo) x (valor - passo) e anda na direção de quem venceu
typedef struct { int idx; double v, c, lo, hi; } SP;
typedef struct { const Net *n; SP *p; int np, pairs, nodes, bits; int *next; double *acc; pthread_mutex_t *mu; u64 seed; double R; } SA;
static double play_pair(Engine *e[2], Engine *j, u64 s, int nodes) { // pontos do motor 0 (0..2) numa abertura ao acaso, cores trocadas
  Pos st; int nOpen; double tot = 0;
  for (;;) { initial(&st, rn(&s) & 1); nOpen = 6 + rn(&s) % 4; int ok = 1; Move m[MAXMOVES]; for (int i = 0; i < nOpen; i++) { int n = gen(&st, m); if (!n) { ok = 0; break; } Pos q; make(&st, &m[rn(&s) % n], &q); st = q; }
    if (!ok || has_cap(&st, st.side) || has_cap(&st, st.side ^ 1)) continue;
    eng_clear(e[0]); e[0]->hp = 0; set_root(e[0], &st, nOpen); start_search(e[0], 0, 20000, 60, 0, 1); step_search(e[0], 0); if (abs(e[0]->score) < 35) break; }
  for (int c = 0; c < 2; c++) {
    eng_clear(e[0]); eng_clear(e[1]); Pos p = st; u64 hk[300]; int nk = 0, w = 0;
    for (int ply = nOpen;; ply++) {
      memcpy(j->hk, hk, nk * 8); j->hp = nk; set_root(j, &p, ply); if (game_over(j, &w)) break;
      if (TBD && !p.kc && __builtin_popcount(p.c[0] | p.c[1]) <= TB_MAX && !has_cap(&p, p.side)) { int v = tb_probe(&p); w = v == 1 ? 0 : (v == 2) == (p.side == 0) ? 1 : -1; break; }
      hk[nk++] = p.key; Move m[MAXMOVES]; int n = gen(&p, m); Move b = m[0];
      if (n > 1) { Engine *g = e[(p.side == c) ? 0 : 1]; memcpy(g->hk, hk, (nk - 1) * 8); g->hp = nk - 1; set_root(g, &p, ply); start_search(g, 0, nodes, 99, 0, 1); step_search(g, 0); b = g->mv[MAXPLY][0]; if (abs(g->score) > MATE_TH) { w = (g->score > 0) == (p.side == 0) ? 1 : -1; break; } }
      Pos q; make(&p, &b, &q); p = q;
    }
    tot += ((c == 0 ? w : -w) + 1) / 2.0;
  }
  return tot;
}
static void *spsa_thread(void *x) {
  SA *a = x; Engine *e[2], *j = eng_new(4); for (int i = 0; i < 2; i++) { e[i] = eng_new(a->bits); e[i]->net = a->n; }
  for (;;) {
    int d[32]; double v[32]; pthread_mutex_lock(a->mu); int t = (*a->next)++; for (int i = 0; i < a->np; i++) v[i] = a->p[i].v; pthread_mutex_unlock(a->mu); if (t >= a->pairs) return 0;
    u64 s = a->seed + t * 0x9E3779B97F4A7C15ull + 777; for (int i = 0; i < 20; i++) rn(&s); double fr = (double)t / a->pairs, ck = pow((t + 1.0) / a->pairs, -0.101), rk = a->R * pow((0.1 + 1) / (0.1 + fr), 0.602);
    for (int i = 0; i < a->np; i++) { SP *p = &a->p[i]; d[i] = rn(&s) & 1 ? 1 : -1; for (int k = 0; k < 2; k++) { double y = v[i] + (k ? -1 : 1) * d[i] * p->c * ck; y = y < p->lo ? p->lo : y > p->hi ? p->hi : y; e[k]->par[p->idx] = (int)floor(y + (rn(&s) % 1000) / 1000.0); } }
    double r = play_pair(e, j, s, a->nodes) - 1; // -1..1
    pthread_mutex_lock(a->mu); for (int i = 0; i < a->np; i++) { SP *p = &a->p[i]; p->v += rk * r * d[i] * p->c * ck; p->v = p->v < p->lo ? p->lo : p->v > p->hi ? p->hi : p->v; }
    if ((t + 1) % (a->pairs / 20 + 1) == 0) { printf("%d:", t + 1); for (int i = 0; i < a->np; i++) printf(" %s=%.1f", PN[a->p[i].idx], a->p[i].v); printf("\n"); fflush(stdout); }
    pthread_mutex_unlock(a->mu);
  }
}
// ---- livro de aberturas ----
// Expansão por custo: expande primeiro as posições a que se chega com menos erro dos dois lados; a nota sobe dos filhos para os pais.
typedef struct { Pos p; int ply, nch, ch[MAXMOVES], sc, dep, best, open; double cost; Move bm; } BN;
typedef struct { BN *n; int *job, njob; int *next; pthread_mutex_t *mu; Engine *e; u64 nodes; } BA;
static void *book_thread(void *x) {
  BA *a = x; Engine *e = a->e;
  for (;;) {
    pthread_mutex_lock(a->mu); int i = (*a->next)++; pthread_mutex_unlock(a->mu); if (i >= a->njob) return 0;
    BN *b = &a->n[a->job[i]]; e->hp = 0; set_root(e, &b->p, b->ply); start_search(e, 0, a->nodes, 60, 0, 1);
    if (e->n == 0) { b->sc = -WIN; b->dep = 60; b->open = 0; } else if (e->n == 1) { b->bm = e->mv[MAXPLY][0]; b->sc = INF_; } else { step_search(e, 0); b->sc = e->score; b->dep = e->done; b->bm = e->mv[MAXPLY][0]; }
  }
}
static int book_key(const Move *m) { return (int)((u32)(m->from | m->to << 5 | m->promo << 10) | ((m->cap * 0x9E3779B1u) >> 12) << 11); }
static Pos book_flip(const Pos *p) { Pos q = *p; u32 r[2], k = 0; for (int s = 0; s < 2; s++) { r[s] = 0; for (u32 x = p->c[s]; x; x &= x - 1) r[s] |= 1u << (31 - __builtin_ctz(x)); } for (u32 x = p->k; x; x &= x - 1) k |= 1u << (31 - __builtin_ctz(x)); q.c[0] = r[1]; q.c[1] = r[0]; q.k = k; q.side ^= 1; q.key = pos_key(&q); return q; }
static void book(int c, char **v) { // book rede nós posições threads saída.json penalidade_por_lance
  Net *net = load_net(v[2]); u64 nodes = atoll(v[3]); int maxN = atoi(v[4]), T = atoi(v[5]); double pen = c > 7 ? atof(v[7]) : 4; BN *n = calloc(maxN + 5000, sizeof(BN)); int N = 1, *job = malloc(4 * 100000), nj; double t0 = wall();
  Engine *e[16]; for (int i = 0; i < T; i++) { e[i] = eng_new(i ? 4 : 21); e[i]->net = net; if (i) { e[i]->tt = e[0]->tt; e[i]->ttMask = e[0]->ttMask; } }
  initial(&n[0].p, 0); n[0].p.key = pos_key(&n[0].p); n[0].open = 1; job[0] = 0; nj = 1; double tp = t0;
  for (;;) {
    int next = 0; pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; pthread_t th[16]; BA a[16];
    for (int i = 0; i < T; i++) { a[i] = (BA){n, job, nj, &next, &mu, e[i], nodes}; pthread_create(&th[i], 0, book_thread, &a[i]); } for (int i = 0; i < T; i++) pthread_join(th[i], 0);
    // sobe as notas (filho tem sempre um lance a mais) e desce os custos
    int mp = 0; for (int i = 0; i < N; i++) { if (n[i].ply > mp) mp = n[i].ply; n[i].cost = 1e9; } n[0].cost = 0;
    for (int d = mp; d >= 0; d--) for (int i = 0; i < N; i++) if (n[i].ply == d && n[i].nch) { int b = -INF_, bi = 0, md = 99; for (int k = 0; k < n[i].nch; k++) { BN *q = &n[n[i].ch[k]]; if (q->sc == INF_) continue; if (-q->sc > b) { b = -q->sc; bi = k; } if (q->dep < md) md = q->dep; } if (b > -INF_) { Move m[MAXMOVES]; gen(&n[i].p, m); n[i].sc = b; n[i].best = bi; n[i].bm = m[bi]; if (md < 99) n[i].dep = md + 1; } }
    for (int d = 0; d <= mp; d++) for (int i = 0; i < N; i++) if (n[i].ply == d && n[i].nch) for (int k = 0; k < n[i].nch; k++) { BN *q = &n[n[i].ch[k]]; double l = q->sc == INF_ ? 0 : n[i].sc + q->sc; double z = n[i].cost + l + (n[i].nch > 1 ? pen : 0); if (z < q->cost) q->cost = z; }
    if (wall() - tp > 60 || N >= maxN) { tp = wall(); fprintf(stderr, "%d posições, nota inicial %d, prof. do livro %d, %.0fs\n", N, n[0].sc, mp, tp - t0); }
    if (N >= maxN) break;
    nj = 0;
    for (int r = 0; r < 4 * T && N < maxN; r++) { // próximas a expandir
      int b = -1; for (int i = 0; i < N; i++) if (n[i].open && !n[i].nch && n[i].cost < 1e8 && (n[i].sc == INF_ || abs(n[i].sc) < 400) && (b < 0 || n[i].cost < n[b].cost)) b = i; if (b < 0) break;
      Move m[MAXMOVES]; int k = gen(&n[b].p, m); n[b].nch = k; n[b].open = 0; if (!k) continue;
      for (int j = 0; j < k; j++) { Pos q; make(&n[b].p, &m[j], &q); int f = -1; for (int i = 0; i < N; i++) if (n[i].p.key == q.key && n[i].ply == n[b].ply + 1 && n[i].p.kc == q.kc) { f = i; break; } if (f < 0) { f = N++; n[f].p = q; n[f].ply = n[b].ply + 1; n[f].open = 1; job[nj++] = f; } n[b].ch[j] = f; }
    }
    if (!nj) break;
  }
  FILE *o = fopen(v[6], "w"); int w = 0, ds = 0; fputc('[', o);
  for (int i = 0; i < N; i++) if (n[i].sc != INF_ && n[i].dep >= 10 && n[i].p.kc == 0) for (int f = 0; f < 2; f++) { // cada posição vale também com as cores trocadas (tabuleiro girado)
    Pos q = n[i].p; Move m = n[i].bm; if (f) { q = book_flip(&q); m.from = 31 - m.from; m.to = 31 - m.to; u32 z = 0; for (u32 x = m.cap; x; x &= x - 1) z |= 1u << (31 - __builtin_ctz(x)); m.cap = z; } q.key = pos_key(&q);
    fprintf(o, "%s%d,%d,%d,%d,%d", w++ ? "," : "", (i32)(u32)q.key, (i32)(q.key >> 32), n[i].sc, n[i].dep > 60 ? 60 : n[i].dep, book_key(&m)); ds += n[i].dep; }
  fputc(']', o); fclose(o); printf("%d entradas, profundidade média %.1f, %.0fs\n", w, (double)ds / (w ? w : 1), wall() - t0);
}
int main(int c, char **v) {
  dama_init();
  if (getenv("TB")) { // tabela de finais (motor/finais.bin)
    tb_init(); u8 *b = malloc(tb_bytes()); FILE *f = fopen(getenv("TB"), "rb"); if (!f || fread(b, 1, tb_bytes(), f) != tb_bytes()) return 1; fclose(f); TBD = b; }
  if (c > 1 && !strcmp(v[1], "tbcheck")) { // tbcheck rede n nós: posições ao acaso com 3 ou 4 peças; o que a busca prova sem a tabela tem de bater com ela
    Engine *e = eng_new(17); e->net = load_net(v[2]); u64 s = 77; int nn = 0, pr = 0, bad = 0, N = atoi(v[3]);
    while (nn < N) { Pos p = {{0, 0}, 0, rn(&s) & 1, 0, 0}; int k = 3 + (rn(&s) & 1); for (int i = 0; i < k; i++) { int q = rn(&s) & 31, sd = i < 2 ? i : rn(&s) & 1, kg = rn(&s) & 1; if ((p.c[0] | p.c[1]) >> q & 1 || (!kg && (sd ? q < 4 : q > 27))) { i--; continue; } p.c[sd] |= 1u << q; if (kg) p.k |= 1u << q; }
      p.key = pos_key(&p); Move m[MAXMOVES]; if (gen(&p, m) < 2 || has_cap(&p, p.side)) continue; nn++; e->par[P_TB] = 0; eng_clear(e); e->hp = 0; set_root(e, &p, 0); start_search(e, 0, atoi(v[4]), 60, 0, 1); step_search(e, 0); int t = tb_probe(&p); if (abs(e->score) > MATE_TH) { pr++; if (t != (e->score > 0 ? 2 : 0)) { if (bad++ < 5) printf("dif: tabela %d busca %d  pretas %x vermelhas %x damas %x lado %d\n", t, e->score, p.c[0], p.c[1], p.k, p.side); } } }
    printf("%d posições, %d provadas pela busca, %d diferenças\n", nn, pr, bad); return bad > 0; }
  if (c > 1 && !strcmp(v[1], "perft")) { Pos p; initial(&p, 0); for (int d = 1; d <= atoi(v[2]); d++) { double t = wall(); u64 n = perft(&p, d); printf("perft %d: %llu  %.0fms\n", d, (unsigned long long)n, (wall() - t) * 1e3); } return 0; }
  if (c > 1 && !strcmp(v[1], "check")) { // stdin: 32 chars lado kc | perft1 perft3 eval hashlo hashhi pontos
    char b[64]; int sd, kc, p1, p3, evj, h1, h2, pt, bad = 0, n = 0; 
    while (scanf("%63s %d %d %d %d %d %d %d %d", b, &sd, &kc, &p1, &p3, &evj, &h1, &h2, &pt) == 9) {
      Pos p = {{0, 0}, 0, sd < 0, kc, 0}; for (int i = 0; i < 32; i++) { if (b[i] == 'b' || b[i] == 'B') p.c[0] |= 1u << i; if (b[i] == 'r' || b[i] == 'R') p.c[1] |= 1u << i; if (b[i] == 'B' || b[i] == 'R') p.k |= 1u << i; }
      p.key = pos_key(&p); int a1 = perft(&p, 1), a3 = perft(&p, 3), e = hc_eval(&p), q = points(&p);
      int hb = (u32)p.key != (u32)h1 || (u32)(p.key >> 32) != (u32)h2; n++;
      if (a1 != p1 || a3 != p3 || abs(e - evj) > 1 || hb || q != pt) { if (bad++ < 5) printf("dif %s %d %d: %d/%d %d/%d %d/%d hash%d pts %d/%d\n", b, sd, kc, a1, p1, a3, p3, e, evj, hb, q, pt); }
    }
    printf("%d posições, %d diferenças\n", n, bad); return bad > 0; }
  if (c > 1 && !strcmp(v[1], "bench")) { Net *n = load_net(c > 2 ? v[2] : 0); Engine *e = eng_new(17); e->net = n; set_opts(e, c > 3 ? v[3] : ""); double ms = c > 4 ? atof(v[4]) : 2000;
    u64 s = 42; double dsum = 0; u64 nsum = 0; double tt = 0; for (int i = 0; i < 6; i++) { Pos p; initial(&p, 0); Move m[MAXMOVES]; for (int j = 0; j < 10 + i * 4; j++) { int k = gen(&p, m); Pos q; make(&p, &m[rn(&s) % k], &q); p = q; } eng_clear(e); e->hp = 0; set_root(e, &p, 0); start_search(e, ms, 0, 99, 0, 1); step_search(e, 0); double el = now_ms() - e->t0; printf("prof %d sel %d nota %d nós %llu  %.2f Mnós/s\n", e->done, e->selDepth, e->score, (unsigned long long)e->nodes, e->nodes / el / 1e3); dsum += e->done; nsum += e->nodes; tt += el; }
    printf("média prof %.1f  %.2f Mnós/s\n", dsum / 6, nsum / tt / 1e3); return 0; }
  if (c > 1 && !strcmp(v[1], "gen")) { // gen jogos nós saída rede opções threads
    int games = atoi(v[2]), nodes = atoi(v[3]), T = c > 7 ? atoi(v[7]) : 4, done = 0; pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; FILE *o = fopen(v[4], "wb"); pthread_t th[16]; GA a[16]; const Net *n = load_net(c > 5 ? v[5] : 0);
    double t = wall(); for (int i = 0; i < T; i++) { a[i] = (GA){i, games, nodes, 14, n, c > 6 ? v[6] : "", o, &mu, &done, (u64)time(0) * 1000003}; pthread_create(&th[i], 0, gen_thread, &a[i]); } for (int i = 0; i < T; i++) pthread_join(th[i], 0);
    printf("%d partidas, %ld posições, %.0fs\n", games, ftell(o) / 24, wall() - t); fclose(o); return 0; }
  if (c > 1 && !strcmp(v[1], "match")) { // match redeA opA redeB opB pares ms|nNós threads semente
    MA a = {{load_net(v[2]), load_net(v[4])}, {v[3], v[5]}, 0, 0, atoi(v[6]), getenv("BITS") ? atoi(getenv("BITS")) : 16}; if (v[7][0] == 'n') a.nodes = atoi(v[7] + 1); else a.ms = atof(v[7]);
    int T = c > 8 ? atoi(v[8]) : 4, next = 0; a.seed = c > 9 ? strtoull(v[9], 0, 10) : 1; int *res = calloc(a.pairs * 2, 4); pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; u64 nn[2] = {0}; double dep[2] = {0}; long cnt[2] = {0}; a.next = &next; a.res = res; a.mu = &mu; a.nn = nn; a.dep = dep; a.cnt = cnt;
    pthread_t th[16]; double t = wall(); for (int i = 0; i < T; i++) pthread_create(&th[i], 0, match_thread, &a); for (int i = 0; i < T; i++) pthread_join(th[i], 0);
    int w = 0, d = 0, l = 0; double s1 = 0, s2 = 0; for (int i = 0; i < a.pairs; i++) { double x = 0; for (int k = 0; k < 2; k++) { int r = res[i * 2 + k]; if (r > 0) w++; else if (r < 0) l++; else d++; x += (r + 1) / 2.0; } x /= 2; s1 += x; s2 += x * x; }
    double m = s1 / a.pairs, sd = sqrt((s2 / a.pairs - m * m) / a.pairs); 
#define ELO(p) ((p) <= 0.0005 ? -999. : (p) >= 0.9995 ? 999. : -400 * log10(1 / (p) - 1))
    printf("+%d =%d -%d  %.1f%%  Elo %+.0f [%+.0f %+.0f]  prof %.1f/%.1f  nós/lance %.0fk/%.0fk  %.0fs\n", w, d, l, m * 100, ELO(m), ELO(m - 1.96 * sd), ELO(m + 1.96 * sd), dep[0] / cnt[0], dep[1] / cnt[1], nn[0] / 1e3 / cnt[0], nn[1] / 1e3 / cnt[1], wall() - t); return 0; }
  if (c > 4 && !strcmp(v[1], "evrec")) { // evrec rede dados n: avaliação de cada posição do arquivo; confere a soma incremental num passeio ao acaso
    Engine *e = eng_new(4); e->net = load_net(v[2]); FILE *f = fopen(v[3], "rb"); Rec r; u64 s = 5; int bad = 0, nw = 0;
    for (int i = 0; i < atoi(v[4]) && fread(&r, 24, 1, f) == 1; i++) { Pos p = {{r.bm | r.bk, r.rm | r.rk}, r.bk | r.rk, r.side, r.kc, 0}; p.key = pos_key(&p); e->hp = 0; set_root(e, &p, 0); printf("%d\n", nn_eval(e, 0));
      for (int k = 1; k < 40; k++) { Move m[MAXMOVES]; int n = gen(&e->pos[k - 1], m); if (!n) break; make(&e->pos[k - 1], &m[rn(&s) % n], &e->pos[k]); e->accOk[k] = 0; if (rn(&s) % 3 == 0) continue; int a = nn_eval(e, k); Pos t = e->pos[k]; i16 sv[2][NH]; memcpy(sv, e->acc[k], sizeof sv); u8 ok0 = e->accOk[0]; static Engine *z; if (!z) { z = eng_new(4); z->net = e->net; } z->hp = 0; z->pos[0] = t; z->accOk[0] = 0; (void)ok0; nw++; if (nn_eval(z, 0) != a || memcmp(sv, z->acc[0], sizeof sv)) bad++; } }
    fprintf(stderr, "%d avaliações incrementais, %d diferentes de refazer do zero\n", nw, bad); return bad > 0; }
  if (c > 7 && !strcmp(v[1], "spsa")) {
    static SP p[32]; int np = 0, next = 0, T = atoi(v[5]); char b[2048]; strncpy(b, v[7], 2047); for (char *t = strtok(b, ","); t; t = strtok(0, ",")) { char nm[32]; SP *q = &p[np]; if (sscanf(t, "%31[^:]:%lf:%lf:%lf:%lf", nm, &q->v, &q->c, &q->lo, &q->hi) != 5) return 1; q->idx = -1; for (int i = 0; i < NPAR; i++) if (!strcmp(PN[i], nm)) q->idx = i; if (q->idx < 0) { printf("%s?\n", nm); return 1; } np++; }
    pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; SA a = {load_net(v[2]), p, np, atoi(v[3]), atoi(v[4]), 15, &next, 0, &mu, strtoull(v[6], 0, 10), c > 8 ? atof(v[8]) : 0.02}; pthread_t th[16]; double t = wall(); for (int i = 0; i < T; i++) pthread_create(&th[i], 0, spsa_thread, &a); for (int i = 0; i < T; i++) pthread_join(th[i], 0);
    printf("final: "); for (int i = 0; i < np; i++) printf("%s%s=%.0f", i ? "," : "", PN[p[i].idx], p[i].v); printf("   %.0fs\n", wall() - t); return 0; }
  if (c > 6 && !strcmp(v[1], "book")) { book(c, v); return 0; }
  if (c > 1 && !strcmp(v[1], "stab")) { // stab rede nós refnós k n < posições: iterações de cada posição + perda de cada lance que foi o melhor em algum momento
    Net *n = load_net(v[2]); Engine *e = eng_new(19), *r = eng_new(19); e->net = r->net = n; u64 lim = atoll(v[3]), rl = atoll(v[4]); int K = atoi(v[5]), NN = atoi(v[6]), id = 0; char b[64]; int sd, kc, ply;
    for (; scanf("%63s %d %d %d", b, &sd, &kc, &ply) == 4; id++) { if (id % NN != K) continue;
      Pos p = {{0, 0}, 0, sd < 0, kc, 0}; for (int i = 0; i < 32; i++) { if (b[i] == 'b' || b[i] == 'B') p.c[0] |= 1u << i; if (b[i] == 'r' || b[i] == 'R') p.c[1] |= 1u << i; if (b[i] == 'B' || b[i] == 'R') p.k |= 1u << i; }
      eng_clear(e); e->hp = 0; set_root(e, &p, ply); start_search(e, 0, lim, 1, 0, 1); if (e->n < 2) continue; Move seen[32]; int sv[32], ns = 0;
      for (int d = 1; d < 60; d++) { e->maxDepth = d; e->active = 1; step_search(e, 0); if (e->done < d) break; Move m = e->mv[MAXPLY][0]; int j; for (j = 0; j < ns; j++) if (seen[j].from == m.from && seen[j].to == m.to && seen[j].cap == m.cap) break;
        if (j == ns && ns < 32) { seen[ns] = m; sv[ns++] = INF_; }
        printf("I %d %d %d %llu %d %d %d %d %d\n", id, e->n, d, (unsigned long long)e->nodes, j, e->score, e->eff, e->stable, e->drop); if (abs(e->score) > MATE_TH) break; }
      for (int j = 0; j < ns; j++) { Pos q; make(&p, &seen[j], &q); eng_clear(r); r->hp = 0; set_root(r, &p, ply); set_root(r, &q, ply + 1); int w, s; if (game_over(r, &w)) s = -w * (q.side ? -1 : 1) * WIN; else { Move mm[MAXMOVES]; if (gen(&q, mm) == 1) { Pos q2; make(&q, &mm[0], &q2); set_root(r, &q2, ply + 2); if (game_over(r, &w)) s = w * (q2.side ? -1 : 1) * WIN; else { start_search(r, 0, rl, 60, 0, 1); if (r->n == 1) s = INF_; else { step_search(r, 0); s = r->score; } } } else { start_search(r, 0, rl, 60, 0, 1); step_search(r, 0); s = -r->score; } } printf("M %d %d %d\n", id, j, s); }
      fflush(stdout); }
    return 0; }
  printf("uso: tool perft|check|bench|gen|match\n"); return 1;
}
