// Teste de interface: simula a fala (window.__voice) e confere a pedra sugerida pulsando.
const { chromium } = require('playwright');
const path = require('path');
const shots = process.argv[2] || null;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('file://' + path.join(__dirname, '..', 'index.html'));
  const say = async t => p.evaluate(t => window.__voice(t), t);
  const txt = async s => (await p.textContent(s)).replace(/\s+/g, ' ').trim();
  const check = (c, m) => { if (!c) { console.log('FALHOU:', m); process.exitCode = 1; } else console.log('ok:', m); };
  if (shots) await p.screenshot({ path: shots + '/0_home.png' });
  // ---- 7 puxando ----
  await p.click('text=Dominó 7 puxando');
  await say('seis e seis, cinco e três, quatro e dois, branco e um, carroça de cinco, seis e quatro, dois e um');
  check((await p.$$('#hand .ht')).length === 7, '7 pedras ditas de uma vez');
  await say('eu começo');
  await p.waitForSelector('#hand .ht.best', { timeout: 5000 });
  check(true, 'saída sugerida (pedra pulsando)');
  console.log('   status:', await txt('#status'));
  if (shots) await p.screenshot({ path: shots + '/1_saida.png' });
  // jogo a sugerida tocando nela
  await p.click('#hand .ht.best', { force: true });
  check((await txt('#gSub')) === 'vez do adversário', 'toquei na sugerida → vez do adversário');
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('dom.games')).p7);
  // adversário: uma pedra que encaixa e não é minha
  const D = await p.evaluate(() => { const g = JSON.parse(localStorage.getItem('dom.games')).p7; const U = Domino.unknownOf(g); const m = Domino.genMoves(U, g.L, g.R); return m.length ? Domino.TILES[m[0] >> 1] : null; });
  await say(`ele jogou ${D[0]} e ${D[1]}`);
  await p.waitForSelector('#hand .ht.best', { timeout: 5000 });
  console.log('   status:', await txt('#status'));
  check(true, 'jogada do adversário por voz → nova sugestão');
  if (shots) await p.screenshot({ path: shots + '/2_sugestao.png' });
  await say('desfazer');
  check((await txt('#gSub')) === 'vez do adversário', 'desfazer por voz');
  await say('comprou dois');
  check((await txt('#oppLbl')).includes('9 pedras'), 'comprou dois → 9 pedras');
  await say('passou');
  check((await txt('#gSub')) === 'sua vez' || (await txt('#gSub')) === 'fim de partida', 'passou');
  // memória
  await p.click('#btnMem');
  if (shots) await p.screenshot({ path: shots + '/3_memoria.png' });
  check((await txt('#memBody')).includes('Memória da partida'), 'tela de memória');
  await p.click('#mMem [data-close]');
  // ---- troca de jogo: 14 sem puxar ----
  await p.click('#btnBack');
  check((await txt('#modes')).includes('continuar'), 'partida 7 puxando guardada (continuar)');
  await p.click('text=Dominó 14 sem puxar');
  await say('seis e seis seis e cinco seis e quatro seis e três seis e dois seis e um seis e branco cinco e cinco cinco e quatro cinco e três cinco e dois cinco e um cinco e branco quatro e quatro');
  check((await p.$$('#hand .ht')).length === 14, '14 pedras');
  await say('ele começa');
  await say('três e dois');
  await p.waitForSelector('#hand .ht.best', { timeout: 6000 });
  console.log('   status:', await txt('#status'));
  check((await txt('#oppLbl')).includes('o app sabe'), '14: app mostra as pedras do adversário');
  if (shots) await p.screenshot({ path: shots + '/4_quatorze.png' });
  // ---- 3 puxando, minha compra ----
  await p.click('#btnBack'); await p.click('text=Dominó 3 puxando');
  await say('branco e branco, um e um, dois e dois'); await say('ele começa');
  await say('seis e cinco');
  console.log('   status:', await txt('#status'));
  check((await txt('#status')).includes('compre'), '3 puxando: sem pedra → manda comprar');
  await say('comprei seis e quatro');
  await p.waitForSelector('#hand .ht.best', { timeout: 5000 });
  check(true, 'comprei por voz → sugere a comprada');
  // ---- ponta ambígua ----
  await p.click('#btnBack'); await p.click('text=Dominó 7 sem puxar');
  await say('cinco e três três e três um e um dois e dois quatro e quatro seis e seis branco e branco'); await say('eu começo');
  await p.waitForSelector('#hand .ht.best', { timeout: 5000 });
  await p.click('#hand .ht >> nth=0', { force: true });
  if (await p.isVisible('#mSide')) await p.click('#sideBtns button >> nth=0');
  await say('cinco e um');
  console.log('   status:', await txt('#status'));
  check(errs.length === 0, 'sem erros no console ' + errs.join(' | '));
  await b.close();
})();
