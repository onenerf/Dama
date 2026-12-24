#include "dama.h"
#include "tb.h"
#ifdef __wasm__
__attribute__((import_module("env"), import_name("now"))) extern double js_now(void);
double now_ms(void) { return js_now(); }
__attribute__((import_module("env"), import_name("iter"))) extern void js_iter(void);
void *memset(void *d, int c, __SIZE_TYPE__ n) { u8 *p = d; while (n--) *p++ = c; return d; }
void *memcpy(void *d, const void *s, __SIZE_TYPE__ n) { u8 *p = d; const u8 *q = s; while (n--) *p++ = *q++; return d; }
#else
#include <string.h>
#include <time.h>
double now_ms(void) { struct timespec t; clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }
#endif

#define EVEN 0x0F0F0F0Fu
#define ODD 0xF0F0F0F0u
#define COL0 0x01010101u
#define COL7 0x80808080u
static inline u32 NE(u32 x) { return ((x & EVEN) << 4) | ((x & ODD & ~COL7) << 5); }
static inline u32 NW(u32 x) { return ((x & EVEN & ~COL0) << 3) | ((x & ODD) << 4); }
static inline u32 SE(u32 x) { return ((x & EVEN) >> 4) | ((x & ODD & ~COL7) >> 3); }
static inline u32 SW(u32 x) { return ((x & EVEN & ~COL0) >> 5) | ((x & ODD) >> 4); }
#define CTZ __builtin_ctz
#define CLZ __builtin_clz
#define POP __builtin_popcount

static signed char NX[32][4];             // vizinha: 0 NE 1 NW 2 SE 3 SW
static u32 RAYM[32][4];                   // raio completo
static u32 CONEB[32], CONER[32], BEHB[32], BEHR[32];
static u64 Z[32][4], ZS, KCX[64];         // Z: 0 pedra preta, 1 dama preta, 2 pedra vermelha, 3 dama vermelha
static u32 prs;
static u32 prng(void) { prs += 0x6D2B79F5u; u32 t = (prs ^ prs >> 15) * (1 | prs); t = (t + (t ^ t >> 7) * (61 | t)) ^ t; return t ^ t >> 14; }
static double lnx(double x) { double y = 0; while (x > 2.718281828) { x /= 2.718281828; y++; } double t = (x - 1) / (x + 1), t2 = t * t; return y + 2 * t * (1 + t2 / 3 + t2 * t2 / 5 + t2 * t2 * t2 / 7); }

static void lmr_table(Engine *e, int a, int b) { for (int d = 0; d < 64; d++) for (int i = 0; i < 64; i++) e->lmr[d][i] = (d < 2 || i < 1) ? 0 : (int)(a / 100.0 * 1024 + lnx(d) * lnx(i) * 1024 * 100.0 / b); }
static const int DR[4] = {1, 1, -1, -1}, DC[4] = {1, -1, 1, -1};
static u8 TSH[NTL]; static uint16_t TOF[32]; // deslocamento de cada bloco 4x2; blocos de cada casa
static uint16_t T3[256], T3R[256]; // desenho de 8 casas em base 3 (e girado)
void dama_init(void) {
  static volatile int ok; if (ok) return;
  for (int s = 0; s < 32; s++) {
    int r = s >> 2, c = (s & 3) * 2 + (r & 1);
    for (int d = 0; d < 4; d++) {
      int rr = r + DR[d], cc = c + DC[d]; NX[s][d] = -1; RAYM[s][d] = 0;
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) NX[s][d] = rr * 4 + cc / 2;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) { RAYM[s][d] |= 1u << (rr * 4 + cc / 2); rr += DR[d]; cc += DC[d]; }
    }
    CONEB[s] = CONER[s] = 0;
    for (int t = 0; t < 32; t++) { int rt = t >> 2, ct = (t & 3) * 2 + (rt & 1), dc = ct > c ? ct - c : c - ct; if (rt > r && dc <= rt - r) CONEB[s] |= 1u << t; if (rt < r && dc <= r - rt) CONER[s] |= 1u << t; }
    BEHB[s] = SE(1u << s) | SW(1u << s); BEHR[s] = NE(1u << s) | NW(1u << s);
  }
  for (int t = 0; t < NTL; t++) { TSH[t] = t / 3 * 4 + t % 3; for (int s = 0; s < 32; s++) if ((0x3333u << TSH[t]) >> s & 1) TOF[s] |= 1 << t; }
  for (int b = 0; b < 256; b++) { int v = 0, w = 0; for (int k = 0; k < 8; k++) { v = v * 3 + (b >> k & 1); w = w * 3 + (b >> (7 - k) & 1); } T3[b] = v; T3R[b] = w; }
  // mesmas chaves do motor em JS (memória aprendida compatível)
  static u32 Z1[320], Z2[320]; prs = 0x9E3779B9u;
  for (int i = 0; i < 320; i++) { Z1[i] = prng(); Z2[i] = prng(); }
  u32 a = prng(), b = prng(); ZS = (u64)b << 32 | a;
  for (int i = 1; i < 64; i++) KCX[i] = prng();
  static const int code[4] = {3, 4, 1, 0};
  for (int s = 0; s < 32; s++) { int r = s >> 2, sq = r * 8 + (s & 3) * 2 + (r & 1); for (int t = 0; t < 4; t++) { int i = sq * 5 + code[t]; Z[s][t] = (u64)Z2[i] << 32 | Z1[i]; } }
  ok = 1;
}
u64 pos_key(const Pos *p) {
  u64 h = p->side ? ZS : 0;
  for (int s = 0; s < 32; s++) { u32 b = 1u << s; if (p->c[0] & b) h ^= Z[s][(p->k & b) != 0]; else if (p->c[1] & b) h ^= Z[s][2 + ((p->k & b) != 0)]; }
  return h;
}
void initial(Pos *p, int side) { p->c[0] = 0xFFF; p->c[1] = 0xFFF00000u; p->k = 0; p->side = side; p->kc = 0; p->key = pos_key(p); }

