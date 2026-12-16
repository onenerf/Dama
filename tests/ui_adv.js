// Interface: fim por repetição com pontos e damas iguais mostra "pedra mais avançada"
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
  const txt = await page.evaluate(() => {
    const S = n => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97), d = window.__dama, b = new Array(64).fill(0);
    b[S('a7')] = 1; b[S('g1')] = 2; b[S('f8')] = -2; b[S('h4')] = -1;
    d.loadPosition(b, 1);
    for (const m of ['g1-h2', 'f8-g7', 'h2-g1', 'g7-f8', 'g1-h2', 'f8-g7', 'h2-g1', 'g7-f8']) {
      const s = d.game.snapshot(); d.rules.setPosition(s.board, s.side, s.kc, s.hist, s.ply);
      d.game.play(d.rules.legalMoves().find(x => (x.from !== undefined) && moveName(x) === m));
    }
    function moveName(x) { const n = q => String.fromCharCode(97 + q % 8) + (1 + (q >> 3)); return n(x.from) + '-' + n(x.to); }
    d.refresh(); const el = document.getElementById('endMsg'); return (el.classList.contains('on') ? '' : 'sem fim: ') + el.textContent;
  });
  console.log(txt); const ok = /Pretas vencem.*pedra mais avançada/.test(txt) && !errs.length;
  console.log(ok ? 'ok' : 'FALHA ' + errs.join(';')); await browser.close(); process.exit(ok ? 0 : 1);
})();
