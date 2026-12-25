# Relatório — Dama 8x8 com motor forte

> **Motor atual: seções 11 a 15.** As seções 2, 3 e 7 descrevem o motor antigo em JavaScript, que hoje só cuida das regras no app e serve de plano B.

Entrega: `index.html` (app único, motor embutido, sem dependências). Código: `motor/` (motor atual em C → WebAssembly, rede neural e treinador), `engine.js` (regras e motor antigo, Node e navegador), `src/` (interface e worker), `build.js` (gera o `index.html`), `tests/`. Logs de todas as partidas de teste (lance a lance): `logs/*.jsonl`.

Ambiente de teste: Xeon 2,1 GHz, 4 vCPU, Node 22, Chromium (Playwright). **Nada foi medido no Galaxy S25**: os números do celular abaixo são estimativas.

## 1. Regras — MEDIDO

| Teste | Resultado |
|---|---|
| Perft da posição inicial com a lei da maioria (1–8) | 7, 49, 302, 1469, 7473, 37628, 187302, 907833 ✅, iguais a um gerador de referência independente (`tests/perft_ref.js`) e em 6000 posições aleatórias com damas. Com a regra antiga (captura livre) eram 7, 49, 302, 1469, 7482, 37986 |
| Dama 2 e 3 capturas em zigue-zague | ✅ |
| Dama captura 4 passando pela casa de origem (f4xc7xa5xd2xh6) | ✅ |
| Pedra faz anel de 4 capturas e volta à origem | ✅ |
| Pedra captura para trás (pretas e vermelhas) | ✅ |
| Pedra que chega à última fileira comendo vira dama e **a jogada termina ali**, mesmo que a dama pudesse comer mais (regra corrigida em 24/12, seção 14) | ✅ |
| Lei da maioria: obrigatório capturar o maior número de peças, inclusive contra uma captura que promove; empate no número = escolha livre | ✅ |
| Dama não para no meio; só pousos que continuam | ✅ |
| Peça capturada não é saltada 2× e bloqueia até o fim do lance | ✅ |
| Captura obrigatória | ✅ |
| Sem lance = derrota mesmo com mais força | ✅ |
| 5 pontos (2 pedras + 1 dama) perde para 6 (2 damas), nas duas cores | ✅ |
| Pontos iguais: mais damas vence; pontos e damas iguais: vence a pedra mais avançada (se igual, a segunda mais avançada, e assim por diante); tudo igual: empate | ✅ |
| Repetição tripla e 20 lances só de dama encerram por pontos | ✅ |
| 300 partidas aleatórias: 80 102 lances validados, desfazer/refazer, hash incremental | 0 erros ✅ |

Total: 34/34 (`node tests/rules.js`, `node tests/perft.js`).

Convenções que eu escolhi (o texto não especificava):
- "20 lances só de dama" e "teto de 200 lances" contam **meios-lances** (cada jogada de cada lado conta 1).
- Ordem de verificação de fim: 20 lances só de dama → repetição tripla → teto de 200 → sem lance. A mesma ordem vale dentro da busca.

## 2. Motor

Base: negamax + PVS, aprofundamento iterativo com relógio a cada 2048 nós, TT de 2^22 entradas (arrays tipados, substituição por profundidade/idade, mate ajustado por ply), ordenação (TT, capturas com mais peças, killers, histórico, seleção incremental), extensão de captura forçada (quiescência por captura), extensão de resposta única, regras de pontos/repetição/20 lances dentro da busca, sem null-move, zero alocação na busca.

### O que foi testado em partidas (300 partidas por comparação, aberturas pareadas, cores trocadas) — MEDIDO

| Mudança | Resultado | Elo (IC 95%) | Decisão |
|---|---|---|---|
| Avaliação ajustada Texel w2 vs avaliação manual | +186 =22 −92 | **+113** (+75…+153) | mantida |
| Texel w3 vs w2 | +177 =31 −92 | **+101** (+66…+139) | mantida |
| Texel w4 (dama por casa, valor por fase) vs w3 | +127 =39 −134 | −8 (−42…+25) | rejeitada |
| LMR ligado vs desligado (1º teste, pesos antigos) | +147 =28 −125 | +26 (−8…+60) | inconclusivo → repetido |
| LMR ligado vs desligado (pesos w3) | +152 =43 −105 | **+55** (+22…+89) | mantido |
| Extensão por ameaça do adversário | +117 =31 −152 | −41 (−74…−8) | rejeitada |
| Janela de aspiração | +125 =41 −134 | −10 (−42…+21) | rejeitada |
| Corte de TT em nós PV | +134 =44 −122 | +14 (−14…+42) | não comprovado → desligado |
| Ponderação (pensar no tempo do adversário) | +144 =42 −114 | **+35** (+5…+65) | mantida |
| 3 workers (raiz dividida, TT separadas) vs 1 worker | +147 =53 −100 | **+55** (+23…+88) | mantido: app usa 3 |