// ---------- lances ----------
static inline int king_dir(u32 occ, u32 opp, int s, int d) { // casa inimiga capturável na direção d, ou -1
  u32 r = RAYM[s][d] & occ; if (!r) return -1;
  int e = d < 2 ? CTZ(r) : 31 - CLZ(r);
  if (!(opp >> e & 1)) return -1;
  int t = NX[e][d]; if (t < 0 || (occ >> t & 1)) return -1;
  return e;
}
int has_cap(const Pos *p, int s) {
  u32 me = p->c[s], op = p->c[s ^ 1], occ = me | op, em = ~occ, m = me & ~p->k;
  if (m & (SW(SW(em) & op) | SE(SE(em) & op) | NW(NW(em) & op) | NE(NE(em) & op))) return 1;
  for (u32 k = me & p->k; k; k &= k - 1) { int q = CTZ(k); for (int d = 0; d < 4; d++) if (king_dir(occ, op, q, d) >= 0) return 1; }
  return 0;
}
int has_quiet(const Pos *p) {
  u32 me = p->c[p->side], em = ~(p->c[0] | p->c[1]), k = me & p->k, f, b;
  f = p->side ? me : k; b = p->side ? k : me; // pretas sobem
  if ((NE(b) | NW(b)) & em) return 1;
  return ((SE(f) | SW(f)) & em) != 0;
}
typedef struct { u32 occ, opp; Move *o; int n, mx, from, promoRow; u32 cap; int nc; } G;
static void addcap(G *g, int to, int promo) {
  if (g->nc < g->mx) return;
  if (g->nc > g->mx) { g->mx = g->nc; g->n = 0; }
  for (int j = 0; j < g->n; j++) { Move *m = &g->o[j]; if (m->from == g->from && m->to == to && m->cap == g->cap && m->promo == promo) return; }
  if (g->n >= MAXMOVES) return;
  Move *m = &g->o[g->n++]; m->from = g->from; m->to = to; m->promo = promo; m->nc = g->nc; m->cap = g->cap;
}
static int kcan(G *g, int s) { for (int d = 0; d < 4; d++) { int e = king_dir(g->occ, g->opp, s, d); if (e >= 0 && !(g->cap >> e & 1)) return 1; } return 0; }
static void kcap(G *g, int s) {
  for (int d = 0; d < 4; d++) {
    int e = king_dir(g->occ, g->opp, s, d); if (e < 0 || (g->cap >> e & 1)) continue;
    g->cap |= 1u << e; g->nc++;
    int any = 0;
    for (int t = NX[e][d]; t >= 0 && !(g->occ >> t & 1); t = NX[t][d]) if (kcan(g, t)) { any = 1; kcap(g, t); }
    if (!any) for (int t = NX[e][d]; t >= 0 && !(g->occ >> t & 1); t = NX[t][d]) addcap(g, t, 0);
    g->cap &= ~(1u << e); g->nc--;
  }
}
static void mcap(G *g, int s) {
  int any = 0;
  for (int d = 0; d < 4; d++) {
    int e = NX[s][d]; if (e < 0 || !(g->opp >> e & 1) || (g->cap >> e & 1)) continue;
    int t = NX[e][d]; if (t < 0 || (g->occ >> t & 1)) continue;
    any = 1; g->cap |= 1u << e; g->nc++;
    if ((t >> 2) == g->promoRow) addcap(g, t, 1); // chegou à última fileira: vira dama e a jogada termina, mesmo que a dama pudesse comer mais
    else mcap(g, t);
    g->cap &= ~(1u << e); g->nc--;
  }
  if (!any && g->nc) addcap(g, s, 0);
}
int gen(const Pos *p, Move *o) {
  int s = p->side; u32 me = p->c[s], op = p->c[s ^ 1], occ = me | op, em = ~occ, men = me & ~p->k, kings = me & p->k;
  if (has_cap(p, s)) {
    G g = {occ, op, o, 0, 1, 0, s ? 0 : 7, 0, 0};
    u32 mc = men & (SW(SW(em) & op) | SE(SE(em) & op) | NW(NW(em) & op) | NE(NE(em) & op));
    for (u32 x = mc | kings; x; x &= x - 1) { int q = CTZ(x); g.from = q; g.occ = occ & ~(1u << q); if (kings >> q & 1) kcap(&g, q); else mcap(&g, q); }
    return g.n;
  }
  int n = 0, pr = s ? 0 : 7, d0 = s ? 2 : 0;
  for (u32 x = men; x; x &= x - 1) { int q = CTZ(x); for (int d = d0; d < d0 + 2; d++) { int t = NX[q][d]; if (t >= 0 && (em >> t & 1)) o[n++] = (Move){q, t, (t >> 2) == pr, 0, 0}; } }
  for (u32 x = kings; x; x &= x - 1) { int q = CTZ(x); for (int d = 0; d < 4; d++) for (int t = NX[q][d]; t >= 0 && (em >> t & 1) && n < MAXMOVES; t = NX[t][d]) o[n++] = (Move){q, t, 0, 0, 0}; }
  return n;
}
void make(const Pos *a, const Move *m, Pos *b) {
  int s = a->side; u32 f = 1u << m->from, t = 1u << m->to; int k = (a->k & f) != 0;
  u64 h = a->key ^ Z[m->from][s * 2 + k] ^ Z[m->to][s * 2 + (k | m->promo)] ^ ZS;
  for (u32 c = m->cap; c; c &= c - 1) { int q = CTZ(c); h ^= Z[q][(s ^ 1) * 2 + (a->k >> q & 1)]; }
  b->c[s] = (a->c[s] & ~f) | t; b->c[s ^ 1] = a->c[s ^ 1] & ~m->cap;
  b->k = (a->k & ~f & ~m->cap) | ((k | m->promo) ? t : 0);
  b->side = s ^ 1; b->kc = (k && !m->nc) ? a->kc + 1 : 0; b->key = h;
}
u64 perft(const Pos *p, int d) { Move m[MAXMOVES]; int n = gen(p, m); if (d == 1) return n; u64 t = 0; Pos q; for (int i = 0; i < n; i++) { make(p, &m[i], &q); t += perft(&q, d - 1); } return t; }

static int adv_cmp(const Pos *p) { u32 b = p->c[0] & ~p->k, r = p->c[1] & ~p->k; for (int i = 7; i >= 0; i--) { int x = POP(b >> (i * 4) & 15), y = POP(r >> ((7 - i) * 4) & 15); if (x != y) return x > y ? 1 : -1; } return 0; }
int points(const Pos *p) {
  int bk = POP(p->c[0] & p->k), rk = POP(p->c[1] & p->k), pb = POP(p->c[0]) + 2 * bk, pr = POP(p->c[1]) + 2 * rk;
  int r = pb != pr ? pb - pr : bk != rk ? bk - rk : adv_cmp(p);
  r = r > 0 ? 1 : r < 0 ? -1 : 0; return p->side ? -r : r;
}

