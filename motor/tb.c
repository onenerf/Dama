#include "tb.h"
const u8 *TBD; static u32 TBO[5][5][5][5], total;
static u32 CB[33][TB_MAX + 1];
void tb_init(void) { if (CB[0][0]) return; for (int n = 0; n < 33; n++) { CB[n][0] = 1; for (int k = 1; k <= TB_MAX; k++) CB[n][k] = n ? CB[n - 1][k - 1] + CB[n - 1][k] : 0; }
  for (int a = 0; a <= 4; a++) for (int b = 0; a + b <= 4; b++) for (int c = 0; a + b + c <= 4; c++) for (int d = 0; a + b + c + d <= 4; d++) if (a + b && c + d) { total = (total + 3) & ~3u; TBO[a][b][c][d] = total; total += tb_size(a, b, c, d); } }
u32 tb_bytes(void) { return (total + 3) >> 2; }
u32 tb_size(int a, int b, int c, int d) { return CB[28][a] * CB[32][b] * CB[28][c] * CB[32][d]; }
static inline u32 rank_(u32 x) { u32 r = 0; for (int i = 1; x; x &= x - 1, i++) r += CB[__builtin_ctz(x)][i]; return r; }
static inline u32 rev32(u32 x) { x = (x >> 1 & 0x55555555u) | (x & 0x55555555u) << 1; x = (x >> 2 & 0x33333333u) | (x & 0x33333333u) << 2; x = (x >> 4 & 0x0F0F0F0Fu) | (x & 0x0F0F0F0Fu) << 4; return __builtin_bswap32(x); }
#define POP __builtin_popcount
u32 tb_index(const Pos *p, int *q) {
  u32 me = p->c[p->side], op = p->c[p->side ^ 1], k = p->k; if (p->side) { me = rev32(me); op = rev32(op); k = rev32(k); }
  u32 mm = me & ~k, mk = me & k, om = (op & ~k) >> 4, ok = op & k; // pedras dele: casas 4..31
  q[0] = POP(mm); q[1] = POP(mk); q[2] = POP(om); q[3] = POP(ok);
  return ((rank_(mm) * CB[32][q[1]] + rank_(mk)) * CB[28][q[2]] + rank_(om)) * CB[32][q[3]] + rank_(ok);
}
int tb_probe(const Pos *p) { int q[4]; u32 i = tb_index(p, q); i += TBO[q[0]][q[1]][q[2]][q[3]]; return TBD[i >> 2] >> (i & 3) * 2 & 3; }