Tempo: 50 ms por lance (60 ms no teste de workers). O Elo é estimado pelo placar; o IC vem da variância por par de partidas.

Ajuste de pesos: feito por **Texel** (regressão sobre 333 mil posições calmas de 7200 partidas de auto-jogo), e não por SPSA: com 4 núcleos, o Texel aproveita cada partida muito melhor. Cada rodada só foi aceita após vencer a anterior em 300 partidas.

Termos de avaliação no motor final: material, tabela por casa para pedras (abertura e final, interpoladas pela fase), valor da dama, mobilidade da dama, dama presa, diagonal principal, centro, pedras ligadas, bônus de troca quando à frente, pedra com caminho livre até a promoção, bônus por avançar o contador de 20 lances quando à frente, e empate tendencial com só damas e pontos iguais.

### Finais — MEDIDO (`tests/endgames.js`, 20 posições aleatórias por caso, 100 ms/lance)
**140/140** como esperado (`logs/endgames.txt`): em 1×1, 2×1, 3×1, 1×2, 1×3, 2×2 e 3×2 damas, o lado com mais pontos venceu e os casos com pontos iguais empataram.
Não há tabela de finais por retroanálise: com a regra dos 20 lances só de dama decidindo por pontos, esses finais se resolvem pela própria busca, como mostra o teste acima.

### Velocidade — MEDIDO (1 núcleo, 15 s por lance, 6 posições)
- **~750 mil nós/s**, **profundidade média 16,3** (seletiva ~33).
- No Chromium, com 3 workers rodando ao mesmo tempo: ~1,1–1,2 M nós/s somados, profundidade 15 em 15 s (a máquina estava ocupada com outros testes).
- Busca em fatias de 120 ms (necessária para cancelar/ponderar no Worker): **mesma profundidade** que a busca contínua.

### ESTIMATIVA para o Galaxy S25
- O desempenho de JavaScript por núcleo do S25 deve ser parecido ou um pouco melhor que o deste Xeon: estimo **0,7–1,2 M nós/s por worker** e **profundidade 16–17** em 15 s, mais o ganho dos 3 workers.
- O Chrome pode reduzir a velocidade se o aparelho esquentar ou economizar bateria.
- Usei 3 workers (o que testei), e não 7: mais workers não foram medidos.

## 3. Torneio final — MEDIDO (300 partidas cada, motor final com 1 núcleo)

| Adversário | Vitórias | Empates | Derrotas | Elo (IC 95%) | Derrotas por "sem peças" |
|---|---|---|---|---|---|
| Versão original (avaliação manual) | 222 | 13 | 65 | +202 (+166…+243) | 42 |
| Versão anterior (w2) | 185 | 30 | 85 | +120 (+86…+158) | 45 |
| Estilo agressivo | 142 | 33 | 125 | +20 (−13…+53) | 69 |
| Estilo defensivo | 162 | 26 | 112 | +58 (+24…+94) | 63 |
| Empurra centro | 190 | 24 | 86 | +126 (+90…+164) | 53 |
| Busca rasa (prof. 9), 100 ms/lance | 168 | 31 | 101 | +79 (+47…+112) | 54 |

**A meta de 87 vitórias / 13 empates / 0 derrotas não foi atingida.** Os adversários de estilo usam o mesmo motor com outros pesos, e o mesmo tempo. Por isso são quase tão fortes quanto ele. Em partidas rápidas (50 ms), damas com essas regras é um jogo muito decisivo: só ~10% de empates. O adversário "raso 9" só fica bem mais fraco com tempo longo: em 100 ms o motor final chega a ~11–12 lances de profundidade, não muito além de 9. No app (15 s, prof. 16+), a diferença deve ser bem maior, mas isso não foi medido.

## 4. Interface — MEDIDO (Chromium, tela 412×915)
- 21 verificações automáticas (`tests/ui.js`) e o plano B sem Worker (`tests/ui_fallback.js`), todas OK.
- Verificado: pergunta "Quem começa?", seta logo após o lance das vermelhas (~0,2 s, prof. 10+) e se move até 15 s, seta imediata com lance único e seta única para captura múltipla.
- Verificado: o motor nunca joga sozinho (relógio zerado só pisca), jogar antes cancela e limpa a seta, e "Desfazer" recalcula.
- Verificado: promoção no meio da captura (tocar a dama para parar ou continuar), mensagem de fim com o motivo, tela cheia com Desfazer fora do tabuleiro e área de 44 px, sem rolagem horizontal e sem erros no console.
- Ainda não verificado: toque real no S25 e o comportamento do Chrome do Android com tela cheia dentro de páginas incorporadas. Em páginas incorporadas, a tela cheia do navegador pode ser recusada; aí entra o modo tela cheia da própria página, com um ✕ para sair.

