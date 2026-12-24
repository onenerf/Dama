// Interface: registro da partida (lances, sugestão do motor, tempo) e partidas salvas
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
  let fails = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FALHA ') + m); if (!c) fails++; };
  async function tap(sq) { const box = await page.locator('#board').boundingBox(); const r = sq >> 3, c = sq & 7;
    await page.mouse.click(box.x + (c + .5) * box.width / 8, box.y + (7 - r + .5) * box.height / 8); }
  const play = async m => { await tap(m.from); for (const s of m.path) await tap(s); await page.waitForTimeout(150); };
  await page.click('#startB'); await page.waitForTimeout(1500);
  await play(await page.evaluate(() => window.__dama.st.arrowMove)); // segue a sugestão
  await play(await page.evaluate(() => { const d = window.__dama; return d.st.legal.slice().find(m => { d.game.play(m); const n = d.rules.legalMoves(false).length; d.game.undo(); return n > 1; }); })); // vermelhas: um lance que deixe escolha para as pretas
  await page.waitForTimeout(1500);
  const sug = await page.evaluate(() => window.__dama.st.arrowMove);
  const other = await page.evaluate(s => window.__dama.st.legal.find(m => m.from !== s.from || m.to !== s.to), sug);
  await play(other); // não segue a sugestão
  await play(await page.evaluate(() => window.__dama.st.legal[0]));
  await page.click('#btnUndo'); await page.waitForTimeout(300);
  await page.click('#btnLog'); await page.waitForTimeout(200);
  const t = await page.inputValue('#logTxt'); console.log(t.split('\n').map(x => '     ' + x).join('\n'));
  ok(await page.isVisible('#logBox.on'), 'janela da partida abre');
  ok(/^1\. Pretas .* = sugestão, nota .*, prof \d+/m.test(t), 'lance 1 marcado como sugestão seguida');
  ok(/^3\. Pretas .* ≠ sugestão /m.test(t), 'lance 3 marcado como diferente da sugestão');
  ok(!/^4\./m.test(t), 'desfazer remove o lance 4 do registro');
  await page.click('#logCopy'); await page.waitForTimeout(200);
  ok(/Copiado|manualmente/.test(await page.textContent('#logHint')), 'botão copiar responde');
  await page.click('#logClose');
  // fim de partida salvo: posição em que as vermelhas não têm lance após o lance das pretas
  await page.evaluate(() => { const S = n => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97), b = new Array(64).fill(0);
    b[S('c3')] = 1; b[S('d4')] = -1; b[S('h8')] = 1; window.__dama.loadPosition(b, 1); });
  await page.waitForTimeout(500);
  await play(await page.evaluate(() => window.__dama.st.legal[0]));
  await page.waitForTimeout(300);
  const n = await page.evaluate(() => window.__dama.loadGames().length);
  ok(n === 1, 'partida terminada salva (' + n + ')');
  await page.reload(); await page.waitForTimeout(300);
  await page.click('#startB'); await page.click('#btnLogs'); await page.waitForTimeout(200);
  const t2 = await page.inputValue('#logTxt'); console.log(t2.split('\n').map(x => '     ' + x).join('\n'));
  ok(/Partidas salvas \(1\)/.test(await page.textContent('#logTitle')) && /Resultado: pretas vencem/.test(t2) && /início:/.test(t2), 'partida salva persiste após recarregar');
  ok(!errs.length, 'sem erros ' + errs.join(';'));
  await browser.close(); process.exit(fails ? 1 : 0);
})();
