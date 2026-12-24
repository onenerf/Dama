// Treinador experimental: grupos de entrada por presença de damas (KB), grupos de saída por damas (OK), padrões locais em cruz (PAT)
// uso: train2 saida épocas lambda lr [--start antigo.f32 | --cont novo.f32] [--keep4 fração] dados.bin...
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <stddef.h>
#include <math.h>
#include <pthread.h>
typedef uint32_t u32; typedef uint64_t u64; typedef uint8_t u8; typedef int16_t i16; typedef int32_t i32;
#ifndef KB
#define KB 1
#endif
#ifndef OK
#define OK 1
#endif
#ifndef PAT
#define PAT 0
#endif
#ifndef KP
#define KP 0
#endif
#ifndef NH
#define NH 128
#endif
// conjuntos de padrões: 1 cruz (18x5), 2 blocos 2x3 (14x6), 3 duas fileiras inteiras (7x8), 4 blocos 4x2 (9x8), 5 blocos 3x2 (18x6), 6 blocos 4x2 sem as colunas do meio (6x8), 7 = cruz com 13 do meio
#define PN_ (PAT == 1 ? 18 : PAT == 2 ? 14 : PAT == 3 ? 7 : PAT == 4 ? 9 : PAT == 5 ? 18 : PAT == 6 ? 6 : PAT == 7 ? 21 : PAT == 8 ? 15 : 0)
#define PC_ (PAT == 1 ? 5 : PAT == 2 || PAT == 5 ? 6 : PAT == 7 ? 4 : 8)
#define PS_ (PC_ == 4 ? 81 : PC_ == 5 ? 243 : PC_ == 6 ? 729 : 6561)
enum { NBASE = 144, NPAT = PN_ * PS_, NPAR_ = KP ? 8192 : 0, NIN = KB * NBASE + NPAT + NPAR_, NPB = 8, NB = NPB * OK, NL2 = 8 };
typedef struct { u32 bm, bk, rm, rk; i16 sc; u8 side, kc, res, ply; u8 pad[2]; } Rec;
typedef struct { float ft[NIN][NH], fb[NH], l1[NB][NL2][2 * NH], b1[NB][NL2], l2[NB][NL2], b2[NB]; } W;
typedef struct { float ft[144][NH], fb[NH], l1[8][NL2][2 * NH], b1[8][NL2], l2[8][NL2], b2[8]; } W0;
#define NP (sizeof(W) / 4)
static W w, m1, m2, g[4]; static Rec *D; static long N, NT; static float lam; static u32 *perm; enum { T = 4 }; static int BS = 8192;
static inline float sig(float x) { return 1 / (1 + expf(-x)); }
static int nbr[32][8]; static int minc; static u32 *cnt;
static void blk(int *n, int r, int c, int h, int w) { int k = 0; for (int i = 0; i < h; i++) for (int j = 0; j < w; j++) nbr[*n][k++] = (r + i) * 4 + c + j; (*n)++; }
static void pinit(void) { int n = 0;
  if (PAT == 1) for (int s = 0; s < 32; s++) { int r = s / 4, c = (s % 4) * 2 + (r & 1); if (r < 1 || r > 6 || c < 1 || c > 6) continue; nbr[n][0] = s; int k = 1; for (int dr = -1; dr < 2; dr += 2) for (int dc = -1; dc < 2; dc += 2) nbr[n][k++] = (r + dr) * 4 + (c + dc) / 2; n++; }
  if (PAT == 2) for (int r = 0; r < 7; r++) for (int c = 0; c < 2; c++) blk(&n, r, c, 2, 3);
  if (PAT == 3) for (int r = 0; r < 7; r++) blk(&n, r, 0, 2, 4);
  if (PAT == 4) for (int r = 0; r < 5; r += 2) for (int c = 0; c < 3; c++) blk(&n, r, c, 4, 2);
  if (PAT == 8) for (int r = 0; r < 5; r++) for (int c = 0; c < 3; c++) blk(&n, r, c, 4, 2);
  if (PAT == 5) for (int r = 0; r < 6; r++) for (int c = 0; c < 3; c++) blk(&n, r, c, 3, 2);
  if (PAT == 6) for (int r = 0; r < 5; r += 2) for (int c = 0; c < 3; c += 2) blk(&n, r, c, 4, 2);
  if (PAT == 7) for (int r = 0; r < 7; r++) for (int c = 0; c < 3; c++) blk(&n, r, c, 2, 2);
  if (n != PN_) { printf("n=%d\n", n); exit(1); }
  double t = 0; int m = 0; for (int s = 0; s < 28; s++) for (int d = 0; d < 2; d++) { int r = s / 4, c = (s % 4) * 2 + (r & 1) + (d ? 1 : -1); if (c < 0 || c > 7) continue; int q = (r + 1) * 4 + c / 2, k = 0; for (int i = 0; i < n; i++) { int h = 0; for (int j = 0; j < PC_; j++) h |= nbr[i][j] == s || nbr[i][j] == q; k += h; } t += k; m++; } printf("padrões mudados por lance simples: %.2f\n", t / m); }