## 5. Não feito / limitações (honesto)
- **WebAssembly**: não implementado nem medido; o motor é JavaScript puro.
- **Livro de aberturas**: não feito. Com 15 s o motor já chega a profundidade 16+ na abertura, e eu não tive CPU para gerar e validar um livro.
- **Tabela de finais por retroanálise**: não feita (ver Finais).
- **Lazy SMP com SharedArrayBuffer**: não usado. Páginas publicadas não são isoladas entre origens, então usei raiz dividida.
- Os torneios foram jogados com 50 ms por lance, e não 15 s; força relativa em tempo longo pode diferir.

## 6. Como reproduzir
```
node tests/perft.js
node tests/rules.js
node tests/match.js base orig 300 50 4      # torneio pareado
node tests/smp.js 3 300 60                  # 3 workers vs 1
node tests/bench15.js 15000                 # nós/s e profundidade
node build.js                               # gera index.html
NODE_PATH=$(npm root -g) node tests/ui.js   # testes da interface
```

## 7. Análise de força absoluta (medido depois)
- **Estabilidade do lance** (`tests/stability.js`, 18 posições de meio-jogo):
  - O lance de 15 s foi o mesmo de 60 s em **16 de 18** posições, e nas 2 trocas a nota mudou menos de 1 pedra.
  - Com 3 s, o lance foi o mesmo de 60 s em 11 de 18.
  - Profundidade em 15 s no meio-jogo: 17–19 lances.
- **Ganho com mais tempo:** 400 ms contra 100 ms por lance deu +72 =17 −31, **+124 Elo** (IC +78…+174, 120 partidas).
  - A força ainda cresce muito com o tempo, então os torneios de 50 ms subestimam o motor do app (15 s).
  - O mesmo resultado mostra que mais velocidade (WASM, otimização) ainda renderia força.
- **Sem comparação externa:** não existe outro motor com exatamente estas regras (lei da maioria com a promoção encerrando a captura, fim por pontos). Por isso não há Elo absoluto nem comparação com Kallisto e similares.

## 8. Versão atual (memória + velocidade) — MEDIDO salvo indicação
- **Relógio:** pretas 12 s por lance, vermelhas 15 s. O motor só sugere (seta); nunca joga sozinho.
- **Velocidade:** avaliação incremental + detecção de captura por bitboard.
  - A mesma busca de profundidade fixa leva ~1340 ms em vez de ~2020 ms, com os mesmos nós (~1,5× mais rápido).
  - Verificação: 14654 + 35043 posições idênticas à versão de referência.
  - Isso compensa quase toda a perda de 20 s → 12 s.
- **Memória de aprendizado:**
  - Ao fim de cada partida, o app reanalisa as posições, do fim para o início, e guarda nota, profundidade e lance no aparelho (localStorage). A busca consulta essa memória antes de tudo.
  - Teste (`tests/learn_test.js`): o mesmo conjunto de 40 aberturas, 3 ciclos contra um adversário fixo. Pontuação de 40,6% → 59,4% → 68,8%.
  - Ganha força contra linhas que se repetem (outro motor tende a repetir).
- **Memória de fábrica:**
  - 402 posições de abertura (lances 0–3, quem começar) analisadas a 20 s / 5 s, profundidade média 16. Vêm embutidas no app.
  - ESTIMATIVA: ganho pequeno, concentrado na abertura.
- **Rejeitados (300 partidas):**
  - Pesos Texel w5 (dados mais profundos): +3 Elo, IC −32…+39.
  - LMR agressivo: +13, IC −17…+43.
- **Limite:** 3 damas contra 1 já é derrota por pontos. O erro decisivo aconteceu antes, e a memória só corrige linhas que já apareceram.

## 9. Regra da pedra mais avançada — MEDIDO
- **Regra:** o fim por pontos acontece por 20 lances só de dama, repetição tripla ou limite de 200 lances. Nesse fim, com pontos e damas iguais, vence quem tem a pedra mais avançada. Se as mais avançadas empatam, compara a segunda, e assim por diante.
  - Exemplo pedido: 1 dama + 1 pedra de cada lado, as damas indo e vindo, as pedras travadas.
