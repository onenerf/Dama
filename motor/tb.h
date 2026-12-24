// Tabela de finais: resultado exato (com a regra dos 20 lances de dama e o desempate por pontos) de todas as posições
// com até 4 peças e contador de lances de dama zerado. Posição sempre vista por quem joga (tabuleiro girado se forem as vermelhas).
// Valor: 0 perde, 1 empata, 2 ganha. Só vale para posições sem captura obrigatória (nas outras a busca resolve a captura antes).
#pragma once
#include "dama.h"
#define TB_MAX 4
extern const u8 *TBD;    // dados: 2 bits por posição (motor/finais.bin); 0 = tabela não carregada
void tb_init(void);
u32 tb_bytes(void);      // tamanho dos dados
u32 tb_size(int a, int b, int c, int d); // posições da classe [minhas pedras, minhas damas, pedras dele, damas dele]
u32 tb_index(const Pos *p, int *cls);    // cls[4]
int tb_probe(const Pos *p);
