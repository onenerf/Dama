#!/bin/bash
# Torneio final: motor final (base = pesos w3, LMR) contra versões anteriores e estilos. 300 partidas cada.
cd "$(dirname "$0")/.."
node tests/match.js base orig 300 50 4 final
node tests/match.js base data/cfg_w2.json 300 50 4 final
node tests/match.js base agressivo 300 50 4 final
node tests/match.js base defensivo 300 50 4 final
node tests/match.js base centro 300 50 4 final
node tests/match.js base raso9 300 100 4 final
echo FIM