- **Testes:** 7 casos novos em `tests/rules.js` (30/30). Um deles verifica que o motor, perdendo pelo avanço, joga a pedra para zerar o contador.
  - `tests/ui_adv.js`: o app mostra "Pretas vencem — por pontos (repetição tripla), pedra mais avançada".
- **Motor adaptado:**
  - A busca já conhece a regra como resultado final.
  - A avaliação ganhou um termo que soma o avanço das pedras conforme o contador de 20 lances cresce.
  - Medido em finais dama+pedra × dama+pedra, posições aleatórias, cores trocadas, 100 ms/lance (`tests/adv_endgame.js`), com o termo contra sem: **+232 =191 −177 em 600 partidas, 54,6%, ≈ +32 Elo (IC +10…+55)**. Mantido.
  - Variante mais forte (termo ativo também antes do contador): +102 =98 −100 contra o termo normal, sem ganho, rejeitada.
- **Memória do app:** a memória aprendida antes da regra (v1) é descartada, porque podia ter notas erradas nesses finais. A memória de fábrica continua.

## 10. Lei da maioria — MEDIDO
- **Regra nova, pedida depois:** o texto original dizia "escolha livre de captura". Agora é obrigatório capturar o maior número de peças.
  - Vale também quando a captura menor faria a pedra virar dama.
  - Com o mesmo número de peças, a escolha é livre.
- **Testes:**
  - Perft muda a partir da profundidade 5 (7473, 37628, 187302, 907833). O motor bate com um gerador independente, escrito do zero, até a profundidade 8 e em 6000 posições aleatórias.
  - Regras: 34/34.
- **Por que a partida de 23/12 foi perdida:** o motor ainda usava a regra antiga.
  - No lance 48 ele sugeriu comer 1 peça (e5xg7), com vitória calculada. Pela maioria, o certo era comer 2 (a3xc5xe3), e aí as vermelhas comem 3.
  - Reanalisando com a regra nova e o motor novo (`tests/review.js`, 1,2 s por posição), as pretas estavam ganhando no lance 40 (+3,04). O lance 40 (e3-f4) caiu para +1,79 e o **lance 42 (f2-g3) foi o erro decisivo: de +1,96 para −2,60**. Os planos do motor antigo contavam com escolhas de captura que a maioria não permite.
  - Correção: a primeira versão desta análise mostrava "jogado +0.00" em vários lances. Era defeito da ferramenta (com lance único o motor não calcula nota), já corrigido.
- **Memórias:** a memória aprendida no aparelho é descartada (v3). A memória de fábrica foi recalculada com a regra nova.
- **Reajuste dos pesos para a maioria — MEDIDO, rejeitado:**
  - Dados: 7200 partidas de auto-jogo com a regra nova, 30 mil nós por lance, 346 mil posições calmas (`data/spM.txt`).
  - wM (Texel completo, tabelas + parâmetros, a partir de w3): validação 0,0709 → 0,0677. Contra os pesos atuais: +127 =31 −142 em 300 partidas, **−17 Elo** (IC −51…+16). Rejeitado.
  - wMs (só parâmetros gerais, tabelas atuais): +128 =26 −146, **−21 Elo** (IC −53…+11). Rejeitado.
  - Conclusão: os pesos w3 continuam os melhores medidos também com a maioria. Melhor ajuste estatístico não virou jogo melhor.

## 11. Motor novo: C/WebAssembly + rede neural — MEDIDO
**Resultado contra o motor antigo (o do app até 23/12), cores trocadas, mesmo tempo, 1 núcleo cada (`tests/match_wasm.js`):**

| Tempo por lance | Partidas | Vitórias / empates / derrotas | Elo (IC 95%) |
|---|---|---|---|
| 50 ms | 300 | 259 / 9 / 32 | **+343** (+295…+405) |
| 300 ms | 60 | 53 / 0 / 7 | **+352** (+249…+548) |

Lances de todas as partidas: `logs/novo_vs_antigo_50ms.jsonl` e `logs/novo_vs_antigo_300ms.jsonl`.

**O que mudou:**
- **Motor reescrito em C** (`motor/dama.c`), compilado para WebAssembly. No Node, 5,1 contra 1,1 milhão de posições por segundo com a mesma avaliação. Só isso deu +200 Elo (100 partidas, IC +136…+280). Com a rede, ~1,7 milhão por segundo por núcleo.
- **Rede neural** no lugar da avaliação manual: 144 entradas → 128 neurônios por lado → 8 → 1, com 8 grupos por número de peças (`motor/rede.bin`). Treinada por `motor/train.c` em ~6 milhões de posições de auto-jogo com as regras atuais, em 4 gerações (cada uma jogada pela rede anterior).
- **Busca:** cortes por avaliação estática e por futilidade, extensão singular, janela de aspiração, histórico de resposta, contador de 20 lances na chave da tabela.
- **Vários núcleos com memória compartilhada** no app instalado (GitHub Pages): até 5 núcleos na mesma tabela. O service worker acrescenta os cabeçalhos necessários. Sem isso (por exemplo, na página do Claude), usa 3 workers com a raiz dividida.