static inline u32 rev(u32 x) { x = __builtin_bswap32(x); x = (x >> 4 & 0x0F0F0F0F) | (x & 0x0F0F0F0F) << 4; x = (x >> 2 & 0x33333333) | (x & 0x33333333) << 2; return (x >> 1 & 0x55555555) | (x & 0x55555555) << 1; }
static int feats(const Rec *r, int persp, int *f) {
  int n = 0; u32 b[4]; if (!persp) { b[0] = r->bm; b[1] = r->bk; b[2] = r->rm; b[3] = r->rk; } else { b[0] = rev(r->rm); b[1] = rev(r->rk); b[2] = rev(r->bm); b[3] = rev(r->bk); }
  int kb = KB == 4 ? (b[1] != 0) + 2 * (b[3] != 0) : 0, o = kb * NBASE;
  for (int t = 0; t < 4; t++) for (u32 x = b[t]; x; x &= x - 1) f[n++] = o + t * 32 + __builtin_ctz(x);
  f[n++] = o + 128 + ((r->kc > 19 ? 19 : r->kc) + 1) / 2;
  if (PAT) for (int i = 0; i < PN_; i++) { int v = 0; for (int k = 0; k < PC_; k++) v = v * 3 + (b[0] >> nbr[i][k] & 1) + 2 * (b[2] >> nbr[i][k] & 1); if (v && (!cnt || cnt[i * PS_ + v] >= (u32)minc)) f[n++] = KB * NBASE + i * PS_ + v; }
  if (KP) for (int j = 0; j < 2; j++) for (u32 k = b[j ? 3 : 1]; k; k &= k - 1) { int ks = __builtin_ctz(k), o = KB * NBASE + NPAT + j * 4096 + ks * 128; // dama (minha/dele) x cada outra peça
    for (int t = 0; t < 4; t++) for (u32 x = b[t]; x; x &= x - 1) { int c = __builtin_ctz(x); if (c == ks) continue; if (!cnt || cnt[o - KB * NBASE + t * 32 + c] >= (u32)minc) f[n++] = o + t * 32 + c; } }
  return n;
}
static inline int bucket(const Rec *r) { int pc = __builtin_popcount(r->bm | r->bk | r->rm | r->rk), bk = (pc - 1) / 3; if (bk > 7) bk = 7; if (OK == 1) return bk; int own = (r->side ? r->rk : r->bk) != 0, op = (r->side ? r->bk : r->rk) != 0; return bk + 8 * (own + 2 * op); }
static u8 *mark[T]; static int *lst[T], nl[T]; static int *rstep; static long *stamp; // linhas de padrões tocadas por cada thread neste lote
static float lastO;
static void fwd(const Rec *r, W *G, double *loss, int id) {
  int f[2][640], n[2]; float a[2 * NH], x[2 * NH], h[NL2], y[NL2]; int bk = bucket(r);
  for (int j = 0; j < 2; j++) { n[j] = feats(r, r->side ^ j, f[j]); float *q = a + j * NH; memcpy(q, w.fb, sizeof w.fb); for (int i = 0; i < n[j]; i++) { const float *v = w.ft[f[j][i]]; for (int k = 0; k < NH; k++) q[k] += v[k]; } }
  for (int i = 0; i < 2 * NH; i++) x[i] = a[i] < 0 ? 0 : a[i] > 1 ? 1 : a[i];
  float o = w.b2[bk];
  for (int k = 0; k < NL2; k++) { float s = w.b1[bk][k]; const float *v = w.l1[bk][k]; for (int i = 0; i < 2 * NH; i++) s += v[i] * x[i]; h[k] = s; y[k] = s < 0 ? 0 : s > 1 ? 1 : s; o += y[k] * w.l2[bk][k]; }
  float p = sig(o), sc = r->sc > 3000 ? 3000 : r->sc < -3000 ? -3000 : r->sc, res = r->side ? 1 - r->res / 2.f : r->res / 2.f;
  float L = abs(r->sc) > 20000 ? 1 : lam, t = L * sig(sc / 42.f) + (1 - L) * res, d = p - t;
  *loss += d * d; if (id < 0) lastO = o; if (!G) return;
  G->b2[bk] += d; float gx[2 * NH]; memset(gx, 0, sizeof gx);
  for (int k = 0; k < NL2; k++) {
    G->l2[bk][k] += d * y[k]; float gh = d * w.l2[bk][k];
    if (h[k] <= 0 && gh > 0) continue; if (h[k] >= 1 && gh < 0) continue; if (h[k] < 0 || h[k] > 1) gh *= 0.05f;
    G->b1[bk][k] += gh; float *q = G->l1[bk][k]; const float *v = w.l1[bk][k]; for (int i = 0; i < 2 * NH; i++) { q[i] += gh * x[i]; gx[i] += gh * v[i]; }
  }
  for (int i = 0; i < 2 * NH; i++) gx[i] = (a[i] > 0 && a[i] < 1) ? gx[i] : gx[i] * 0.02f;
  for (int j = 0; j < 2; j++) { const float *q = gx + j * NH; for (int k = 0; k < NH; k++) G->fb[k] += q[k]; for (int i = 0; i < n[j]; i++) { int z = f[j][i]; float *v = G->ft[z]; if (z >= KB * NBASE && !mark[id][z]) { mark[id][z] = 1; lst[id][nl[id]++] = z; memcpy(v, q, 4 * NH); continue; } for (int k = 0; k < NH; k++) v[k] += q[k]; } }
}
static pthread_barrier_t b0, b1; static long cur; static int mode; static double lossT[T][9]; static long cntT[T][9]; static float LR; static long step; static float WDP = 0;
static void *work(void *x) {
  int id = (int)(long)x;
  for (;;) {
    pthread_barrier_wait(&b0); if (mode < 0) return 0;
    if (mode == 0) { memset(&g[id], 0, sizeof(float) * KB * NBASE * NH); memset(g[id].fb, 0, sizeof(W) - offsetof(W, fb)); for (int i = 0; i < nl[id]; i++) mark[id][lst[id][i]] = 0; nl[id] = 0;
      double l = 0; for (long i = cur + id; i < cur + BS; i += T) fwd(&D[perm[i]], &g[id], &l, id); lossT[id][0] = l; }
    else if (mode == 1) {
      float *W_ = (float *)&w, *A = (float *)&m1, *B = (float *)&m2, *g0 = (float *)&g[0], *g1 = (float *)&g[1], *g2 = (float *)&g[2], *g3 = (float *)&g[3]; float c1 = 1 / (1 - powf(0.9f, step)), c2 = 1 / (1 - powf(0.999f, step)), ib = 1.f / BS, lr = LR;
      long R0[2][2] = {{0, (long)KB * NBASE * NH}, {(long)NIN * NH, NP}};
      for (int z = 0; z < 2; z++) { long len = R0[z][1] - R0[z][0], lo = R0[z][0] + len * id / T, hi = R0[z][0] + len * (id + 1) / T;
        for (long i = lo; i < hi; i++) { float gr = (g0[i] + g1[i] + g2[i] + g3[i]) * ib; A[i] = 0.9f * A[i] + 0.1f * gr; B[i] = 0.999f * B[i] + 0.001f * gr * gr; W_[i] -= lr * (A[i] * c1) / (sqrtf(B[i] * c2) + 1e-8f); } }
      for (int t = 0; t < T; t++) for (int j = 0; j < nl[t]; j++) { int z = lst[t][j]; if (z % T != id || stamp[z] == step) continue; stamp[z] = step; int n = ++rstep[z]; float d1 = n > 100 ? 1 : 1 / (1 - powf(0.9f, n)), d2 = n > 9000 ? 1 : 1 / (1 - powf(0.999f, n)), gr[NH]; memset(gr, 0, sizeof gr);
        for (int u = 0; u < T; u++) if (mark[u][z]) { const float *q = g[u].ft[z]; for (int k = 0; k < NH; k++) gr[k] += q[k]; }
        float *a = m1.ft[z], *b = m2.ft[z], *x = w.ft[z]; for (int k = 0; k < NH; k++) { float q = gr[k] * ib; a[k] = 0.9f * a[k] + 0.1f * q; b[k] = 0.999f * b[k] + 0.001f * q * q; float y = x[k] * (1 - lr * WDP) - lr * (a[k] * d1) / (sqrtf(b[k] * d2) + 1e-8f); x[k] = y > 0.99f ? 0.99f : y < -0.99f ? -0.99f : y; } }
      if (id == 0) { float *q = &w.l1[0][0][0]; for (long i = 0; i < NB * NL2 * 2 * NH; i++) q[i] = q[i] > 0.496f ? 0.496f : q[i] < -0.496f ? -0.496f : q[i]; q = &w.ft[0][0]; for (long i = 0; i < KB * NBASE * NH; i++) q[i] = q[i] > 4 ? 4 : q[i] < -4 ? -4 : q[i]; }
    } else { for (int k = 0; k < 9; k++) lossT[id][k] = 0, cntT[id][k] = 0; for (long i = NT + id; i < N; i += T) { double l = 0; fwd(&D[i], 0, &l, id); int pc = __builtin_popcount(D[i].bm | D[i].bk | D[i].rm | D[i].rk), k = pc <= 4 ? 0 : 1 + (pc - 5) / 4; if (k > 5) k = 5; lossT[id][k] += l; cntT[id][k]++; } }
    pthread_barrier_wait(&b1);
  }
}
static double run(int md) { mode = md; pthread_barrier_wait(&b0); pthread_barrier_wait(&b1); double s = 0; for (int i = 0; i < T; i++) s += lossT[i][0]; return s; }
static void put(FILE *o, float x, float s, int lim, int bytes) { double v = round(x * s); if (lim && v > lim) v = lim; if (lim && v < -lim) v = -lim; i32 z = (i32)v; fwrite(&z, bytes, 1, o); }
static void export(const char *f, int H) { // formato da rede do motor (motor/dama.c: net_load); H >= NH completa com zeros; só com PAT 6 ou sem padrões
  FILE *o = fopen(f, "wb"); static u32 row[NPAT + NPAR_ + 1]; u32 np = 0; for (int i = 0; i < NPAT + NPAR_; i++) { int nz = 0; for (int k = 0; k < NH; k++) nz |= roundf(w.ft[KB * NBASE + i][k] * 128) != 0; if (nz) row[np++] = i; }
  u32 hd[3] = {0x00324E44, H, np}; fwrite(hd, 12, 1, o);
  for (int b = 0; b < 4; b++) for (int i = 0; i < 144; i++) for (int k = 0; k < H; k++) put(o, k < NH ? w.ft[(b % KB) * NBASE + i][k] : 0, 256, 32767, 2);
  for (int k = 0; k < H; k++) put(o, k < NH ? w.fb[k] : 0, 256, 32767, 2);
  for (int b = 0; b < 32; b++) for (int k = 0; k < 8; k++) for (int i = 0; i < 2 * H; i++) put(o, i % H < NH ? w.l1[b % NB][k][i / H * NH + i % H] : 0, 256, 127, 1);
  for (int b = 0; b < 32; b++) for (int k = 0; k < 8; k++) put(o, w.b1[b % NB][k], 65536, 0, 4);
  for (int b = 0; b < 32; b++) for (int k = 0; k < 8; k++) put(o, w.l2[b % NB][k], 256, 32767, 2);
  for (int b = 0; b < 32; b++) put(o, w.b2[b % NB], 65536, 0, 4);
  for (u32 j = 0; j < np; j++) { u32 z = row[j]; if (z >= NPAT) z = z - NPAT + 15 * 6561; else if (PAT == 4) z = (z / 6561 / 3 * 6 + z / 6561 % 3) * 6561 + z % 6561; else if (PAT != 8) exit(1); fwrite(&z, 4, 1, o); } for (u32 j = 0; j < np; j++) for (int k = 0; k < H; k++) put(o, k < NH ? w.ft[KB * NBASE + row[j]][k] : 0, 128, 127, 1);
  printf("%s: %u padrões, %ld bytes\n", f, np, ftell(o)); fclose(o);
}
static float rf(void) { return rand() / (float)RAND_MAX * 2 - 1; }
int main(int c, char **v) {
  const char *out = v[1]; int ep = atoi(v[2]); lam = atof(v[3]); float lr0 = atof(v[4]); const char *st = 0, *ct = 0; long cap = 0; float keep4 = 1; const char *ex = 0, *pr = 0; int exh = NH; pinit(); srand(7);
  for (int i = 5; i < c; i++) { if (!strcmp(v[i], "--start")) { st = v[++i]; continue; } if (!strcmp(v[i], "--cont")) { ct = v[++i]; continue; } if (!strcmp(v[i], "--keep4")) { keep4 = atof(v[++i]); continue; } if (!strcmp(v[i], "--exp")) { ex = v[++i]; exh = atoi(v[++i]); continue; } if (!strcmp(v[i], "--pred")) { pr = v[++i]; continue; } if (!strcmp(v[i], "--minc")) { minc = atoi(v[++i]); continue; } if (!strcmp(v[i], "--wdp")) { WDP = atof(v[++i]); continue; }
    FILE *h = fopen(v[i], "rb"); fseek(h, 0, SEEK_END); long n = ftell(h) / 24; rewind(h); D = realloc(D, (cap + n) * 24); if (fread(D + cap, 24, n, h) != (size_t)n) return 1; fclose(h);
    long k = cap; for (long j = cap; j < cap + n; j++) { int pc = __builtin_popcount(D[j].bm | D[j].bk | D[j].rm | D[j].rk); if (pc <= 4 && keep4 < 1 && rand() / (float)RAND_MAX > keep4) continue; D[k++] = D[j]; } cap = k; }
  N = cap; srand(1);
  // validação: blocos inteiros só do último arquivo não faz sentido comparar entre tamanhos; usa blocos de todo o conjunto
  NT = N - N / 40; if (!pr) { long nv = N - NT, bl = 2000; for (long k = 0; k + bl <= nv; k += bl) { long s = (long)((double)rand() / RAND_MAX * (NT - bl)); for (long i = 0; i < bl; i++) { Rec t = D[s + i]; D[s + i] = D[NT + k + i]; D[NT + k + i] = t; } } }
  if (ct) { FILE *h = fopen(ct, "rb"); if (fread(&w, sizeof w, 1, h) != 1) return 1; fclose(h); }
  else if (st) { static W0 o; FILE *h = fopen(st, "rb"); if (fread(&o, sizeof o, 1, h) != 1) return 1; fclose(h);
    for (int b = 0; b < KB; b++) memcpy(w.ft[b * NBASE], o.ft, sizeof o.ft); memcpy(w.fb, o.fb, sizeof o.fb);
    for (int k = 0; k < OK; k++) for (int b = 0; b < 8; b++) { memcpy(w.l1[k * 8 + b], o.l1[b], sizeof o.l1[b]); memcpy(w.b1[k * 8 + b], o.b1[b], sizeof o.b1[b]); memcpy(w.l2[k * 8 + b], o.l2[b], sizeof o.l2[b]); w.b2[k * 8 + b] = o.b2[b]; } }
  else { float *p = &w.ft[0][0]; for (int i = 0; i < NIN * NH; i++) p[i] = i < KB * NBASE * NH ? (i < NBASE * NH ? rf() * 0.12f : p[i - NBASE * NH]) : 0; for (int k = 0; k < NH; k++) w.fb[k] = 0.3f; for (int b = 0; b < NB; b++) for (int k = 0; k < NL2; k++) { for (int i = 0; i < 2 * NH; i++) w.l1[b][k][i] = b ? w.l1[0][k][i] : rf() * 0.12f; w.b1[b][k] = 0.3f; w.l2[b][k] = b ? w.l2[0][k] : rf(); } }
  if (NPAT + NPAR_ && minc) { u32 *q = calloc(NPAT + NPAR_ + 1, 4); long z = 0, u = 0; for (long i = 0; i < NT; i++) for (int p = 0; p < 2; p++) { int f[640], n = feats(&D[i], p, f); for (int k = 0; k < n; k++) if (f[k] >= KB * NBASE) q[f[k] - KB * NBASE]++; } cnt = q; for (int i = 0; i < NPAT + NPAR_; i++) { z += q[i] > 0; u += q[i] >= (u32)minc; } printf("padrões vistos %ld, usados %ld\n", z, u); }
  if (pr) { FILE *o = fopen(pr, "w"); for (long i = 0; i < N && i < 20000; i++) { double l; fwd(&D[i], 0, &l, -1); fprintf(o, "%.2f\n", lastO * 42); } fclose(o); return 0; }
  perm = malloc(4 * NT); for (long i = 0; i < NT; i++) perm[i] = i;
  for (int t = 0; t < T; t++) { mark[t] = calloc(NIN + 1, 1); lst[t] = calloc(NIN + 1, 4); } rstep = calloc(NIN + 1, 4); stamp = calloc(NIN + 1, 8);
  pthread_barrier_init(&b0, 0, T + 1); pthread_barrier_init(&b1, 0, T + 1); pthread_t th[8]; for (long i = 0; i < T; i++) pthread_create(&th[i], 0, work, (void *)i);
  printf("%ld posições (%ld validação), %ld parâmetros\n", N, N - NT, (long)NP); long tot = ep * (NT / BS);
  for (int e = 0; e <= ep; e++) {
    double L = 0; long nb = NT / BS;
    if (e) { for (long i = NT - 1; i > 0; i--) { long j = (long)(((u64)rand() << 31 | rand()) % (i + 1)); u32 t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
      for (long b = 0; b < nb; b++) { cur = b * BS; L += run(0); step++; float t = (float)step / tot; LR = lr0 * (step < 200 ? step / 200.f : 1) * (0.02f + 0.98f * 0.5f * (1 + cosf(3.14159f * t))); run(1); } }
    if (e % 3 == 0 || e == ep || e == 1) { run(2); double V[6] = {0}, V5 = 0; long C[6] = {0}, C5 = 0; for (int k = 0; k < 6; k++) { for (int i = 0; i < T; i++) V[k] += lossT[i][k], C[k] += cntT[i][k]; if (k) V5 += V[k], C5 += C[k]; }
      printf("época %d treino %.6f | val 5+ peças %.6f | 5-8 %.6f 9-12 %.6f 13-16 %.6f 17-20 %.6f 21+ %.6f\n", e, L / (nb * BS), V5 / C5, V[1] / C[1], V[2] / C[2], V[3] / C[3], V[4] / C[4], V[5] / C[5]); fflush(stdout); }
    FILE *o = fopen(out, "wb"); fwrite(&w, sizeof w, 1, o); fclose(o);
  }
  if (ex) export(ex, exh);
  return 0;
}
