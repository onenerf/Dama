// Treina a rede (Adam, 4 threads). uso: train saida.net épocas lambda lr dados.bin[...]   (lambda = peso da nota da busca; 1-lambda = resultado)
// opção: --start rede.f32 (pesos em ponto flutuante salvos junto: saida.net.f32)
#include "dama.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <pthread.h>
typedef struct { u32 bm, bk, rm, rk; i16 sc; u8 side, kc, res, ply; u8 pad[2]; } Rec;
typedef struct { float ft[NIN][NH], fb[NH], l1[NB][NL2][2 * NH], b1[NB][NL2], l2[NB][NL2], b2[NB]; } W;
#define NP (sizeof(W) / 4)
static W w, m1, m2, g[8]; static Rec *D; static long N, NT; static float lam = 0.6f; static u32 *perm; static int T = 4, BS = 8192;
static inline float sig(float x) { return 1 / (1 + expf(-x)); }
static int feats(const Rec *r, int persp, int *f) { // persp 0 pretas, 1 vermelhas
  int n = 0; u32 b[4] = {r->bm, r->bk, r->rm, r->rk};
  for (int t = 0; t < 4; t++) for (u32 x = b[t]; x; x &= x - 1) { int s = __builtin_ctz(x); f[n++] = persp ? (t ^ 2) * 32 + 31 - s : t * 32 + s; }
  f[n++] = 128 + ((r->kc > 19 ? 19 : r->kc) + 1) / 2; return n;
}
static float fwd(const Rec *r, int mirror, W *G, float *loss) { // mirror não usado (regras não são simétricas na horizontal: a grande diagonal só existe de um lado)
  int f[2][40], n[2]; float a[2 * NH], x[2 * NH], h[NL2], y[NL2];
  int pc = __builtin_popcount(r->bm | r->bk | r->rm | r->rk), bk = (pc - 1) / 3; if (bk > NB - 1) bk = NB - 1;
  for (int j = 0; j < 2; j++) { n[j] = feats(r, r->side ^ j, f[j]); float *q = a + j * NH; memcpy(q, w.fb, sizeof w.fb); for (int i = 0; i < n[j]; i++) { const float *v = w.ft[f[j][i]]; for (int k = 0; k < NH; k++) q[k] += v[k]; } }
  for (int i = 0; i < 2 * NH; i++) x[i] = a[i] < 0 ? 0 : a[i] > 1 ? 1 : a[i];
  float o = w.b2[bk];
  for (int k = 0; k < NL2; k++) { float s = w.b1[bk][k]; const float *v = w.l1[bk][k]; for (int i = 0; i < 2 * NH; i++) s += v[i] * x[i]; h[k] = s; y[k] = s < 0 ? 0 : s > 1 ? 1 : s; o += y[k] * w.l2[bk][k]; }
  float p = sig(o), sc = r->sc > 3000 ? 3000 : r->sc < -3000 ? -3000 : r->sc, res = r->side ? 1 - r->res / 2.f : r->res / 2.f;
  float L = abs(r->sc) > 20000 ? 1 : lam, t = L * sig(sc / 42.f) + (1 - L) * res, d = p - t;
  *loss += d * d;
  if (!G) return o;
  float go = d; // entropia cruzada
  G->b2[bk] += go; float gx[2 * NH]; memset(gx, 0, sizeof gx);
  for (int k = 0; k < NL2; k++) {
    G->l2[bk][k] += go * y[k]; float gh = go * w.l2[bk][k];
    if (h[k] <= 0 && gh > 0) continue; if (h[k] >= 1 && gh < 0) continue; if (h[k] < 0 || h[k] > 1) gh *= 0.05f; // deixa neurônios saturados voltarem
    G->b1[bk][k] += gh; float *q = G->l1[bk][k]; const float *v = w.l1[bk][k]; for (int i = 0; i < 2 * NH; i++) { q[i] += gh * x[i]; gx[i] += gh * v[i]; }
  }
  for (int i = 0; i < 2 * NH; i++) gx[i] = (a[i] > 0 && a[i] < 1) ? gx[i] : gx[i] * 0.02f;
  for (int j = 0; j < 2; j++) { const float *q = gx + j * NH; for (int k = 0; k < NH; k++) G->fb[k] += q[k]; for (int i = 0; i < n[j]; i++) { float *v = G->ft[f[j][i]]; for (int k = 0; k < NH; k++) v[k] += q[k]; } }
  return o;
}
static int mh = NH, ml = NL2; static void mask(void) { if (mh < NH) { for (int i = 0; i < NIN; i++) for (int k = mh; k < NH; k++) w.ft[i][k] = 0; for (int k = mh; k < NH; k++) w.fb[k] = 0; for (int b = 0; b < NB; b++) for (int k = 0; k < NL2; k++) for (int i = 0; i < 2 * NH; i++) if (i % NH >= mh) w.l1[b][k][i] = 0; } for (int b = 0; b < NB; b++) for (int k = ml; k < NL2; k++) w.l2[b][k] = 0; }
static pthread_barrier_t b0, b1; static long cur; static int mode; static double lossT[8]; static float LR; static long step;
static void *work(void *x) {
  int id = (int)(long)x;
  for (;;) {
    pthread_barrier_wait(&b0); if (mode < 0) return 0;
    if (mode == 0) { memset(&g[id], 0, sizeof(W)); float l = 0; for (long i = cur + id; i < cur + BS; i += T) fwd(&D[perm[i]], 0, &g[id], &l); lossT[id] = l; }
    else if (mode == 1) { // Adam por fatia de parâmetros
      long lo = NP * id / T, hi = NP * (id + 1) / T; float *W_ = (float *)&w, *A = (float *)&m1, *B = (float *)&m2; float c1 = 1 - powf(0.9f, step), c2 = 1 - powf(0.999f, step), ib = 1.f / BS;
      for (long i = lo; i < hi; i++) { float gr = 0; for (int t = 0; t < T; t++) gr += ((float *)&g[t])[i]; gr *= ib; A[i] = 0.9f * A[i] + 0.1f * gr; B[i] = 0.999f * B[i] + 0.001f * gr * gr; W_[i] -= LR * (A[i] / c1) / (sqrtf(B[i] / c2) + 1e-8f); }
      if (id == 0) { float *q = &w.l1[0][0][0]; for (long i = 0; i < NB * NL2 * 2 * NH; i++) q[i] = q[i] > 0.496f ? 0.496f : q[i] < -0.496f ? -0.496f : q[i]; /* cabe em 8 bits (127/256) */ q = &w.ft[0][0]; for (long i = 0; i < NIN * NH; i++) q[i] = q[i] > 4 ? 4 : q[i] < -4 ? -4 : q[i]; }
    } else { double s = 0; for (long i = NT + id; i < N; i += T) { float l = 0; fwd(&D[i], 0, 0, &l); s += l; } lossT[id] = s; }
    pthread_barrier_wait(&b1);
  }
}
static double run(int md) { mode = md; pthread_barrier_wait(&b0); pthread_barrier_wait(&b1); double s = 0; for (int i = 0; i < T; i++) s += lossT[i]; return s; }
static i32 q(float x, float s, int lim) { float v = roundf(x * s); if (lim && v > lim) v = lim; if (lim && v < -lim) v = -lim; return (i32)v; }
static void save(const char *f) {
  static Net n; memset(&n, 0, sizeof n);
  for (int i = 0; i < NIN; i++) for (int k = 0; k < NH; k++) n.ft[i][k] = q(w.ft[i][k], QA, 32767);
  for (int k = 0; k < NH; k++) n.fb[k] = q(w.fb[k], QA, 32767);
  for (int b = 0; b < NB; b++) { for (int k = 0; k < NL2; k++) { for (int i = 0; i < 2 * NH; i++) n.l1[b][k][i] = q(w.l1[b][k][i], QB, 32767); n.b1[b][k] = q(w.b1[b][k], QA * QB, 0); n.l2[b][k] = q(w.l2[b][k], QB, 32767); } n.b2[b] = q(w.b2[b], QA * QB, 0); }
  FILE *o = fopen(f, "wb"); fwrite(&n, offsetof(Net, b2) + sizeof n.b2, 1, o); fclose(o); char z[300]; snprintf(z, 300, "%s.f32", f); o = fopen(z, "wb"); fwrite(&w, sizeof w, 1, o); fclose(o);
}
static float rf(void) { return rand() / (float)RAND_MAX * 2 - 1; }
int main(int c, char **v) {
  const char *out = v[1]; int ep = atoi(v[2]); lam = atof(v[3]); float lr0 = atof(v[4]); const char *st = 0; long cap = 0;
  for (int i = 5; i < c; i++) { if (!strcmp(v[i], "--start")) { st = v[++i]; continue; } if (!strcmp(v[i], "--nh")) { mh = atoi(v[++i]); continue; } if (!strcmp(v[i], "--nl")) { ml = atoi(v[++i]); continue; } FILE *h = fopen(v[i], "rb"); fseek(h, 0, SEEK_END); long n = ftell(h) / 24; rewind(h); D = realloc(D, (cap + n) * 24); if (fread(D + cap, 24, n, h) != (size_t)n) return 1; cap += n; fclose(h); }
  N = cap; srand(1);
  // validação: blocos inteiros (partidas diferentes do treino)
  NT = N - N / 40; { long nv = N - NT, bl = 2000; for (long k = 0; k + bl <= nv; k += bl) { long s = (long)((double)rand() / RAND_MAX * (NT - bl)); for (long i = 0; i < bl; i++) { Rec t = D[s + i]; D[s + i] = D[NT + k + i]; D[NT + k + i] = t; } } }
  if (st) { FILE *h = fopen(st, "rb"); if (fread(&w, sizeof w, 1, h) != 1) return 1; fclose(h); }
  else { float *p = &w.ft[0][0]; for (int i = 0; i < NIN * NH; i++) p[i] = rf() * 0.12f; for (int k = 0; k < NH; k++) w.fb[k] = 0.3f; for (int b = 0; b < NB; b++) for (int k = 0; k < NL2; k++) { for (int i = 0; i < 2 * NH; i++) w.l1[b][k][i] = b ? w.l1[0][k][i] : rf() * 0.12f; w.b1[b][k] = 0.3f; w.l2[b][k] = b ? w.l2[0][k] : rf(); } }
  mask(); perm = malloc(4 * NT); for (long i = 0; i < NT; i++) perm[i] = i;
  pthread_barrier_init(&b0, 0, T + 1); pthread_barrier_init(&b1, 0, T + 1); pthread_t th[8]; for (long i = 0; i < T; i++) pthread_create(&th[i], 0, work, (void *)i);
  printf("%ld posições (%ld validação), %ld parâmetros\n", N, N - NT, (long)NP); long tot = ep * (NT / BS);
  for (int e = 0; e < ep; e++) {
    for (long i = NT - 1; i > 0; i--) { long j = (long)(((u64)rand() << 31 | rand()) % (i + 1)); u32 t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    double L = 0; long nb = NT / BS; for (long b = 0; b < nb; b++) { cur = b * BS; L += run(0); step++; float t = (float)step / tot; LR = lr0 * (step < 200 ? step / 200.f : 1) * (0.02f + 0.98f * 0.5f * (1 + cosf(3.14159f * t))); run(1); mask(); }
    double V = run(2); if (e % 5 == 4 || e == ep - 1 || e == 0) printf("época %d treino %.6f validação %.6f\n", e + 1, L / (nb * BS), V / (N - NT)); fflush(stdout); save(out);
  }
  return 0;
}