**Ganho de cada etapa** (mesmo nº de nós, partidas pareadas; os valores não se somam exatamente):

| Mudança | Partidas | Elo (IC 95%) | Decisão |
|---|---|---|---|
| Rede da geração 1 vs avaliação manual | 200 | +191 (+146…+243) | mantida |
| Geração 2 vs 1 | 500 | +73 (+46…+102) | mantida |
| Geração 3 vs 2 (peso 0,8 para a nota da busca) | 500 | +58 (+33…+84) | mantida |
| Rede 128 vs 64 neurônios por lado | 500 | +74 (+47…+102) | mantida |
| Rede 256 vs 128 | 500 | +13 (−13…+39) | rejeitada (custa o dobro) |
| Geração 4 vs 3 | 600 | +14 (−10…+38) | mantida (mais dados, mesmo custo) |
| Cortes por avaliação estática | 500 | +64 (+37…+92) | mantidos |
| Futilidade | 500 | +85 (+58…+113) | mantida |
| Extensão singular | 500 | +47 (+22…+72) | mantida |
| Janela de aspiração | 500 | +30 (+6…+55) | mantida |
| ProbCut, ameaça na folha, IIR, corte por nº de lances, LMR mais forte | 500 cada | sem ganho claro | desligados |
| Memória compartilhada (3) vs raiz dividida (3), 100 ms | 40 | +80 (amostra pequena) | mantida |

**Conferências:** perft igual ao do motor JS e ao gerador independente; 6731 posições ao acaso com lances, perft 3, chave, avaliação antiga e regra de pontos idênticos (`motor/check.js`).

**Memória de aprendizado com o motor novo** (`tests/learn_test.js`, mesmas 40 aberturas, 3 ciclos): 52,5% → 61,3% → 70,6%. A memória do aparelho recomeça (v4), porque as notas do motor antigo eram piores e em outra escala. A memória de fábrica foi refeita com o motor novo.

**Limites:**
- Nada foi medido no Galaxy S25. A velocidade no celular é estimativa.
- Não há Elo absoluto: não existe outro motor com exatamente estas regras para comparar.
- O jogo não está resolvido: o motor novo ainda perde partidas (32 de 300 contra o antigo).

## 12. "Pode jogar": resposta rápida — MEDIDO
**No app:** a seta azul aparece logo após o lance das vermelhas e fica **verde com ✓** quando o lance está confirmado. Depois de verde ela não muda mais, e o motor usa o tempo restante para estudar a resposta das vermelhas.

**Regra:** o mesmo lance em 1º por 4 níveis seguidos de profundidade, sem queda de nota (≤ 0,15 pedra), com um mínimo de posições vistas (ou profundidade 19+). Depois de 4 s bastam 2 níveis. Limite de 7 s para as posições difíceis.

**Motor 1,7× mais rápido** (WebAssembly no Node, 1 núcleo: 1,8 → 3,0 milhões de posições/s): 2ª camada da rede em 8 bits com a instrução de produto escalar (relaxed SIMD), acumuladores atualizados numa passada só e cache de avaliações. `dama_sd.wasm` é a versão para navegadores sem essa instrução; dá exatamente os mesmos resultados (60 posições conferidas).

**Torneios contra a versão publicada antes (seção 11), cores trocadas, 1 núcleo (`tests/match_ver.js`):**

| Teste | Tempo médio por lance | Partidas | Elo (IC 95%) |
|---|---|---|---|
| Mesmo tempo fixo | 35 / 36 ms | 300 | **+51** (+22…+81) |
| Modo rápido x tempo fixo de 125 ms | 69 / 108 ms | 200 | +12 (−16…+41) |
| Modo rápido x tempo fixo de 300 ms | 76 / 250 ms | 200 | **−35** (−62…−8) |
| Modo rápido com limite de 1/3 do tempo x 300 ms (versão descartada) | 58 / 252 ms | 200 | −51 (−81…−21) |

- Leitura: no modo rápido o motor joga no nível da versão anterior gastando ~1/3 menos tempo, mas pensar 3,3× mais ainda rende um pouco mais. No celular o tempo é ~40× maior que no torneio; a diferença deve ser menor (ESTIMATIVA).
- Parar pela regra x parar com nº fixo de nós: +58 (+28…+89) em 200 partidas, com 294 mil x 223 mil nós por lance. Contra pensar sempre até 1 milhão de nós: −28 (−56…0) com 2,9× menos nós.
- Registros: `logs/rapido_vs_publicado_40ms.jsonl`, `logs/modo_rapido_vs_publicado_125ms.jsonl`, `logs/modo_rapido_vs_publicado_300ms.jsonl`. O registro da versão descartada foi sobrescrito.