// ---------- avaliação antiga (w3), usada para gerar os primeiros dados ----------
static const int PMO[32] = {4,9,38,19,7,21,19,6,-6,-1,3,9,-19,-2,-2,19,7,-22,-40,7,21,-62,-7,43,-28,82,81,112,0,0,0,-3}, PME[32] = {-53,-6,-22,15,-25,-21,-37,-22,-16,-1,-3,-33,-11,20,12,-28,-27,48,22,-4,45,81,50,-29,50,111,81,109,0,0,0,-3};
int hc_eval(const Pos *p) {
  int sc = 0, mo = 0, me = 0; u32 B = p->c[0], R = p->c[1], bm = B & ~p->k, rm = R & ~p->k, occ = B | R;
  for (u32 x = bm; x; x &= x - 1) { int s = CTZ(x); mo += PMO[s]; me += PME[s]; if (BEHB[s] & B) sc--; if (!(CONEB[s] & R)) sc += 9 * (s >> 2); }
  for (u32 x = rm; x; x &= x - 1) { int s = CTZ(x); mo -= PMO[31 - s]; me -= PME[31 - s]; if (BEHR[s] & R) sc++; if (!(CONER[s] & B)) sc -= 9 * (7 - (s >> 2)); }
  for (u32 x = p->k; x; x &= x - 1) {
    int s = CTZ(x), m = 0, sg = (B >> s & 1) ? 1 : -1;
    for (int d = 0; d < 4; d++) for (int t = NX[s][d]; t >= 0 && !(occ >> t & 1); t = NX[t][d]) m++;
    int r = s >> 2, c = (s & 3) * 2 + (r & 1), v = 3 * m + (m ? 0 : -35);
    if (r == c) v += 7; if (r >= 2 && r <= 5 && c >= 2 && c <= 5) v += -6;
    sc += sg * v;
  }
  int nbm = POP(bm), nrm = POP(rm), bk = POP(B & p->k), rk = POP(R & p->k), tm = nbm + nrm;
  sc += (mo * tm + me * (24 - tm)) / 24 + (nbm - nrm) * 100 + (bk - rk) * 295;
  if (bk && !rk) sc -= 68; else if (rk && !bk) sc += 68;
  int df = nbm + 3 * bk - nrm - 3 * rk, tot = tm + bk + rk;
  if (df) sc += (df > 0 ? 1 : -1) * (2 * (24 - tot) + 11 * p->kc);
  else if (!tm) { sc /= 4; if (bk != rk) sc += (bk > rk ? 1 : -1) * 11 * p->kc; }
  else if (bk == rk && p->kc) sc += adv_cmp(p) * 11 * p->kc;
  return p->side ? -sc : sc;
}

