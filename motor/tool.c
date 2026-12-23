// Ferramentas nativas: perft, conferência com o motor JS, auto-jogo para treino, torneios paralelos.
#include "dama.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <math.h>
#include <time.h>
static const char *PN[NPAR] = {"RFP_D","RFP_M","PC_D","PC_M","LMR_A","LMR_B","LMP","FUT_M","IIR","SE","THREAT","ASP","REP2","HISTR","FUT_D","PC_R","KCKEY","LMR_PV","SE_M","CH","TM","TMN","TMC","TM2"};
static Engine *eng_new(int bits) {
  Engine *e = aligned_alloc(64, (sizeof(Engine) + 63) & ~63ul); memset(e, 0, sizeof *e);
  e->ttMask = (1u << bits) - 1; e->tt = aligned_alloc(64, sizeof(TTB) << bits); memset(e->tt, 0, sizeof(TTB) << bits); eng_defaults(e); return e;
}
static void eng_clear(Engine *e) { memset(e->tt, 0, sizeof(TTB) * (e->ttMask + 1ul)); memset(e->hist, 0, sizeof e->hist); memset(e->chist, 0, sizeof e->chist); }
static Net *load_net(const char *f) { if (!f || !strcmp(f, "-")) return 0; Net *n = aligned_alloc(64, (sizeof(Net) + 63) & ~63ul); FILE *h = fopen(f, "rb"); if (!h || fread(n, 1, NET_FILE, h) < NET_FILE - 63) { fprintf(stderr, "rede %s inválida\n", f); exit(1); } fclose(h); net_prepare(n); return n; }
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
int main(int c, char **v) {
  dama_init();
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
    MA a = {{load_net(v[2]), load_net(v[4])}, {v[3], v[5]}, 0, 0, atoi(v[6]), 16}; if (v[7][0] == 'n') a.nodes = atoi(v[7] + 1); else a.ms = atof(v[7]);
    int T = c > 8 ? atoi(v[8]) : 4, next = 0; a.seed = c > 9 ? strtoull(v[9], 0, 10) : 1; int *res = calloc(a.pairs * 2, 4); pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; u64 nn[2] = {0}; double dep[2] = {0}; long cnt[2] = {0}; a.next = &next; a.res = res; a.mu = &mu; a.nn = nn; a.dep = dep; a.cnt = cnt;
    pthread_t th[16]; double t = wall(); for (int i = 0; i < T; i++) pthread_create(&th[i], 0, match_thread, &a); for (int i = 0; i < T; i++) pthread_join(th[i], 0);
    int w = 0, d = 0, l = 0; double s1 = 0, s2 = 0; for (int i = 0; i < a.pairs; i++) { double x = 0; for (int k = 0; k < 2; k++) { int r = res[i * 2 + k]; if (r > 0) w++; else if (r < 0) l++; else d++; x += (r + 1) / 2.0; } x /= 2; s1 += x; s2 += x * x; }
    double m = s1 / a.pairs, sd = sqrt((s2 / a.pairs - m * m) / a.pairs); 
#define ELO(p) ((p) <= 0.0005 ? -999. : (p) >= 0.9995 ? 999. : -400 * log10(1 / (p) - 1))
    printf("+%d =%d -%d  %.1f%%  Elo %+.0f [%+.0f %+.0f]  prof %.1f/%.1f  nós/lance %.0fk/%.0fk  %.0fs\n", w, d, l, m * 100, ELO(m), ELO(m - 1.96 * sd), ELO(m + 1.96 * sd), dep[0] / cnt[0], dep[1] / cnt[1], nn[0] / 1e3 / cnt[0], nn[1] / 1e3 / cnt[1], wall() - t); return 0; }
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