**Tempo até o verde no app** (`tests/ui_ready.js`, Chromium no computador, vermelhas ao acaso): 2 núcleos juntos, média 0,48 s, pior 1,07 s (14 lances); página sem memória compartilhada, média 2,04 s, pior 4,96 s (10 lances). Contra um adversário forte as posições são mais difíceis e deve demorar mais.

**Testados e rejeitados** (500 partidas cada, 60 mil nós): ProbCut −3, sem histórico de resposta −8, futilidade reversa mais funda +2, LMR mais forte +13 e margem singular menor +10; os dois últimos juntos, em 800 partidas: +5 (−12…+22).

## 13. Rede nova, busca ajustada e livro de aberturas — MEDIDO
**O que entrou:**
- **Rede da 5ª geração:** +2 milhões de posições de auto-jogo com o dobro de nós (8 mil por lance), ~9 milhões no total. Afinada a partir da rede anterior; a final é a média de dois treinos, com pesos limitados ao que cabe em 8 bits.
- **Busca:** extensão negativa na busca singular, redução maior quando há captura do adversário pendente e corte por nota muito baixa perto das folhas.
- **Livro de aberturas** (`motor/tool.c`, comando `book`): 3000 posições com 10 milhões de nós cada, escolhidas pelas linhas em que os dois lados erram menos, até o 8º lance. A nota sobe dos filhos para os pais. Cada posição vale também com as cores trocadas: 4502 entradas em `data/memory_seed.json` (antes 402), profundidade média 21.
- **Aprendizado no app instalado:** depois da partida, todos os núcleos analisam juntos a mesma posição, do fim para o começo, e só um grava. Antes cada núcleo analisava uma posição diferente e o que se aprendia no fim da partida não subia inteiro. Tempo total igual; força não medida em separado.
- "Pode jogar" imediato passou de profundidade 19 para 20, porque a busca nova chega ~1 nível mais fundo com o mesmo trabalho.

**Partidas pareadas, cores trocadas:**

| Teste | Condição | Partidas | Elo (IC 95%) | Decisão |
|---|---|---|---|---|
| Rede nova | 8 mil nós | 1400 | +16 (+1…+31) | entrou |
| 3 ajustes de busca juntos | 40 mil nós | 1000 | +14 (−3…+30) | ver linha seguinte |
| Rede nova + 3 ajustes | 40 mil nós | 1000 | **+19** (+3…+34) | entrou |
| Motor novo x publicado (seção 12) | 40 ms | 400 | **+28** (+5…+51) | entrou |
| Livro x memória de 402 posições, da posição inicial | 100 ms | 300 | +28, **só em 7 aberturas** (ver correção) | entrou |
| **Versão completa x versão publicada completa**, da posição inicial | 80 ms | 900 | +28, **só em 7 aberturas: não prova ganho** (ver correção) | publicada |

**Correção (24/12):** os torneios "da posição inicial" tinham um defeito. O programa passava pelas 49 aberturas de 7 em 7 e só usava 7 delas; em duas, as vermelhas já entregavam uma peça. As partidas eram parecidas demais para a margem publicada (+13…+43) valer.
- Versão completa x publicada: +352 =268 −280 em 900 partidas. Contando por abertura (7 grupos), +28 com margem de **−18 a +75**: não prova ganho.
- Livro x memória de 402: por abertura, +28 (+16…+40), mas só para essas 7 aberturas.
- Continuam valendo os testes com aberturas variadas: rede nova + busca, +19 (+3…+34), e motor novo x publicado, +28 (+5…+51).
- O programa agora usa 386 aberturas equilibradas e diferentes (`tests/openings_inicio.json`).

**Aprendizado com o livro** (`tests/learn_livro.js todas`, 49 aberturas, 98 partidas por ciclo): 45,4% → 69,9% → 80,1% → 80,1%.

**Rejeitados** (500 partidas cada, 40 mil nós, salvo indicação):
- Correção da avaliação por histórico −2; histórico de 2 lances antes +2; passar a vez −31; extensão dupla +1; margem com ameaça +5; corte por histórico +2.
- Estender capturas 0 e −26; estender promoções −2; rebusca mais funda +2; bônus de histórico maior −26.
- Redução por tabela (+15) e por cortes (+9): juntas, +5 (−11…+20) em 1000 partidas. Bônus menor (+15) e redução por nota (+7): juntos, +2 (−13…+18) em 1000 partidas.
- Redes treinadas do zero com os mesmos dados: −8 e −6 (600 partidas).
- Deixar a derrota corrigir as notas do livro mesmo com menos profundidade: 223,5 x 225,5 pontos em 294 partidas. Sem ganho, retirado.