// ---------- rede neural ----------
#define KCF(k) (128 + ((k) + 1) / 2)
#if DIM_L != 8 && !defined(NN_REF)
#define NN_REF
#endif
typedef i16 vblk __attribute__((vector_size(64), aligned(2), may_alias)); // 32 neurônios de uma vez (4 registradores no WebAssembly)
// soma e subtrai todas as mudanças numa passada só: d = s + somas - subtrações
static void acc_apply(i16 *restrict d, const i16 *s, const i16 *const *A, int na, const i16 *const *S, int ns) {
  for (int i = 0; i < NH; i += 32) {
    vblk v = *(const vblk *)(s + i);
    for (int k = 0; k < na; k++) v += *(const vblk *)(A[k] + i);
    for (int k = 0; k < ns; k++) v -= *(const vblk *)(S[k] + i);
    *(vblk *)(d + i) = v;
  }
}
// blocos de 4 fileiras x 2 casas escuras: 8 casas, 3^8 desenhos de pedras (dama conta como vazio; ela já entra nas entradas simples)
static inline u32 tile(u32 x, int t) { u32 y = x >> TSH[t] & 0x3333; y = (y | y >> 2) & 0x0F0F; return (y | y >> 4) & 255; }
static void acc_update(Engine *e, int ply) {
  int a = ply; while (a > 0 && !e->accOk[a]) a--;
  const Net *n = e->net; const Pos *q = &e->pos[ply]; static const Pos zero; const Pos *o = &e->pos[a]; const i16 *b0 = e->acc[a][0], *b1 = e->acc[a][1];
  int ck = ((q->c[0] & q->k) != 0) | ((q->c[1] & q->k) != 0) << 1;
  if (!e->accOk[a] || (((o->c[0] & o->k) != 0) | ((o->c[1] & o->k) != 0) << 1) != ck) { b0 = b1 = n->fb1; o = &zero; } // mudou quem tem dama: refaz a soma
  const i16 (*f0)[NH] = n->ft[ck], (*f1)[NH] = n->ft[(ck >> 1) | (ck & 1) << 1];
  u32 on[4] = {o->c[0] & ~o->k, o->c[0] & o->k, o->c[1] & ~o->k, o->c[1] & o->k}, nw[4] = {q->c[0] & ~q->k, q->c[0] & q->k, q->c[1] & ~q->k, q->c[1] & q->k};
  const i16 *A[2][640], *S[2][640]; int n0 = 0, s0 = 0;
  for (int t = 0; t < 4; t++) {
    for (u32 x = nw[t] & ~on[t]; x; x &= x - 1) { int c = CTZ(x); A[0][n0] = f0[t * 32 + c]; A[1][n0++] = f1[(t ^ 2) * 32 + 31 - c]; }
    for (u32 x = on[t] & ~nw[t]; x; x &= x - 1) { int c = CTZ(x); S[0][s0] = f0[t * 32 + c]; S[1][s0++] = f1[(t ^ 2) * 32 + 31 - c]; }
  }
  int ko = o == &zero ? -1 : KCF(o->kc > 19 ? 19 : o->kc), kn = KCF(q->kc > 19 ? 19 : q->kc);
  if (ko != kn) { A[0][n0] = f0[kn]; A[1][n0++] = f1[kn]; if (ko >= 0) { S[0][s0] = f0[ko]; S[1][s0++] = f1[ko]; } }
  int n1 = n0, s1 = s0; u32 df = (on[0] ^ nw[0]) | (on[2] ^ nw[2]);
  if (n->np && df) { u32 tl = 0; for (u32 x = df; x; x &= x - 1) tl |= TOF[CTZ(x)];
    for (; tl; tl &= tl - 1) { int t = CTZ(tl);
      u32 ob = tile(on[0], t), or = tile(on[2], t), nb = tile(nw[0], t), nr = tile(nw[2], t); int x;
      if ((x = n->pi[t][T3[nb] + 2 * T3[nr]])) A[0][n0++] = n->pw[x]; if ((x = n->pi[t][T3[ob] + 2 * T3[or]])) S[0][s0++] = n->pw[x];
      if ((x = n->pi[NTL - 1 - t][T3R[nr] + 2 * T3R[nb]])) A[1][n1++] = n->pw[x]; if ((x = n->pi[NTL - 1 - t][T3R[or] + 2 * T3R[ob]])) S[1][s1++] = n->pw[x];
    } }
  if (ck && n->nk) for (int j = 0; j < 2; j++) for (u32 ks = on[2 * j + 1] | nw[2 * j + 1]; ks; ks &= ks - 1) { // pares dama x peça: só o que mudou
    int k = CTZ(ks), o1 = on[2 * j + 1] >> k & 1, n1_ = nw[2 * j + 1] >> k & 1; const uint16_t *k0 = n->kp[j][k], *k1 = n->kp[j ^ 1][31 - k]; int x;
    for (int t = 0; t < 4; t++) { u32 a1 = o1 ? on[t] : 0, a2 = n1_ ? nw[t] : 0, self = 1u << k;
      for (u32 y = a2 & ~a1 & ~self; y; y &= y - 1) { int q = CTZ(y); if ((x = k0[t * 32 + q])) A[0][n0++] = n->pw[x]; if ((x = k1[(t ^ 2) * 32 + 31 - q])) A[1][n1++] = n->pw[x]; }
      for (u32 y = a1 & ~a2 & ~self; y; y &= y - 1) { int q = CTZ(y); if ((x = k0[t * 32 + q])) S[0][s0++] = n->pw[x]; if ((x = k1[(t ^ 2) * 32 + 31 - q])) S[1][s1++] = n->pw[x]; } } }
  acc_apply(e->acc[ply][0], b0, A[0], n0, S[0], s0); acc_apply(e->acc[ply][1], b1, A[1], n1, S[1], s1);
  e->accOk[ply] = 1;
}
// arquivo: "DN2", NH, np; ft, fb (16 bits); l1 (8 bits); b1; l2; b2; número de cada desenho (32 bits: bloco*6561 + desenho; depois dos blocos, pares dama x peça); pesos dos desenhos (8 bits, escala QA/2)
int net_load(Net *n, const u8 *b, u32 len) {
  u32 hd[3]; if (len < 12) return 0; memcpy(hd, b, 12); if (hd[0] != 0x00324E44 || hd[1] != NH || hd[2] >= NPMAX) return 0;
  u32 np = hd[2]; if (len != 12 + sizeof n->ft + sizeof n->fb + NB * NL2 * 2 * NH + sizeof n->b1 + sizeof n->l2 + sizeof n->b2 + np * (4 + NH)) return 0;
  const u8 *p = b + 12; memcpy(n->ft, p, sizeof n->ft); p += sizeof n->ft; memcpy(n->fb, p, sizeof n->fb); p += sizeof n->fb;
  for (int i = 0; i < NH; i++) n->fb1[i] = n->fb[i] + 1; // +1: arredonda na divisão por 2
  for (int g = 0; g < NB; g++) for (int k = 0; k < NL2; k++) for (int i = 0; i < 2 * NH; i++) n->l1q[g][i / 4][4 * k + i % 4] = (signed char)*p++;
  memcpy(n->b1, p, sizeof n->b1); p += sizeof n->b1; memcpy(n->l2, p, sizeof n->l2); p += sizeof n->l2; memcpy(n->b2, p, sizeof n->b2); p += sizeof n->b2;
  memset(n->pi, 0, sizeof n->pi); memset(n->kp, 0, sizeof n->kp); n->np = np; n->nk = 0; const u8 *w = p + 4 * np;
  for (u32 j = 0; j < np; j++) { u32 id; memcpy(&id, p + 4 * j, 4); if (id >= NTL * NPS + NKP) return 0; if (id < NTL * NPS) n->pi[id / NPS][id % NPS] = j + 1; else { id -= NTL * NPS; n->kp[id >> 12][id >> 7 & 31][id & 127] = j + 1; n->nk++; } for (int i = 0; i < NH; i++) n->pw[j + 1][i] = 2 * (signed char)*w++; }
  return 1;
}
#ifndef NN_REF
#ifdef __wasm__
#include <wasm_simd128.h>
#ifdef __wasm_relaxed_simd__
#define DOT4(s, w, x) wasm_i32x4_relaxed_dot_i8x16_i7x16_add(w, x, s)
#else
#define DOT4(s, w, x) wasm_i32x4_add(s, wasm_i32x4_extadd_pairwise_i16x8(wasm_i16x8_add(wasm_i8x16_shuffle(wasm_i16x8_extmul_low_i8x16(w, x), wasm_i16x8_extmul_high_i8x16(w, x), 0, 1, 4, 5, 8, 9, 12, 13, 16, 17, 20, 21, 24, 25, 28, 29), wasm_i8x16_shuffle(wasm_i16x8_extmul_low_i8x16(w, x), wasm_i16x8_extmul_high_i8x16(w, x), 2, 3, 6, 7, 10, 11, 14, 15, 18, 19, 22, 23, 26, 27, 30, 31))))
#endif
#else
#include <immintrin.h>
#endif
#endif
int nn_eval(Engine *e, int ply) {
  if (!e->accOk[ply]) acc_update(e, ply);
  const Net *n = e->net; const Pos *p = &e->pos[ply];
  int pc = POP(p->c[0] | p->c[1]), bk = (pc - 1) / 3; if (bk > 7) bk = 7; if (bk < 0) bk = 0;
  bk += ((p->c[p->side] & p->k) != 0) * 8 + ((p->c[p->side ^ 1] & p->k) != 0) * 16;
  i32 out = n->b2[bk], h[NL2] __attribute__((aligned(32)));
#ifdef NN_REF // conta de referência, sem instruções especiais
  int x[2 * NH];
  for (int j = 0; j < 2; j++) { const i16 *a = e->acc[ply][p->side ^ j]; for (int i = 0; i < NH; i++) { int v = a[i] >> 1; x[j * NH + i] = v < 0 ? 0 : v > 127 ? 127 : v; } }
  for (int k = 0; k < NL2; k++) { i32 s = 0; for (int i = 0; i < 2 * NH; i++) s += x[i] * n->l1q[bk][i / 4][4 * k + i % 4]; h[k] = 2 * s + n->b1[bk][k]; }
#else
  const signed char *w = n->l1q[bk][0];
#ifdef __wasm__
  v128_t s0 = wasm_i32x4_splat(0), s1 = s0, z = s0;
  for (int j = 0; j < 2; j++) {
    const i16 *a = e->acc[ply][p->side ^ j];
    for (int i = 0; i < NH; i += 16, w += 128) {
      v128_t v = wasm_i8x16_max(wasm_i8x16_narrow_i16x8(wasm_i16x8_shr(wasm_v128_load(a + i), 1), wasm_i16x8_shr(wasm_v128_load(a + i + 8), 1)), z);
#define QUAD(l) { v128_t t = wasm_i32x4_shuffle(v, v, l, l, l, l); s0 = DOT4(s0, wasm_v128_load(w + 32 * l), t); s1 = DOT4(s1, wasm_v128_load(w + 32 * l + 16), t); }
      QUAD(0) QUAD(1) QUAD(2) QUAD(3)
    }
  }
  wasm_v128_store(h, s0); wasm_v128_store(h + 4, s1);
#else
  __m256i s = _mm256_setzero_si256(), one = _mm256_set1_epi16(1);
  for (int j = 0; j < 2; j++) {
    const i16 *a = e->acc[ply][p->side ^ j];
    for (int i = 0; i < NH; i += 16, w += 128) {
      __m256i y = _mm256_srai_epi16(_mm256_loadu_si256((const __m256i *)(a + i)), 1);
      __m128i v = _mm_max_epi8(_mm_packs_epi16(_mm256_castsi256_si128(y), _mm256_extracti128_si256(y, 1)), _mm_setzero_si128()); i32 t[4] __attribute__((aligned(16))); _mm_store_si128((__m128i *)t, v);
      for (int l = 0; l < 4; l++) s = _mm256_add_epi32(s, _mm256_madd_epi16(_mm256_maddubs_epi16(_mm256_set1_epi32(t[l]), _mm256_load_si256((const __m256i *)(w + 32 * l))), one));
    }
  }
  _mm256_store_si256((__m256i *)h, s);
#endif
  for (int k = 0; k < NL2; k++) h[k] = 2 * h[k] + n->b1[bk][k];
#endif
  for (int k = 0; k < NL2; k++) { i32 s = h[k] >> 8; s = s < 0 ? 0 : s > QA ? QA : s; out += s * n->l2[bk][k]; }
  return (int)(((long long)out * 42) >> 16); // logit*42: 100 = uma pedra na escala antiga
}
static inline int ev(Engine *e, int ply) {
  const Pos *p = &e->pos[ply]; if (!e->net) { int v = hc_eval(p); return v > 20000 ? 20000 : v < -20000 ? -20000 : v; }
  u64 key = p->key ^ KCX[p->kc]; u32 i = (u32)key & (EC - 1), k = (u32)(key >> 32) | 1; if (e->ec[i].k == k) return e->ec[i].v;
  int v = nn_eval(e, ply); v = v > 20000 ? 20000 : v < -20000 ? -20000 : v; e->ec[i].k = k; e->ec[i].v = v; return v;
}
static inline uint16_t mk(const Move *m) { return (uint16_t)(m->from | m->to << 5 | (((m->cap * 0x9E3779B1u) >> 26) << 10)); }
static int rep(Engine *e, int ply) {
  const Pos *p = &e->pos[ply]; if (p->kc < 4) return 0;
  int c = 0, root = e->hp - 1 - ply; // hk[root] = posição da raiz
  for (int i = e->hp - 5; i >= 0 && i >= e->hp - 1 - p->kc; i -= 2) if (e->hk[i] == p->key) { if (e->par[P_REP2] && i >= root) return 1; if (++c >= 2) return 1; }
  return 0;
}
static int learn_probe(Engine *e, u64 k) { for (int j = 0; j < 4; j++) { u32 i = ((u32)k + j) & 0xFFFF; if (!e->ld[i]) return -1; if (e->lk[i] == k) return i; } return -1; }
static inline void upd(i16 *h, int b) { int v = *h; v += b - v * (b < 0 ? -b : b) / 16384; *h = v; }

