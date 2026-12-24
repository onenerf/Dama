// Gera a tabela de finais do zero, por análise de trás para a frente: tbgen threads saída (motor/finais.bin, 2 bits por posição, ver tb.h)
#include "tb.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <time.h>
#define POP __builtin_popcount
#define CTZ __builtin_ctz
static u8 *TBT[5][5][5][5];
static int look(const Pos *p) { int q[4]; u32 i = tb_index(p, q); return TBT[q[0]][q[1]][q[2]][q[3]][i]; }
static double wall(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
typedef struct { u32 mm, om; int cls; } MC; // configuração de pedras de uma fatia
static MC *mc; static int nmc, nextc, T, R, changed; static int K[2][4]; static u8 *V[2][2]; static u8 *CV[2]; static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER;
static u32 sub[8][40000]; static int nsub[8];
static void subs(int k) { nsub[k] = 0; if (!k) { sub[k][nsub[k]++] = 0; return; } u64 x = (1u << k) - 1; while (x < (1ull << 32)) { sub[k][nsub[k]++] = (u32)x; u64 c = x & -x, r = x + c; x = (((r ^ x) >> 2) / c) | r; } }
static int adv(u32 mm, u32 om) { int s = 0; for (u32 x = mm; x; x &= x - 1) s += CTZ(x) >> 2; for (u32 x = om; x; x &= x - 1) s += 7 - (CTZ(x) >> 2); return s; }
static void one(const MC *c, int r, int *ch) { // r=0: pontos e conversões; r>0: uma rodada
  const int *k = K[c->cls]; int o = c->cls ^ 1, dummy[4];
  for (int i = 0; i < nsub[k[1]]; i++) { u32 mk = sub[k[1]][i]; if (mk & (c->mm | c->om)) continue;
    for (int j = 0; j < nsub[k[3]]; j++) { u32 ok = sub[k[3]][j]; if (ok & (mk | c->mm | c->om)) continue;
      Pos p = {{c->mm | mk, c->om | ok}, mk | ok, 0, 0, 0}; u32 ix = tb_index(&p, dummy); u8 *out = &V[r & 1][c->cls][ix], *cv = &CV[c->cls][ix];
      Move m[MAXMOVES]; Pos q;
      if (!r) { *out = points(&p) + 1; int n = gen(&p, m), best = 0, quiet = 0;
        for (int x = 0; x < n && best < 2; x++) { if (!m[x].cap && (mk >> m[x].from & 1)) { quiet = 1; continue; } make(&p, &m[x], &q); int v = 2;
            if (q.c[1]) v = 2 - look(&q); if (v > best) best = v; }
        *cv = best | (quiet && best < 2 ? 4 : 0); continue; }
      int best = *cv & 3;
      if (*cv & 4) { int n = gen(&p, m); for (int x = 0; x < n && best < 2; x++) { if (!(mk >> m[x].from & 1)) continue; make(&p, &m[x], &q); int cl[4]; int v = 2 - V[(r - 1) & 1][o][tb_index(&q, cl)]; if (v > best) best = v; } }
      if (V[(r - 1) & 1][c->cls][ix] != best) *ch = 1; *out = best; } }
}
static void *work(void *x) { int ch = 0; for (;;) { pthread_mutex_lock(&mu); int a = nextc; nextc += 4; pthread_mutex_unlock(&mu); if (a >= nmc) break; for (int i = a; i < a + 4 && i < nmc; i++) one(&mc[i], R, &ch); } if (ch) { pthread_mutex_lock(&mu); changed = 1; pthread_mutex_unlock(&mu); } return 0; }
static void run(int r) { R = r; nextc = 0; changed = 0; pthread_t h[16]; for (int i = 0; i < T; i++) pthread_create(&h[i], 0, work, 0); for (int i = 0; i < T; i++) pthread_join(h[i], 0); }
static u32 CBx[33][6];
static u32 unrank(u32 r, int k) { u32 x = 0; for (; k; k--) { int s = k - 1; while (CBx[s + 1][k] <= r) s++; x |= 1u << s; r -= CBx[s][k]; } return x; }
// Posições impossíveis e posições em que quem joga tem captura obrigatória (o motor não as consulta) repetem o valor anterior, para comprimir melhor.
static void pack(const char *file) {
  for (int n = 0; n < 33; n++) { CBx[n][0] = 1; for (int k = 1; k < 6; k++) CBx[n][k] = n ? CBx[n - 1][k - 1] + CBx[n - 1][k] : 0; }
  u8 *out = calloc(1, 1 << 24); u32 n = 0; int last = 2; u64 dc = 0;
  for (int a = 0; a <= 4; a++) for (int b = 0; a + b <= 4; b++) for (int cc = 0; a + b + cc <= 4; cc++) for (int d = 0; a + b + cc + d <= 4; d++) { const u8 *t = TBT[a][b][cc][d]; if (!t) continue; u32 z = tb_size(a, b, cc, d), zd = CBx[32][d], zc = CBx[28][cc], zb = CBx[32][b]; n = (n + 3) & ~3u;
    for (u32 i = 0; i < z; i++, n++) { u32 ok = unrank(i % zd, d), om = unrank(i / zd % zc, cc) << 4, mk = unrank(i / zd / zc % zb, b), mm = unrank(i / zd / zc / zb, a); int care = !((ok & (om | mk | mm)) | (om & (mk | mm)) | (mk & mm)); if (care) { Pos p = {{mm | mk, om | ok}, mk | ok, 0, 0, 0}; int q[4]; if (tb_index(&p, q) != i) abort(); if (has_cap(&p, 0)) care = 0; } if (care) last = t[i]; else dc++; out[n >> 2] |= last << (n & 3) * 2; } }
  if (((n + 3) >> 2) != tb_bytes()) abort(); FILE *o = fopen(file, "wb"); fwrite(out, 1, (n + 3) >> 2, o); fclose(o);
}
int main(int c, char **v) {
  int N = 4; T = atoi(v[1]); dama_init(); tb_init(); for (int k = 0; k <= 4; k++) subs(k); double t0 = wall(); u64 tot = 0, cnt[3] = {0};
  mc = malloc(sizeof(MC) * 1000000ul);
  for (int n = 2; n <= N; n++) for (int m = 0; m <= n; m++) for (int a = 0; a <= m; a++) for (int b = 0; b <= n - m; b++) { int cc = m - a, d = n - m - b; if (!(a + b) || !(cc + d) || TBT[a][b][cc][d]) continue;
    int same = a == cc && b == d; int k0[4] = {a, b, cc, d}, k1[4] = {cc, d, a, b}; memcpy(K[0], k0, 16); memcpy(K[1], k1, 16); u32 sz = tb_size(a, b, cc, d);
    u8 *F[2]; for (int s = 0; s < 2; s++) { if (s && same) { F[1] = F[0]; V[0][1] = V[0][0]; V[1][1] = V[1][0]; CV[1] = CV[0]; } else { F[s] = malloc(sz); memset(F[s], 1, sz); V[0][s] = malloc(sz); V[1][s] = malloc(sz); CV[s] = malloc(sz); } }
    TBT[a][b][cc][d] = F[0]; TBT[cc][d][a][b] = F[1];
    for (int A = 6 * m; A >= 0; A--) { nmc = 0; for (int s = 0; s < (same ? 1 : 2); s++) for (int i = 0; i < nsub[K[s][0]]; i++) { u32 mm = sub[K[s][0]][i]; if (mm >> 28) continue; for (int j = 0; j < nsub[K[s][2]]; j++) { u32 om = sub[K[s][2]][j]; if ((om & 15) || (om & mm) || adv(mm, om) != A) continue; mc[nmc++] = (MC){mm, om, s}; } }
      if (!nmc) continue; if (nmc > 1000000) abort(); run(0); int r; for (r = 1; r <= KING_RULE; r++) { run(r); if (!changed) { break; } } if (r > KING_RULE) r = KING_RULE;
      for (int i = 0; i < nmc; i++) { const int *k = K[mc[i].cls]; for (int x = 0; x < nsub[k[1]]; x++) for (int y = 0; y < nsub[k[3]]; y++) { u32 mk = sub[k[1]][x], ok = sub[k[3]][y]; if ((mk & (ok | mc[i].mm | mc[i].om)) || (ok & (mc[i].mm | mc[i].om))) continue; Pos p = {{mc[i].mm | mk, mc[i].om | ok}, mk | ok, 0, 0, 0}; int q[4]; u32 ix = tb_index(&p, q); int z = V[r & 1][mc[i].cls][ix]; F[mc[i].cls][ix] = z; cnt[z]++; tot++; } } }
    for (int s = 0; s < (same ? 1 : 2); s++) { free(V[0][s]); free(V[1][s]); free(CV[s]); } }
  pack(v[2]); printf("%llu posições: perde %llu empata %llu ganha %llu  %.0fs\n", (unsigned long long)tot, (unsigned long long)cnt[0], (unsigned long long)cnt[1], (unsigned long long)cnt[2], wall() - t0); return 0; }
