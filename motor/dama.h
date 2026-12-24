// Motor de Dama 8x8 em C (nativo para treino/torneios, WebAssembly para o app).
// Casas 0..31 (linha*4 + coluna/2), linha 0 = base das pretas. Lado 0 = pretas, 1 = vermelhas.
#pragma once
#include <stdint.h>
#include <stddef.h>
typedef uint32_t u32; typedef uint64_t u64; typedef uint8_t u8; typedef int16_t i16; typedef int32_t i32;

enum { TBWIN = 29400, WIN = 30000, MATE_TH = 29000, INF_ = 32000, MAXPLY = 128, MAXMOVES = 128, KING_RULE = 20, MAX_GAME = 200 };
#ifndef DIM_H
#define DIM_H 128
#endif
#ifndef DIM_L
#define DIM_L 8
#endif
enum { NIN = 144, NH = DIM_H, NB = 8, NL2 = DIM_L }; // rede: entradas, neurônios por lado, grupos por nº de peças, 2ª camada
enum { QA = 256, QB = 256 };

typedef struct { u32 c[2], k; u8 side, kc; u64 key; } Pos;
typedef struct { u8 from, to, promo, nc; u32 cap; } Move;
typedef struct { u32 key; union { struct { uint16_t move; i16 score, eval; u8 depth, fl; }; u32 d[2]; }; } TTE;   // fl: 2 bits limite | idade<<2; key = chave ^ dados (detecta gravação cruzada entre threads)
typedef struct { TTE e[5]; u32 pad; } TTB;                                        // 64 bytes

typedef struct {
  i16 ft[NIN][NH]; i16 fb[NH];           // 1ª camada (escala QA)
  i16 l1[NB][NL2][2 * NH]; i32 b1[NB][NL2]; // 2ª camada (escala QB; viés QA*QB)
  i16 l2[NB][NL2]; i32 b2[NB];            // saída (logit, escala QA*QB)
  _Alignas(64) signed char l1q[NB][NH / 2][4 * NL2]; i16 fb1[NH]; // derivados por net_prepare: l1 em 8 bits e em grupos de 4; não vão no arquivo
} Net;
#define NET_FILE offsetof(Net, l1q)
enum { EC = 1 << 14, CK = 1 << 13 }; // cache de avaliações por thread

enum { P_RFP_D, P_RFP_M, P_PC_D, P_PC_M, P_LMR_A, P_LMR_B, P_LMP, P_FUT_M, P_IIR, P_SE, P_THREAT, P_ASP, P_REP2, P_HISTR, P_FUT_D, P_PC_R, P_KCKEY, P_LMR_PV, P_SE_M, P_CH, P_TM, P_TMN, P_TMC, P_TM2, P_CORR, P_CH2, P_SE2, P_NEG, P_NMP, P_RAZ, P_RFPT, P_HPR, P_LMRT, P_CAPX, P_PROX, P_TTPV, P_DEEP, P_CUTC, P_HB, P_LMRA, P_TB, P_TMD, P_TMH, NPAR }; // P_TM*: regra do "pode jogar" (só para medir; no app quem decide é a tela)

typedef struct Engine {
  Pos pos[MAXPLY + 2];
  i16 acc[MAXPLY + 2][2][NH]; u8 accOk[MAXPLY + 2];
  Move mv[MAXPLY + 2][MAXMOVES]; int msc[MAXPLY + 2][MAXMOVES];
  uint16_t killer[MAXPLY + 2][2];
  uint16_t excl[MAXPLY + 2];
  int sev[MAXPLY + 2];
  i16 hist[2][32][32]; i16 chist[2][32][32][32], chist2[2][32][32][32]; i16 corr[2][CK]; // história simples e de resposta (casa anterior -> lance)
  u8 prevTo[MAXPLY + 2]; int nul; u8 cutc[MAXPLY + 4];
  u64 hk[1200]; int hp;        // chaves da partida + caminho da busca
  int gply;
  TTB *tt; u32 ttMask; u8 age;
  const Net *net;
  int par[NPAR], lmr[64][64], lmrA, lmrB;
  u64 nodes, nodeLimit; int stop, selDepth; double deadline;
  // raiz
  int n, nAll, depth, maxDepth, score, done, active, force; double t0, tEnd; int rsc[MAXMOVES];
  int eff, stable, lastKey, prevScore, drop, late; // confiança: % dos nós no melhor lance, iterações seguidas sem trocar, queda da nota
  volatile i32 *stopw; i32 stopgen; // parada imediata pedida por outra thread
  // memória aprendida
  u64 *lk; i16 *ls; u8 *ld; int lcount;
  struct { u32 k; i32 v; } ec[EC];
} Engine;

void dama_init(void);
void eng_defaults(Engine *e);
int gen(const Pos *p, Move *out);
int has_cap(const Pos *p, int s);
int has_quiet(const Pos *p);
void make(const Pos *a, const Move *m, Pos *b);
u64 pos_key(const Pos *p);
int points(const Pos *p);              // +1 lado a jogar vence por pontos, -1 perde, 0 empate
int hc_eval(const Pos *p);             // avaliação manual antiga (idêntica à do motor em JS)
int nn_eval(Engine *e, int ply);
void net_prepare(Net *n);
void start_search(Engine *e, double timeMs, u64 nodes, int maxDepth, int k, int n);
int step_search(Engine *e, double sliceMs);
void set_root(Engine *e, const Pos *p, int gply);
void initial(Pos *p, int side);
int game_over(Engine *e, int *winner); // winner: 1 pretas, -1 vermelhas, 0 empate
u64 perft(const Pos *p, int d);
double now_ms(void);