**Leitura:** os ganhos por rede e por busca estão ficando pequenos. O desenho atual está perto do limite; saltos grandes exigiriam outra arquitetura ou muito mais dados.

## 14. Correção de regra: virar dama encerra a jogada
- **Relatado pelo usuário:** a pedra comia, virava dama e o app obrigava a dama nova a continuar comendo. O certo: ao chegar à última fileira a pedra vira dama e a vez passa, para as duas cores. A maioria conta só as peças comidas até ali.
- **Corrigido em:** `engine.js`, `motor/dama.c`, tela, gerador de referência e testes.
- **Conferido:** gerador independente (perft 1–7 e 6000 posições ao acaso), motor em C x regras em JS (6863 posições) e toque na tela com as duas cores: 0 diferenças.
- **Alcance:** em 4996 posições de partidas, a regra errada mudava os lances possíveis até 4 jogadas à frente em 21,7%. As medidas das seções anteriores foram feitas com a regra antiga.
- **Memória:** as notas guardadas foram calculadas com a regra errada e deixaram de ser usadas (chave v5; as antigas ficam no aparelho, sem uso). O livro foi refeito com a regra certa.

## 15. Tabela de finais e "pode jogar" mais rigoroso — MEDIDO
**O que entrou:**
- **Tabela de finais** (`motor/tb.c`, `motor/tbgen.c`, `motor/finais.bin`): resultado exato das 6,4 milhões de posições com até 4 peças, com a regra dos 20 lances de dama e os desempates. Ocupa 163 KB compactada dentro do app. Não considera repetição tripla e é ignorada nos últimos 50 lances antes do limite de 200.
- **Livro grande refeito com a regra certa:** 3005 posições × 10 milhões de nós, 4528 entradas.
- **"Pode jogar" mais rigoroso:** pede profundidade 24 (antes 20) ou 4 vezes mais nós. Posição já conhecida (livro, memória, estudada no tempo das vermelhas) continua imediata, e vitória provada também. Limite de 7 s igual.

**Conferência da tabela:** gerada duas vezes com resultado idêntico; 0 diferenças nas 692 posições (de 1500 ao acaso) que a busca provou sozinha.

| Teste | Condição | Partidas | Elo (IC 95%) |
|---|---|---|---|
| Com tabela x sem | 40 mil nós | 1000 | **+19** (+9…+30) |
| Tabela de 5 peças x 4 | 40 mil nós | 1000 | +2 (−9…+13), ficou de fora |
| Versão completa x publicada, 386 aberturas diferentes | 80 ms iguais | 772 | +12 (−4…+29), **não prova** |
| **Versão completa x publicada, cada uma com o seu "pode jogar"** | ritmo real: 5,6 x 2,2 milhões de nós por lance | 320 | **+45** (+29…+60) |

O último teste (sem livro, aberturas ao acaso equilibradas) teve +126 =109 −85, em blocos de 80: +44, +17, +61 e +57. Os três primeiros (240 partidas) foram fixados antes de começar; o quarto foi jogado depois de publicar, para completar o mínimo de 300. A maior parte do ganho vem de pensar mais em cada lance (~2,5 vezes o cálculo), não de um motor melhor no mesmo tempo.

**Finais naturais de até 4 peças** (3000 posições, 5 mil nós por lance, contra adversário sem tabela): com a tabela ganhou 2736 de 2736 finais ganhos (sem ela, 2717) e perdeu 1 de 528 empatados (sem ela, 10).

**Partidas inteiras no app** (`tests/ui_partidas.js`, Chromium no computador, 2 núcleos; pretas seguem a seta verde):
- Contra a versão publicada a 3 s por lance, com os 2 primeiros lances das vermelhas ao acaso: 12 partidas, **8 vitórias, 4 empates, 0 derrotas**.
- Contra o mesmo motor novo a 6 s por lance, sem lance ao acaso: 8 partidas, **2 vitórias, 5 empates, 1 derrota**.
- Tempo até o verde: média 0,66 a 0,83 s, 90% em até 3,6 s, pior 7,0 s.

**A derrota:** posição igual até o lance 27 (12 a 14 peças). O lance certo só aparece na profundidade 26, com ~30 milhões de nós; antes disso o melhor lance trocou 2 vezes acima da profundidade 20. Próxima ideia a testar: insistir mais só quando o lance troca tarde ou a nota é negativa.

