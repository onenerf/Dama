# Dama 8x8 — motor sugere as pretas

App de dama para celular (damas voadoras, captura obrigatória pela lei da maioria, fim por pontos). O motor roda em Web Workers e sugere o melhor lance das pretas; a seta fica verde ("pode jogar") assim que o lance está confirmado.

- App instalável (PWA, funciona offline): pasta `docs/` (GitHub Pages)
- Arquivo único: `index.html`
- Motor: `motor/` (C → WebAssembly + rede neural) · Regras e motor de reserva: `engine.js` · Testes: `tests/` · Relatório: `RELATORIO.md`

Gerar: `motor/build.sh` (compila o motor, precisa de clang e lld) e `node build.js`