static int search(Engine *e, int alpha, int beta, int depth, int ply, int pv, int cut) {
  if ((++e->nodes & 1023) == 0) { if ((e->deadline && now_ms() >= e->deadline) || (e->nodeLimit && e->nodes >= e->nodeLimit) || (e->stopw && *e->stopw != e->stopgen)) e->stop = 1; }
  if (e->stop) return 0;
  if (ply > e->selDepth) e->selDepth = ply;
  const Pos *p = &e->pos[ply]; const int *P = e->par;
  if (p->kc >= KING_RULE || e->gply + ply >= MAX_GAME || rep(e, ply)) { int r = points(p); return r > 0 ? WIN - ply : r < 0 ? -WIN + ply : 0; }
  if (alpha < -WIN + ply) { alpha = -WIN + ply; if (alpha >= beta) return alpha; }
  if (beta > WIN - ply - 1) { beta = WIN - ply - 1; if (alpha >= beta) return alpha; }
  if (ply >= MAXPLY - 2) return ev(e, ply);
  u64 key = p->key ^ KCX[p->kc];
  uint16_t excl = e->excl[ply];
  if (e->lcount && depth > 0 && !excl) { int i = learn_probe(e, key); if (i >= 0 && e->ld[i] >= depth) { int s = e->ls[i]; return s > MATE_TH ? s - ply : s < -MATE_TH ? s + ply : s; } }
  int cap = has_cap(p, p->side);
  if (!cap && !p->kc && TBD && P[P_TB] && !excl && e->gply + ply <= MAX_GAME - 50 && POP(p->c[0] | p->c[1]) <= TB_MAX && p->c[0] && p->c[1]) { int v = tb_probe(p); return v == 2 ? TBWIN - ply : v ? 0 : -TBWIN + ply; } // final resolvido (tabela); perto do limite de 200 lances ela não vale
  if (depth <= 0) {
    if (!cap) {
      if (!has_quiet(p)) return -WIN + ply;
      if (P[P_THREAT] && depth == 0 && has_cap(p, p->side ^ 1)) depth = 1; else return ev(e, ply);
    } else depth = 0;
  }
  // tabela
  TTB *tb = &e->tt[(u32)(key ^ key >> 29) & e->ttMask]; u32 vk = (u32)(key >> 32) ^ (u32)key * 0x9E3779B1u; TTE *te = 0, tc; uint16_t ttm = 0; int tts = -INF_, ttd = -1, ttf = 0, tev = -INF_;
  for (int i = 0; i < 5; i++) { tc = tb->e[i]; if ((tc.key ^ tc.d[0] ^ tc.d[1]) == vk && tc.fl) { te = &tb->e[i]; break; } }
  if (te) {
    ttm = tc.move; tts = tc.score; ttd = tc.depth; ttf = tc.fl & 3; tev = tc.eval;
    if (tts > MATE_TH) tts -= ply; else if (tts < -MATE_TH) tts += ply;
    if (!pv && !excl && ttd >= depth && (ttf == 3 || (ttf == 2 && tts >= beta) || (ttf == 1 && tts <= alpha))) return tts;
  }
  int seval = -INF_, raw = -INF_, thr = (P[P_RFPT] | P[P_NMP]) && !cap && has_cap(p, p->side ^ 1);
  i16 *cr = &e->corr[p->side][(((p->c[0] & ~p->k) * 0x9E3779B1u) ^ ((p->c[1] & ~p->k) * 0x85EBCA6Bu)) >> 19];
  if (!cap) {
    raw = tev != -INF_ ? tev : ev(e, ply); seval = raw;
    if (P[P_CORR]) { seval += *cr / 64; seval = seval > 20000 ? 20000 : seval < -20000 ? -20000 : seval; }
    int ce = seval;
    if (te && tts > -MATE_TH && tts < MATE_TH && (ttf == 3 || (ttf == 2 && tts > ce) || (ttf == 1 && tts < ce))) ce = tts;
    if (!pv && !excl && beta > -MATE_TH && beta < MATE_TH) {
      if (depth <= P[P_RFP_D] && ce - P[P_RFP_M] * depth - (thr ? P[P_RFPT] : 0) >= beta) return ce;
      if (P[P_RAZ] && depth <= 3 && ce + P[P_RAZ] * depth <= alpha && !thr) return ce;
      if (P[P_NMP] && depth >= 4 && ce >= beta && !thr && ply > 0 && !e->nul && POP(p->c[p->side]) > 3) { // passa a vez: se ainda assim está bem, corta
        Pos *z = &e->pos[ply + 1]; *z = *p; z->side ^= 1; z->key ^= ZS; e->accOk[ply + 1] = 0; e->hk[e->hp++] = z->key; e->prevTo[ply + 1] = 0; e->excl[ply + 1] = 0; e->nul = 1;
        int v = -search(e, -beta, -beta + 1, depth - P[P_NMP] - depth / 4, ply + 1, 0, !cut); e->nul = 0; e->hp--; if (e->stop) return 0; if (v >= beta) return v > MATE_TH ? beta : v;
      }
      if (P[P_PC_D] && depth >= P[P_PC_D]) { // ProbCut: busca rasa com margem
        int b2 = beta + P[P_PC_M], rd = depth - P[P_PC_R] - depth / 4;
        if (ce >= beta && b2 < MATE_TH && !(te && ttd >= rd && ttf != 2 && tts < b2)) { int s = search(e, b2 - 1, b2, rd < 1 ? 1 : rd, ply, 0, cut); if (e->stop) return 0; if (s >= b2) return s > MATE_TH ? s : beta; }
      }
    }
    if (P[P_IIR] && depth >= P[P_IIR] && !ttm && (pv || cut)) depth--;
  }
  e->sev[ply] = seval;
  int pt2 = ply > 1 ? e->prevTo[ply - 1] : 0;
  Move *mv = e->mv[ply]; int *sc = e->msc[ply]; int n = gen(p, mv);
  if (!n) return -WIN + ply;
  int s = p->side, pt = ply > 0 ? e->prevTo[ply] : 0; uint16_t k1 = e->killer[ply][0], k2 = e->killer[ply][1];
  for (int i = 0; i < n; i++) {
    uint16_t k = mk(&mv[i]);
    if (k == ttm && ttm) sc[i] = 1 << 30;
    else if (cap) sc[i] = 100000 + 300 * POP(mv[i].cap & p->k) + 200 * mv[i].promo + e->hist[s][mv[i].from][mv[i].to] / 256;
    else if (mv[i].promo) sc[i] = 1 << 27;
    else if (k == k1) sc[i] = 1 << 26; else if (k == k2) sc[i] = 1 << 25;
    else sc[i] = e->hist[s][mv[i].from][mv[i].to] + (P[P_CH] ? e->chist[s][pt][mv[i].from][mv[i].to] : 0) + (P[P_CH2] ? e->chist2[s][pt2][mv[i].from][mv[i].to] * P[P_CH2] / 4 : 0);
  }
  int oa = alpha, best = -INF_, ext1 = ((n == 1 || (P[P_CAPX] && cap && n <= P[P_CAPX])) && depth > 0), improving = !cap && ply >= 2 && e->sev[ply - 2] != -INF_ && seval > e->sev[ply - 2]; uint16_t bk = 0;
  Pos *q = &e->pos[ply + 1]; Move tried[64]; int nt = 0;
  e->excl[ply + 1] = 0; if (ply + 2 <= MAXPLY) e->killer[ply + 2][0] = e->killer[ply + 2][1] = 0;
  if (ply + 2 < MAXPLY) e->cutc[ply + 2] = 0;
  int seen = 0, thr2 = P[P_LMRT] && !cap && has_cap(p, s ^ 1);
  for (int i = 0; i < n; i++) {
    int b = i; for (int j = i + 1; j < n; j++) if (sc[j] > sc[b]) b = j;
    if (b != i) { Move t = mv[i]; mv[i] = mv[b]; mv[b] = t; int u = sc[i]; sc[i] = sc[b]; sc[b] = u; }
    Move m = mv[i]; uint16_t k = mk(&m);
    if (excl && k == excl) continue;
    int quiet = !cap && !m.promo, nd = depth - 1 + ext1 + (P[P_PROX] && !cap && m.promo && depth > 0);
    if (quiet && !pv && best > -MATE_TH && seen > 0) {
      if (P[P_LMP] && depth <= 4 && seen >= P[P_LMP] + depth * depth * (improving ? 2 : 1)) continue;
      if (P[P_HPR] && depth <= 4 && sc[i] < -P[P_HPR] * 100 * depth) continue;
      if (depth <= P[P_FUT_D] && sc[i] < (1 << 24) && seval + P[P_FUT_M] * (depth + 1) <= alpha) continue;
    }
    if (P[P_SE] && depth >= P[P_SE] && ply > 0 && k == ttm && !excl && !ext1 && (ttf & 2) && ttd >= depth - P[P_SE_D] && tts < MATE_TH && tts > -MATE_TH) { // extensão singular
      int sb = tts - P[P_SE_M] * depth / 8; e->excl[ply] = k;
      int r = search(e, sb - 1, sb, (depth - 1) / 2, ply, 0, cut);
      e->excl[ply] = 0; if (e->stop) return 0;
      // a busca interna reutiliza a lista deste nível: refaz
      n = gen(p, mv); for (int j = 0; j < n; j++) { uint16_t kk = mk(&mv[j]); sc[j] = kk == ttm ? 1 << 30 : cap ? 100000 + 300 * POP(mv[j].cap & p->k) + 200 * mv[j].promo + e->hist[s][mv[j].from][mv[j].to] / 256 : mv[j].promo ? 1 << 27 : kk == k1 ? 1 << 26 : kk == k2 ? 1 << 25 : e->hist[s][mv[j].from][mv[j].to] + (P[P_CH] ? e->chist[s][pt][mv[j].from][mv[j].to] : 0) + (P[P_CH2] ? e->chist2[s][pt2][mv[j].from][mv[j].to] * P[P_CH2] / 4 : 0); }
      for (int j = 0; j < n; j++) if (mk(&mv[j]) == ttm) { Move t = mv[0]; mv[0] = mv[j]; mv[j] = t; int u = sc[0]; sc[0] = sc[j]; sc[j] = u; break; }
      e->excl[ply + 1] = 0;
      if (r < sb) nd += 1 + (P[P_SE2] && !pv && r < sb - P[P_SE2]); else if (sb >= beta) return sb; else if (P[P_NEG] && tts >= beta) nd--;
    }
    make(p, &m, q); if (nd > 0) { u64 ck = q->key ^ KCX[q->kc]; (void)*(volatile u32 *)&e->tt[(u32)(ck ^ ck >> 29) & e->ttMask]; } // adianta a leitura da tabela (não há prefetch no WebAssembly)
    e->accOk[ply + 1] = 0; e->hk[e->hp++] = q->key; e->prevTo[ply + 1] = m.to; seen++;
    int v;
    if (seen == 1) v = -search(e, -beta, -alpha, nd, ply + 1, pv, pv ? 0 : !cut);
    else {
      int r = 0;
      if (quiet && depth >= 3 && seen > 1 + pv) {
        r = e->lmr[depth > 63 ? 63 : depth][seen > 63 ? 63 : seen];
        if (sc[i] >= 1 << 25) r -= P[P_LKIL]; else r -= sc[i] * P[P_HISTR] / 256;
        if (pv) r -= P[P_LMR_PV]; if (P[P_TTPV] && te && (tc.fl & 3) == 3) r -= P[P_TTPV]; if (P[P_CUTC] && e->cutc[ply + 1] > 2) r += P[P_CUTC]; if (P[P_LMRA] && seval + P[P_LMRA] < alpha) r += 512; if (cut) r += P[P_LCUT]; if (!improving) r += P[P_LIMP]; if (P[P_LMRT] && thr2) r += P[P_LMRT];
        r = r < 0 ? 0 : r >> 10; if (r > nd - 1) r = nd - 1; if (r < 0) r = 0;
      }
      v = -search(e, -alpha - 1, -alpha, nd - r, ply + 1, 0, r ? 1 : !cut);
      if (r && v > alpha && !e->stop) { if (P[P_DEEP] && v > best + P[P_DEEP] && best > -MATE_TH) nd++; v = -search(e, -alpha - 1, -alpha, nd, ply + 1, 0, !cut); }
      if (pv && v > alpha && v < beta && !e->stop) v = -search(e, -beta, -alpha, nd, ply + 1, 1, 0);
    }
    e->hp--;
    if (e->stop) return 0;
    if (v > best) {
      best = v; bk = k;
      if (v > alpha) {
        alpha = v;
        if (v >= beta) {
          e->cutc[ply]++;
          int bn = depth * depth * P[P_HB] + 32 * depth; if (bn > 1600) bn = 1600;
          if (!cap) {
            if (k != k1) { e->killer[ply][1] = k1; e->killer[ply][0] = k; }
            upd(&e->hist[s][m.from][m.to], bn); upd(&e->chist[s][pt][m.from][m.to], bn); if (P[P_CH2]) upd(&e->chist2[s][pt2][m.from][m.to], bn);
            for (int j = 0; j < nt; j++) { upd(&e->hist[s][tried[j].from][tried[j].to], -bn); upd(&e->chist[s][pt][tried[j].from][tried[j].to], -bn); if (P[P_CH2]) upd(&e->chist2[s][pt2][tried[j].from][tried[j].to], -bn); }
          } else upd(&e->hist[s][m.from][m.to], bn);
          break;
        }
      }
    }
    if (nt < 64) tried[nt++] = m;
  }
  if (!seen) return alpha; // só o lance excluído existia
  if (!excl) {
    int fl = best >= beta ? 2 : best > oa ? 3 : 1;
    if (P[P_CORR] && !cap && best < MATE_TH && best > -MATE_TH && !(fl == 2 && best <= seval) && !(fl == 1 && best >= seval)) {
      int d = (best - seval) * 64, wt = depth + 1 > 16 ? 16 : depth + 1, lim = 64 * 60; d = d > lim ? lim : d < -lim ? -lim : d; int c = (*cr * (P[P_CORR] - wt) + (*cr + d) * wt) / P[P_CORR]; *cr = c > lim ? lim : c < -lim ? -lim : c;
    }
    TTE *w = te;
    if (!w) { int bs = 1 << 30; for (int i = 0; i < 5; i++) { TTE *t = &tb->e[i]; int v = !t->fl ? -1000 : t->depth - 8 * ((e->age - (t->fl >> 2)) & 63); if (v < bs) { bs = v; w = t; } } }
    if (!te || fl == 3 || depth + 3 >= tc.depth || (tc.fl >> 2) != e->age) {
      int v = best; if (v > MATE_TH) v += ply; else if (v < -MATE_TH) v -= ply;
      TTE z; z.move = (fl == 1 && ttm) ? ttm : bk; z.score = v; z.eval = raw; z.depth = depth; z.fl = fl | e->age << 2; z.key = vk ^ z.d[0] ^ z.d[1]; *w = z;
    }
  }
  return best;
}

