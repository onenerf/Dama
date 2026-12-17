# Dominó — melhor jogada por voz

App de dominó (duplo-6) para celular. Você diz pelo microfone as suas pedras e as jogadas do adversário;
o app mostra a melhor pedra para você jogar, **pulsando e com contorno dourado**.

- Jogos: **7 puxando** (monte de 14), **7 sem puxar** (14 dormem), **14 sem puxar** (sem monte), **3 puxando** (monte de 22).
  Cada jogo guarda a sua partida: dá para trocar de jogo e voltar depois.
- Voz (português do Brasil): “seis e seis, cinco e três…”, “eu começo” / “ele começa”, “cinco e dois”,
  “passou”, “comprou dois e jogou quatro e um”, “comprei seis e dois”, “desfazer”. Também entende
  “carroça de cinco”, “bucha de branco”, “53”, “sena e quina”, “meia” (= 6) e “no cinco” / “na esquerda” para escolher a ponta.
- Motor: sorteia centenas de mãos possíveis do adversário (respeitando os números em que ele passou ou comprou)
  e calcula cada uma até o fim da partida; no 14 sem puxar o app sabe as pedras dele e calcula exato.
- Memória: partidas, histórico e jogadas já calculadas ficam guardados no aparelho.

Arquivos: `index.html` (app único) · `engine.js` (motor) · `src/index.src.html` (interface) · `tests/`.
Versão instalável (PWA): `docs/domino/`. Gerar: `node domino/build.js`.

Testes: `node domino/tests/parse.js` (fala) · `node domino/tests/rules.js` (regras) ·
`node domino/tests/ui.js` (interface, Playwright) · `node domino/tests/selfplay.js 100 300` (motor contra jogador guloso).
