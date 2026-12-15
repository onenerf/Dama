// Aprendizado no app: fim de partida -> análise pós-partida -> memória salva no aparelho e recarregada
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 412, height: 915 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FALHA ') + m); if (!c) fails++; };
  await p.goto('file://' + path.join(__dirname, '..', 'index.html'));
  ok(await p.textContent('#tB') === '12.0', 'relógio das pretas em 12 s');
  const S = n => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);
  const B = spec => { const a = new Array(64).fill(0); for (const k in spec) a[S(k)] = spec[k]; return a; };
  // 1 dama preta contra 2 damas vermelhas: termina por pontos após 20 lances só de dama (ou captura)
  await p.click('#startB');
  for (let i = 0; i < 250; i++) {
    const over = await p.evaluate(() => !!window.__dama.st.over); if (over) break;
    await p.evaluate(() => { const d = window.__dama; const L = d.st.legal; const m = L[(d.game.moves.length * 7) % L.length]; d.game.play(m); });
    await p.evaluate(() => { const d = window.__dama; d.st.sel = null; });
    await p.evaluate(() => window.__dama.refresh());
  }
  ok(await p.evaluate(() => !!window.__dama.st.over), 'partida terminou: ' + await p.textContent('#endMsg'));
  await p.waitForTimeout(500);
  console.log('     ' + await p.textContent('#learnv'));
  await p.waitForFunction(() => { const L = window.__dama.st.learn; return L && L.done >= L.total; }, null, { timeout: 150000 });
  const n1 = await p.evaluate(() => window.__dama.mem.size);
  console.log('     ' + await p.textContent('#learnv'));
  ok(n1 > 5, 'memória cresceu: ' + n1 + ' posições');
  await p.waitForTimeout(1200);
  await p.reload(); await p.waitForTimeout(500);
  const n2 = +(await p.textContent('#memv'));
  ok(n2 === n1, 'memória persiste após recarregar a página: ' + n2);
  ok(!errs.length, 'sem erros ' + errs.join(' | '));
  await b.close(); process.exit(fails ? 1 : 0);
})();