// ---------- raiz ----------
void eng_defaults(Engine *e) {
  static const int d[NPAR] = {[P_LMR_A] = 41, [P_LMR_B] = 247, [P_IIR] = 0, [P_REP2] = 1, [P_HISTR] = 19, [P_LMR_PV] = 497, [P_SE_M] = 10, [P_CH] = 1, [P_PC_R] = 2, [P_PC_M] = 40, [P_RFP_D] = 6, [P_RFP_M] = 28, [P_FUT_D] = 3, [P_FUT_M] = 40, [P_ASP] = 11, [P_SE] = 6, [P_NEG] = 1, [P_LMRT] = 433, [P_RAZ] = 55, [P_HB] = 17, [P_TB] = 1, [P_LCUT] = 457, [P_LIMP] = 390, [P_LKIL] = 1057, [P_SE_D] = 3};
  for (int i = 0; i < NPAR; i++) e->par[i] = d[i];
}
void set_root(Engine *e, const Pos *p, int gply) { e->pos[0] = *p; e->pos[0].key = pos_key(p); e->gply = gply; e->accOk[0] = 0; e->hk[e->hp++] = e->pos[0].key; }
void start_search(Engine *e, double ms, u64 nodes, int maxDepth, int k, int nn) {
  e->age = (e->age + 1) & 63; e->nodes = 0; e->selDepth = 0; e->nodeLimit = nodes; e->t0 = now_ms(); e->tEnd = ms ? e->t0 + ms : 0;
  memset(e->killer, 0, sizeof e->killer); memset(e->excl, 0, sizeof e->excl);
  for (int a = 0; a < 2; a++) for (int i = 0; i < 32; i++) for (int j = 0; j < 32; j++) e->hist[a][i][j] /= 2;
  e->sev[0] = -INF_; e->prevTo[0] = 0; e->accOk[0] = 0;
  Move *mv = e->mv[MAXPLY]; e->n = e->nAll = gen(&e->pos[0], mv); e->force = 0;
  if (nn > 1 && e->n > 1) { int w = 0; for (int i = 0; i < e->n; i++) if (i % nn == k) mv[w++] = mv[i]; e->n = w; if (w == 1) e->force = 1; }
  if (e->lmrA != e->par[P_LMR_A] || e->lmrB != e->par[P_LMR_B]) lmr_table(e, e->lmrA = e->par[P_LMR_A], e->lmrB = e->par[P_LMR_B]);
  e->maxDepth = maxDepth > 100 ? 100 : maxDepth; e->depth = 1; e->done = 0; e->score = 0; e->active = e->n > 0 && (e->n > 1 || e->force); e->eff = e->stable = e->lastKey = e->prevScore = e->drop = e->late = 0;
}
static void front(Engine *e, int b) { if (b <= 0) return; Move *mv = e->mv[MAXPLY]; Move t = mv[b]; int s = e->rsc[b]; for (int j = b; j > 0; j--) { mv[j] = mv[j - 1]; e->rsc[j] = e->rsc[j - 1]; } mv[0] = t; e->rsc[0] = s; }
int step_search(Engine *e, double slice) {
  if (!e->active) return 1;
  double dl = e->tEnd, t = now_ms(); if (slice) { if (!dl || t + slice < dl) dl = t + slice; }
  e->deadline = dl; e->stop = 0; Move *mv = e->mv[MAXPLY]; const Pos *p = &e->pos[0];
  while (e->depth <= e->maxDepth) {
    int d = e->depth, w = e->par[P_ASP] && d >= 5 && e->score < MATE_TH && e->score > -MATE_TH ? e->par[P_ASP] : 0;
    int lo = w ? e->score - w : -INF_, hi = w ? e->score + w : INF_, bi, a; u64 it0, bn;
    for (;;) {
      a = lo; bi = -1; int best = -INF_; it0 = e->nodes; bn = 0;
      for (int i = 0; i < e->n; i++) {
        u64 n0 = e->nodes; make(p, &mv[i], &e->pos[1]); e->accOk[1] = 0; e->hk[e->hp++] = e->pos[1].key; e->prevTo[1] = mv[i].to; e->excl[1] = 0;
        int v;
        if (i == 0) v = -search(e, -hi, -a, d - 1, 1, 1, 0);
        else { v = -search(e, -a - 1, -a, d - 1, 1, 0, 1); if (v > a && !e->stop) v = -search(e, -hi, -a, d - 1, 1, 1, 0); }
        e->hp--;
        if (e->stop) break;
        e->rsc[i] = v; if (v > best) best = v;
        if (v > a) { a = v; bi = i; bn = e->nodes - n0; if (v >= hi) break; }
      }
      if (e->stop) break;
      if (bi < 0) { lo = -INF_; if (!w) { a = best; bi = 0; break; } continue; }   // falhou para baixo
      if (a >= hi && hi < INF_) { front(e, bi); hi = INF_; continue; }              // falhou para cima
      break;
    }
    if (e->stop) { if (bi > 0 && e->done) { front(e, bi); e->score = a; } break; }
    front(e, bi); e->drop = e->done ? e->score - a : 0; e->score = a; e->done = d; e->depth++;
    { int k = mk(&mv[0]) + 1; e->stable = k == e->lastKey ? e->stable + 1 : 0; e->lastKey = k; u64 it = e->nodes - it0; e->eff = it ? (int)(bn * 100 / it) : 0; }
    if (d >= 20 && !e->stable) e->late = 1; // trocou de lance já fundo: posição difícil
    if (e->par[P_TM] && d >= 14 && e->drop <= 15 && (!e->par[P_TMH] || !(e->late || a <= -15) || a <= -600 || (e->stable >= 6 && d >= e->par[P_TMH])) && ((e->stable >= e->par[P_TM] && (e->nodes >= (u64)e->par[P_TMN] * 1000 || (e->par[P_TMD] && d >= e->par[P_TMD]))) || (e->par[P_TM2] && e->stable >= 2 && e->nodes >= (u64)e->par[P_TM2] * 1000))) e->depth = e->maxDepth + 1; // lance confirmado
#ifdef __wasm__
    js_iter();
#endif
    if ((a > MATE_TH && d > WIN - a + 2) || (a < -MATE_TH && d > WIN + a + 2)) e->depth = e->maxDepth + 1;
  }
  int fin = e->depth > e->maxDepth || (e->tEnd && now_ms() >= e->tEnd) || (e->nodeLimit && e->nodes >= e->nodeLimit);
  if (fin) e->active = 0;
  return fin;
}
int game_over(Engine *e, int *w) {
  const Pos *p = &e->pos[0]; int c = 0; Move m[MAXMOVES];
  for (int i = e->hp - 3; i >= 0 && i >= e->hp - 1 - p->kc; i -= 2) if (e->hk[i] == p->key) c++;
  if (p->kc >= KING_RULE || c >= 2 || e->gply >= MAX_GAME) { int r = points(p); *w = p->side ? -r : r; return 1; }
  if (!gen(p, m)) { *w = p->side ? 1 : -1; return 1; }
  return 0;
}