**Rejeitados:**
- Rede treinada só com 3 milhões de posições da regra nova: −6 (−24…+12). Com os dados antigos junto: 0 (−19…+18). A rede anterior continua.
- Escolher, em final perdido, o lance "mais difícil" para o adversário: nenhuma diferença em 3456 finais perdidos.

**Limites:** nada foi medido no celular. Não existe garantia de não perder: as partidas entre versões iguais ainda têm vencedor em boa parte das aberturas ao acaso.

## 16. Rede com desenhos de pedras e busca reajustada — MEDIDO
**O que mudou na rede:**
- **Desenhos de pedras:** além de cada peça na sua casa, a rede enxerga 9 blocos de 4 fileiras × 4 colunas (8 casas escuras cada). Cada arranjo de pedras dentro do bloco tem pesos próprios: 14.176 desenhos em uso.
- **Situação de dama:** entradas e saída separadas para "ninguém tem dama", "só eu", "só o adversário" e "os dois".
- **Dados:** 35,3 milhões de posições. As mais novas foram geradas pelas próprias redes novas jogando entre si.
- **Custo:** o motor calcula cerca de 30% menos posições por segundo (medido no computador) e o app passa de 0,7 para 2,8 MB.

**Livro refeito com a rede nova:** 5004 posições × 10 milhões de nós, 7336 entradas.

**Memória do aparelho:** passa para a chave v6. As notas da v5 vieram do motor anterior, mais fraco, e deixam de ser usadas (ficam no aparelho).

| Passo | Condição | Partidas | Elo (IC 95%) |
|---|---|---|---|
| 6 blocos x rede publicada | 8 mil nós | 200 | +98 (+61…+138) |
| 9 blocos x 6 blocos | 8 mil nós | 300 | +42 (+11…+73) |
| 12,5 milhões de posições x rodada anterior | 8 mil nós | 300 | +50 (+20…+81) |
| 18,8 milhões x 12,5 milhões | 8 mil nós | 800 | +43 (+23…+62) |
| **18,8 milhões x rede publicada, descontada a lentidão** | 150 mil x 200 mil nós | 200 | **+109** (+74…+147) |
| 27,3 milhões x 18,8 milhões | 8 mil nós | 4000 | +17 (+9…+26) |
| Busca reajustada (14 valores, 30 mil partidas de ajuste) x anterior | 120 mil nós | 1500 | +18 (+8…+28) |
| 35,3 milhões x 27,3 milhões | 8 mil nós | 4000 | +23 (+15…+31) |
| **Motor novo x publicado, sem livro** | 300 ms iguais, arquivos do app | 400 | **+100** (+79…+121) |
| **Versão completa x publicada completa, com os livros** | 200 ms iguais, arquivos do app | 400 | **+117** (+96…+139) |

**Rejeitados:**
- 15 blocos em vez de 9: +1 (−27…+29) e 13% mais lento.
- Pares dama × peça na entrada: +17 (−10…+45) em 400 partidas; repetido, 0 e +4 (800 cada).
- Treinar só com posições da regra corrigida: −11 (−29…+7).
- Peso do resultado da partida no treino: −4 e +5; mais voltas de treino: −17 (800 partidas cada).
- "Insistir mais em posição difícil" (ideia da seção 15): com a rede antiga, +9 (−12…+29) em só 80 partidas. Torneio interrompido porque a rede mudou; não está no app.

**Torneios finais:** sem livro, +193 =126 −81; versões completas, +198 =134 −68. Em cada um, 200 aberturas equilibradas e diferentes, jogadas uma vez com cada cor.

**Partidas inteiras no app** (Chromium no computador, 2 núcleos; pretas seguem a seta verde; vermelhas = versão anterior a 3 s por lance, com os 2 primeiros lances ao acaso): 8 partidas, **7 vitórias, 1 empate, 0 derrotas**. Verde em média 1,1 s, metade até 0,01 s, 90% até 4,6 s, pior 7,0 s.

**Conferências:** perft 1–7 e 6000 posições ao acaso contra o gerador independente; motor em C x regras em JS (6863 posições); 308.770 avaliações incrementais da rede refeitas do zero; tabela de finais (622 posições provadas): 0 diferenças. Versões com e sem a instrução nova do Chrome: resultados idênticos. Aprendizado nas mesmas aberturas: 42% → 61% → 69% → 74%.

**Limites:** nada foi medido no celular. Os Elos são entre versões deste motor, não contra outros programas nem contra pessoas. Contra a versão anterior o motor novo ainda perdeu 68 de 400 partidas rápidas; não existe garantia de não perder.
